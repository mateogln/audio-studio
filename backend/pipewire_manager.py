from __future__ import annotations

import asyncio
import ctypes
import json
import os
import re
import signal
import subprocess
import time
from pathlib import Path
from typing import Callable, Dict, List, Optional, Tuple

from .config import (
    DEVICE_MEMORY_PATH,
    DSP_SO_PATH,
    ENGINE_PID_PATH,
    PW_CONF_PATH,
    RUNTIME_DIR,
    SAVED_STATE_PATH,
    SHM_PATH,
    WH1000XM2_BLUEZ_SUBSTR,
    WH1000XM2_MAC,
    ensure_dirs,
)


VIRTUAL_SINK_PREFIXES = (
    "xm2_spatial",
    "easyeffects",
    "effect_input.",
    "effect_output.",
    "virtual-surround",
    "Dummy",
    "Freewheel",
)


def is_virtual_sink_props(node_name: str, props: Dict) -> bool:
    """Return True if a sink is virtual/DSP and MUST NOT be selected as a physical hardware target."""
    if not node_name:
        return True
    lowered = node_name.lower()
    if any(lowered.startswith(p.lower()) or p.lower() in lowered for p in ("xm2_spatial", "easyeffects", "virtual-surround", "effect_input.", "effect_output.")):
        return True
    if str(props.get("node.virtual", "")).lower() == "true":
        return True
    if props.get("factory.name") == "support.null-audio-sink":
        return True
    if props.get("media.class") != "Audio/Sink":
        return True
    return False


def classify_sink_kind(node_name: str, props: Dict) -> str:
    if node_name.startswith("bluez_output.") or props.get("device.api") == "bluez5":
        return "bluetooth"
    bus = str(props.get("device.bus", "")).lower()
    if bus == "usb" or ".usb-" in node_name:
        return "usb_dac"
    if "hdmi" in node_name.lower() or "hdmi" in str(props.get("device.profile.name", "")).lower():
        return "hdmi"
    return "wired_analog"


def _set_pdeathsig_sigterm() -> None:
    """Ensure child pipewire filter-chain dies immediately if parent Python process crashes."""
    try:
        libc = ctypes.CDLL("libc.so.6")
        PR_SET_PDEATHSIG = 1
        libc.prctl(PR_SET_PDEATHSIG, signal.SIGTERM)
    except Exception:
        pass


def _run_cmd(args: List[str], timeout: float = 3.0) -> Tuple[int, str]:
    env = dict(os.environ, LC_ALL="C")
    try:
        proc = subprocess.run(
            args,
            env=env,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
        return proc.returncode, proc.stdout
    except Exception:
        return 1, ""


def _parse_kv_array(arr: list) -> Dict[str, str]:
    """Parse PipeWire flat alternating [count, k1, v1, k2, v2, ...] arrays into dict."""
    out: Dict[str, str] = {}
    if not isinstance(arr, list) or len(arr) < 3:
        return out
    i = 1
    while i + 1 < len(arr):
        out[str(arr[i])] = str(arr[i + 1])
        i += 2
    return out


def query_pw_dump() -> List[Dict]:
    rc, out = _run_cmd(["pw-dump"], timeout=3.0)
    if rc != 0 or not out.strip():
        return []
    try:
        data = json.loads(out)
        return data if isinstance(data, list) else []
    except Exception:
        return []


def _get_sink_volume_pct(node_name: str) -> int:
    rc, out = _run_cmd(["pactl", "get-sink-volume", node_name], timeout=1.5)
    if rc == 0 and out:
        m = re.search(r"(\d+)%", out)
        if m:
            return int(max(0, min(150, int(m.group(1)))))
    return 100


def resolve_physical_sinks(pw_objects: Optional[List[Dict]] = None, include_volumes: Optional[bool] = None) -> List[Dict]:
    """Return sorted list of real physical hardware Audio/Sinks (never virtual/loopback sinks)."""
    if include_volumes is None:
        include_volumes = pw_objects is None
    objs = pw_objects if pw_objects is not None else query_pw_dump()

    devices_by_id: Dict[int, Dict] = {}
    for o in objs:
        if o.get("type") == "PipeWire:Interface:Device":
            devices_by_id[int(o["id"])] = o

    sinks: List[Dict] = []
    for o in objs:
        if o.get("type") != "PipeWire:Interface:Node":
            continue
        info = o.get("info") or {}
        props = info.get("props") or {}
        node_name = str(props.get("node.name", ""))
        if is_virtual_sink_props(node_name, props):
            continue

        dev_id = props.get("device.id")
        dev_obj = devices_by_id.get(int(dev_id)) if dev_id is not None and str(dev_id).isdigit() else None
        active_port = ""
        active_port_desc = ""
        ports: List[Dict] = []
        active_profile = ""
        bt_codec = str(props.get("api.bluez5.codec", ""))

        if dev_obj:
            d_params = (dev_obj.get("info") or {}).get("params") or {}
            routes = d_params.get("Route") or []
            for r in routes:
                if r.get("direction") == "Output":
                    active_port = str(r.get("name", ""))
                    active_port_desc = str(r.get("description", ""))
                    break
            for er in d_params.get("EnumRoute") or []:
                if er.get("direction") == "Output":
                    ports.append(
                        {
                            "name": str(er.get("name", "")),
                            "description": str(er.get("description", "")),
                            "available": str(er.get("available", "unknown")),
                        }
                    )
            profs = d_params.get("Profile") or []
            if profs:
                active_profile = str(profs[0].get("name", ""))

        fmt_list = (info.get("params") or {}).get("Format") or []
        rate = 48000
        channels = 2
        if fmt_list and isinstance(fmt_list[0], dict):
            rate = int(fmt_list[0].get("rate") or 48000)
            channels = int(fmt_list[0].get("channels") or 2)

        kind = classify_sink_kind(node_name, props)
        is_xm2 = WH1000XM2_BLUEZ_SUBSTR in node_name or "WH-1000XM2" in str(props.get("device.description", ""))

        # Priority order: XM2 BT > other BT > USB DAC > Wired Headphones > Wired Speakers > HDMI
        priority = 10
        if kind == "bluetooth":
            priority = 100 if is_xm2 else 85
        elif kind == "usb_dac":
            priority = 75
        elif kind == "wired_analog":
            priority = 65 if "headphones" in active_port.lower() else 40
        elif kind == "hdmi":
            priority = 20

        sinks.append(
            {
                "id": int(o["id"]),
                "serial": int(props.get("object.serial") or o["id"]),
                "node_name": node_name,
                "description": str(props.get("device.description") or props.get("node.description") or node_name),
                "nick": str(props.get("node.nick") or ""),
                "kind": kind,
                "is_xm2": is_xm2,
                "active_port": active_port,
                "active_port_desc": active_port_desc,
                "ports": ports,
                "device_id": int(dev_id) if dev_id is not None and str(dev_id).isdigit() else None,
                "device_name": str(props.get("device.name") or ""),
                "active_profile": active_profile,
                "bt_codec": bt_codec,
                "rate": rate,
                "channels": channels,
                "volume_pct": _get_sink_volume_pct(node_name) if include_volumes else 100,
                "state": str(info.get("state", "unknown")),
                "priority": priority,
            }
        )

    sinks.sort(key=lambda s: s["priority"], reverse=True)
    return sinks


def parse_bluetooth_cards(pw_objects: Optional[List[Dict]] = None) -> List[Dict]:
    """Extract paired/connected BlueZ devices and their A2DP/HFP profiles."""
    objs = pw_objects if pw_objects is not None else query_pw_dump()
    cards: List[Dict] = []

    # Read bluetoothctl paired devices + connected state
    rc_dev, dev_out = _run_cmd(["bluetoothctl", "devices"], timeout=2.0)
    paired_devices: List[Dict] = []
    if rc_dev == 0:
        for line in dev_out.splitlines():
            m = re.match(r"^Device\s+([0-9A-F:]{17})\s+(.+)$", line.strip(), re.I)
            if m:
                paired_devices.append({"mac": m.group(1).upper(), "name": m.group(2).strip()})

    for o in objs:
        if o.get("type") != "PipeWire:Interface:Device":
            continue
        info = o.get("info") or {}
        props = info.get("props") or {}
        dev_name = str(props.get("device.name", ""))
        if not dev_name.startswith("bluez_card."):
            continue

        params = info.get("params") or {}
        active_prof = ""
        if params.get("Profile"):
            active_prof = str(params["Profile"][0].get("name", ""))

        profiles: List[Dict] = []
        for ep in params.get("EnumProfile") or []:
            pname = str(ep.get("name", ""))
            pdesc = str(ep.get("description", pname))
            if pname == "off":
                continue
            avail = str(ep.get("available", "yes")) != "no"
            is_hfp = "headset" in pname.lower() or "hfp" in pname.lower() or "hsp" in pname.lower()
            profiles.append(
                {
                    "name": pname,
                    "description": pdesc,
                    "available": avail,
                    "is_hfp": is_hfp,
                    "priority": int(ep.get("priority", 0)),
                }
            )
        profiles.sort(key=lambda p: (not p["is_hfp"], p["priority"]), reverse=True)

        mac = str(props.get("api.bluez5.address", "")).upper()
        alias = str(props.get("device.description") or props.get("device.alias") or dev_name)
        battery = _read_bluez_battery(mac) if mac else None

        # Detect active codec from associated bluez_output node
        codec = ""
        for no in objs:
            if no.get("type") == "PipeWire:Interface:Node":
                nprops = (no.get("info") or {}).get("props") or {}
                if str(nprops.get("device.id", "")) == str(o["id"]) and nprops.get("media.class") == "Audio/Sink":
                    codec = str(nprops.get("api.bluez5.codec", ""))
                    break

        is_hfp = "headset" in active_prof.lower() or "hfp" in active_prof.lower() or "hsp" in active_prof.lower()
        cards.append(
            {
                "device_id": int(o["id"]),
                "card_name": dev_name,
                "mac": mac,
                "alias": alias,
                "is_xm2": mac == WH1000XM2_MAC or WH1000XM2_BLUEZ_SUBSTR in dev_name,
                "active_profile": active_prof,
                "codec": codec or _infer_codec_from_profile(active_prof),
                "is_hfp_warning": is_hfp,
                "battery_pct": battery,
                "profiles": profiles,
            }
        )

    return {
        "connected_cards": cards,
        "paired_devices": paired_devices,
    }


def _infer_codec_from_profile(profile_name: str) -> str:
    p = profile_name.lower()
    if "ldac" in p:
        return "ldac"
    if "aptx_hd" in p:
        return "aptx_hd"
    if "aptx" in p:
        return "aptx"
    if "sbc_xq" in p:
        return "sbc_xq"
    if "sbc" in p:
        return "sbc"
    if "aac" in p:
        return "aac"
    if "opus" in p:
        return "opus"
    if "msbc" in p or "headset" in p:
        return "msbc (HFP)"
    if p == "a2dp-sink":
        return "a2dp (auto)"
    return profile_name


def _read_bluez_battery(mac: str) -> Optional[int]:
    dev_path = "/org/bluez/hci0/dev_" + mac.replace(":", "_")
    rc, out = _run_cmd(
        [
            "gdbus",
            "call",
            "--system",
            "--dest",
            "org.bluez",
            "--object-path",
            dev_path,
            "--method",
            "org.freedesktop.DBus.Properties.Get",
            "org.bluez.Battery1",
            "Percentage",
        ],
        timeout=1.0,
    )
    if rc == 0:
        m = re.search(r"(\d+)", out)
        if m:
            return int(m.group(1))
    return None


class PipeWireManager:
    """
    Hermetic PipeWire DSP graph lifecycle manager:
    - Zero persistent files in ~/.config/pipewire/
    - Anti-orphan sweep on start & stop
    - Loop-proof physical sink routing
    - Event-driven hot-plug & Bluetooth HFP guardian via `pactl subscribe`
    - Per-(sink, port) acoustic profile memory
    """

    def __init__(self, on_state_change: Optional[Callable[[], None]] = None) -> None:
        ensure_dirs()
        self.on_state_change = on_state_change
        self.engine_proc: Optional[subprocess.Popen] = None
        self.subscribe_proc: Optional[asyncio.subprocess.Process] = None
        self._monitor_task: Optional[asyncio.Task] = None
        self._loop: Optional[asyncio.AbstractEventLoop] = None

        self.original_default_sink: Optional[str] = None
        self.original_clock_settings: Dict[str, str] = {}
        self.target_hw_sink: Optional[str] = None
        self.wired_anc_mode: str = "anc_on"  # "anc_on" | "passive"
        self.auto_lock_a2dp: bool = True
        self.sample_rate_mode: str = "48000"  # "auto_native" | "44100" | "48000" | "96000"
        self.quantum: int = 1024

        self.xm2_sink_id: Optional[int] = None
        self.xm2_sink_serial: Optional[int] = None
        self.xm2_out_id: Optional[int] = None
        self.xm2_out_serial: Optional[int] = None

        self.device_memory: Dict[str, Dict] = self._load_device_memory()
        self._app_stream_overrides: Dict[str, str] = {}  # stream node/app key -> "dsp" | "direct"
        self._last_device_switch_cb: Optional[Callable[[str, str], None]] = None
        self._cleaned_up = False
        self._last_profile_key: Optional[str] = None
        self._last_graph_sig: Optional[Tuple] = None

    def _load_device_memory(self) -> Dict[str, Dict]:
        if DEVICE_MEMORY_PATH.is_file():
            try:
                data = json.loads(DEVICE_MEMORY_PATH.read_text(encoding="utf-8"))
                if isinstance(data, dict):
                    return data
            except Exception:
                pass
        return {}

    def _save_device_memory(self) -> None:
        ensure_dirs()
        DEVICE_MEMORY_PATH.write_text(
            json.dumps(self.device_memory, indent=2, ensure_ascii=False),
            encoding="utf-8",
        )

    def remember_profile_for_current_device(self, preset_id: str, autoeq_profile_id: str) -> None:
        key = self.current_device_memory_key()
        if not key:
            return
        self.device_memory[key] = {
            "preset_id": preset_id,
            "autoeq_profile_id": autoeq_profile_id,
            "wired_anc_mode": self.wired_anc_mode,
        }
        self._save_device_memory()

    def current_device_memory_key(self, sinks: Optional[List[Dict]] = None) -> Optional[str]:
        if not self.target_hw_sink:
            return None
        slist = sinks if sinks is not None else resolve_physical_sinks()
        for s in slist:
            if s["node_name"] == self.target_hw_sink:
                port = s.get("active_port") or "default"
                if s["kind"] == "wired_analog" and "headphones" in port.lower():
                    return f"{s['node_name']}::{port}::{self.wired_anc_mode}"
                return f"{s['node_name']}::{port}"
        return self.target_hw_sink

    def cleanup_orphans(self) -> None:
        """Terminate any leftover xm2_studio pipewire filter-chain process from an earlier crash."""
        if ENGINE_PID_PATH.is_file():
            try:
                old_pid = int(ENGINE_PID_PATH.read_text().strip())
                if old_pid > 1 and old_pid != os.getpid():
                    os.kill(old_pid, signal.SIGTERM)
                    time.sleep(0.25)
                    try:
                        os.kill(old_pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
            except Exception:
                pass
            ENGINE_PID_PATH.unlink(missing_ok=True)

        # Also scan /proc for any stray `pipewire -c .../xm2_studio/filter-chain.conf`
        proc_dir = Path("/proc")
        for entry in proc_dir.iterdir():
            if not entry.name.isdigit():
                continue
            pid = int(entry.name)
            if pid == os.getpid():
                continue
            try:
                cmdline = (entry / "cmdline").read_bytes().replace(b"\x00", b" ").decode("utf-8", errors="ignore")
                if "pipewire" in cmdline and "xm2_studio/filter-chain.conf" in cmdline:
                    os.kill(pid, signal.SIGTERM)
                    time.sleep(0.2)
                    try:
                        os.kill(pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
            except Exception:
                continue

        # Recover default sink if saved_state.json remained from a crash
        if SAVED_STATE_PATH.is_file():
            try:
                saved = json.loads(SAVED_STATE_PATH.read_text(encoding="utf-8"))
                orig = saved.get("original_default_sink")
                if orig and "xm2_spatial" not in orig:
                    self._set_default_sink_by_name(orig)
                self._restore_clock_settings(saved.get("original_clock_settings") or {})
            except Exception:
                pass
            SAVED_STATE_PATH.unlink(missing_ok=True)

    def _capture_original_state(self, sinks: List[Dict]) -> None:
        _, def_sink = _run_cmd(["pactl", "get-default-sink"], timeout=2.0)
        def_sink = def_sink.strip()
        if def_sink and "xm2_spatial" not in def_sink:
            self.original_default_sink = def_sink
        elif sinks:
            self.original_default_sink = sinks[0]["node_name"]
        else:
            self.original_default_sink = None

        _, meta_out = _run_cmd(["pw-metadata", "-n", "settings"], timeout=2.0)
        clock_map: Dict[str, str] = {}
        for line in meta_out.splitlines():
            m = re.search(r"key:'(clock\.[^']+)'\s+value:'([^']*)'", line)
            if m:
                clock_map[m.group(1)] = m.group(2)
        self.original_clock_settings = clock_map

        SAVED_STATE_PATH.write_text(
            json.dumps(
                {
                    "original_default_sink": self.original_default_sink,
                    "original_clock_settings": self.original_clock_settings,
                },
                indent=2,
            ),
            encoding="utf-8",
        )

    def _restore_clock_settings(self, clock_map: Dict[str, str]) -> None:
        for key in ("clock.allowed-rates", "clock.force-rate", "clock.force-quantum"):
            if key in clock_map:
                _run_cmd(["pw-metadata", "-n", "settings", "0", key, clock_map[key]])

    def _write_filter_chain_conf(self, hw_sink_name: str) -> None:
        conf = f"""# Ephemeral XM2 Spatial Studio PipeWire Filter-Chain (auto-cleaned on exit)
context.properties = {{
    log.level = 0
}}

context.spa-libs = {{
    audio.convert.* = audioconvert/libspa-audioconvert
    support.*       = support/libspa-support
}}

context.modules = [
    {{ name = libpipewire-module-rt
        args = {{
            rt.prio = 83
        }}
        flags = [ ifexists nofail ]
    }}
    {{ name = libpipewire-module-protocol-native }}
    {{ name = libpipewire-module-client-node }}
    {{ name = libpipewire-module-adapter }}
    {{ name = libpipewire-module-filter-chain
        args = {{
            node.description = "XM2 Spatial Studio"
            media.name       = "XM2 Spatial Studio"
            filter.graph = {{
                nodes = [
                    {{
                        type   = ladspa
                        name   = xm2_core
                        plugin = "libxm2_spatial_dsp"
                        label  = "xm2_spatial_master"
                    }}
                ]
                inputs  = [ "xm2_core:In_FL" "xm2_core:In_FR" "xm2_core:In_FC" "xm2_core:In_LFE" "xm2_core:In_RL" "xm2_core:In_RR" "xm2_core:In_SL" "xm2_core:In_SR" ]
                outputs = [ "xm2_core:Out_L" "xm2_core:Out_R" ]
            }}
            capture.props = {{
                node.name               = "xm2_spatial_sink"
                node.description        = "XM2 Spatial Studio (7.1 Binaural)"
                media.class             = Audio/Sink
                audio.channels          = 8
                audio.position          = [ FL FR FC LFE RL RR SL SR ]
                monitor.channel-volumes = false
                channelmix.upmix        = false
                state.restore-props     = false
                state.restore-target    = false
            }}
            playback.props = {{
                node.name               = "xm2_spatial_output"
                media.class             = Stream/Output/Audio
                audio.channels          = 2
                audio.position          = [ FL FR ]
                node.passive            = false
                node.pause-on-idle      = false
                node.autoconnect        = true
                node.dont-reconnect     = false
                channelmix.upmix        = false
                state.restore-props     = false
                state.restore-target    = false
                target.object           = "{hw_sink_name}"
            }}
        }}
    }}
]
"""
        PW_CONF_PATH.write_text(conf, encoding="utf-8")

    def start(self, preferred_hw_sink: Optional[str] = None) -> None:
        self._cleaned_up = False
        self.cleanup_orphans()

        objs = query_pw_dump()
        sinks = resolve_physical_sinks(objs)
        self._capture_original_state(sinks)

        if preferred_hw_sink and any(s["node_name"] == preferred_hw_sink for s in sinks):
            self.target_hw_sink = preferred_hw_sink
        elif sinks:
            self.target_hw_sink = sinks[0]["node_name"]
        else:
            raise RuntimeError("Aucune sortie audio matérielle physique détectée sur PipeWire.")

        self._write_filter_chain_conf(self.target_hw_sink)

        env = dict(os.environ)
        existing_ladspa = env.get("LADSPA_PATH", "")
        env["LADSPA_PATH"] = f"{DSP_SO_PATH.parent}:{existing_ladspa}" if existing_ladspa else str(DSP_SO_PATH.parent)
        env["XM2_SHM_PATH"] = str(SHM_PATH)

        self.engine_proc = subprocess.Popen(
            ["pipewire", "-c", str(PW_CONF_PATH)],
            env=env,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            preexec_fn=_set_pdeathsig_sigterm,
            start_new_session=True,
        )
        ENGINE_PID_PATH.write_text(str(self.engine_proc.pid), encoding="utf-8")

        # Wait up to 4s for xm2_spatial_sink & xm2_spatial_output to register in PipeWire
        deadline = time.monotonic() + 4.0
        while time.monotonic() < deadline:
            if self.engine_proc.poll() is not None:
                err_txt = ""
                if self.engine_proc.stderr:
                    err_txt = self.engine_proc.stderr.read().decode("utf-8", errors="ignore")
                raise RuntimeError(f"Moteur PipeWire filter-chain arrêté prématurément: {err_txt}")

            objs = query_pw_dump()
            if self._locate_xm2_nodes(objs):
                break
            time.sleep(0.05)
        else:
            raise RuntimeError("Timeout d'apparition du sink xm2_spatial_sink dans PipeWire.")

        # Pin xm2_spatial_output directly to hardware BEFORE switching default sink (zero loop!)
        self._pin_output_to_hw(self.target_hw_sink, objs)
        self._set_default_sink_by_name("xm2_spatial_sink", objs)
        _run_cmd(["pactl", "set-sink-volume", "xm2_spatial_sink", "100%"])
        self.route_all_app_streams(objs)

    def _locate_xm2_nodes(self, objs: List[Dict]) -> bool:
        sink_id = None
        sink_serial = None
        out_id = None
        out_serial = None
        for o in objs:
            if o.get("type") != "PipeWire:Interface:Node":
                continue
            props = (o.get("info") or {}).get("props") or {}
            name = props.get("node.name")
            if name == "xm2_spatial_sink":
                sink_id = int(o["id"])
                sink_serial = int(props.get("object.serial") or sink_id)
            elif name == "xm2_spatial_output":
                out_id = int(o["id"])
                out_serial = int(props.get("object.serial") or out_id)

        self.xm2_sink_id = sink_id
        self.xm2_sink_serial = sink_serial
        self.xm2_out_id = out_id
        self.xm2_out_serial = out_serial
        return sink_id is not None and out_id is not None

    def _pin_output_to_hw(self, hw_sink_name: str, objs: Optional[List[Dict]] = None) -> bool:
        objs = objs if objs is not None else query_pw_dump()
        self._locate_xm2_nodes(objs)
        sinks = resolve_physical_sinks(objs)
        hw = next((s for s in sinks if s["node_name"] == hw_sink_name), None)
        if not hw or self.xm2_out_id is None:
            return False

        # Ensure neither sink is muted
        _run_cmd(["pactl", "set-sink-mute", hw_sink_name, "0"])
        _run_cmd(["pactl", "set-sink-mute", "xm2_spatial_sink", "0"])

        # Metadata target pinning (WirePlumber honors target.object / target.node immediately)
        _run_cmd(["pw-metadata", "-n", "default", str(self.xm2_out_id), "target.object", str(hw["serial"]), "Spa:Id"])
        _run_cmd(["pw-metadata", "-n", "default", str(self.xm2_out_id), "target.node", str(hw["id"]), "Spa:Id"])

        # Also move via PulseAudio compat if sink-input is registered
        for si in self._list_raw_sink_inputs():
            if si["node_name"] == "xm2_spatial_output":
                _run_cmd(["pactl", "move-sink-input", str(si["index"]), hw_sink_name])
                break

        # Verify no accidental link to xm2_spatial_sink exists; clean & relink via pw-link if needed
        self._verify_and_repair_output_links(hw_sink_name, objs)
        self.target_hw_sink = hw_sink_name
        return True

    def _verify_and_repair_output_links(self, hw_sink_name: str, objs: List[Dict]) -> None:
        if self.xm2_out_id is None:
            return
        hw_node = None
        for o in objs:
            if o.get("type") == "PipeWire:Interface:Node":
                if (o.get("info") or {}).get("props", {}).get("node.name") == hw_sink_name:
                    hw_node = int(o["id"])
                    break
        if hw_node is None:
            return

        # Inspect active links from xm2_spatial_output
        linked_targets = set()
        for o in objs:
            if o.get("type") == "PipeWire:Interface:Link":
                info = o.get("info") or {}
                if info.get("output-node-id") == self.xm2_out_id:
                    linked_targets.add(info.get("input-node-id"))

        if hw_node in linked_targets and self.xm2_sink_id not in linked_targets:
            return

        # Disconnect any wrong links and connect directly to hw_sink_name
        _, link_txt = _run_cmd(["pw-link", "-l"])
        cur_port = None
        for line in link_txt.splitlines():
            if not line.startswith(" ") and line.strip():
                cur_port = line.strip()
            elif cur_port and cur_port.startswith("xm2_spatial_output:") and "|->" in line:
                dst = line.split("|->", 1)[1].strip()
                if not dst.startswith(hw_sink_name + ":"):
                    _run_cmd(["pw-link", "-d", cur_port, dst])

        _, outs_txt = _run_cmd(["pw-link", "-o"])
        _, ins_txt = _run_cmd(["pw-link", "-i"])
        out_ports = sorted([p.strip() for p in outs_txt.splitlines() if p.strip().startswith("xm2_spatial_output:")])
        in_ports = [p.strip() for p in ins_txt.splitlines() if p.strip().startswith(hw_sink_name + ":")]
        fl_in = next((p for p in in_ports if p.endswith(":playback_FL")), in_ports[0] if len(in_ports) >= 1 else None)
        fr_in = next((p for p in in_ports if p.endswith(":playback_FR")), in_ports[1] if len(in_ports) >= 2 else None)
        if len(out_ports) >= 2 and fl_in and fr_in:
            _run_cmd(["pw-link", out_ports[0], fl_in])
            _run_cmd(["pw-link", out_ports[1], fr_in])

    def _set_default_sink_by_name(self, sink_name: str, objs: Optional[List[Dict]] = None) -> None:
        objs = objs if objs is not None else query_pw_dump()
        for o in objs:
            if o.get("type") == "PipeWire:Interface:Node":
                props = (o.get("info") or {}).get("props") or {}
                if props.get("media.class") == "Audio/Sink" and props.get("node.name") == sink_name:
                    _run_cmd(["wpctl", "set-default", str(o["id"])])
                    break
        _run_cmd(["pactl", "set-default-sink", sink_name])

    def _list_raw_sink_inputs(self) -> List[Dict]:
        rc, raw = _run_cmd(["pactl", "list", "sink-inputs"], timeout=2.5)
        if rc != 0 or not raw:
            return []
        out: List[Dict] = []
        for block in re.split(r"(?=^Sink Input #\d+)", raw, flags=re.M):
            m_id = re.match(r"^Sink Input #(\d+)", block.strip())
            if not m_id:
                continue
            idx = int(m_id.group(1))
            m_sink = re.search(r"^\s*Sink:\s*(\d+)", block, re.M)
            m_spec = re.search(r"Sample Specification:\s*\S+\s+(\d+)ch\s+(\d+Hz)", block)
            m_app = re.search(r'application\.name\s*=\s*"([^"]+)"', block)
            m_media = re.search(r'media\.name\s*=\s*"([^"]+)"', block)
            m_node = re.search(r'node\.name\s*=\s*"([^"]+)"', block)
            m_corked = re.search(r"^\s*Corked:\s*(\w+)", block, re.M)

            node_name = m_node.group(1) if m_node else ""
            app_name = m_app.group(1) if m_app else (node_name or "Flux inconnu")
            media_name = m_media.group(1) if m_media else ""
            channels = int(m_spec.group(1)) if m_spec else 2
            rate_str = m_spec.group(2) if m_spec else "48000Hz"

            out.append(
                {
                    "index": idx,
                    "sink_id": int(m_sink.group(1)) if m_sink else -1,
                    "node_name": node_name,
                    "app_name": app_name,
                    "media_name": media_name,
                    "channels": channels,
                    "rate": rate_str,
                    "corked": (m_corked.group(1).lower() == "yes") if m_corked else False,
                    "is_internal": bool(
                        re.search(r"xm2_spatial|easy\s*effects|ee_soe_|virtual[- ]surround", block, re.I)
                    ),
                }
            )
        return out

    def _build_sink_id_map(self, objs: Optional[List[Dict]] = None) -> Dict[int, str]:
        """Build an exhaustive sink_id/serial -> node_name lookup table from PipeWire + Pulse compat."""
        sink_map: Dict[int, str] = {}
        if self.xm2_sink_id is not None:
            sink_map[int(self.xm2_sink_id)] = "xm2_spatial_sink"
        if self.xm2_sink_serial is not None:
            sink_map[int(self.xm2_sink_serial)] = "xm2_spatial_sink"

        for o in objs or []:
            if o.get("type") == "PipeWire:Interface:Node":
                props = (o.get("info") or {}).get("props") or {}
                if props.get("media.class") == "Audio/Sink":
                    sname = str(props.get("node.name", ""))
                    if not sname:
                        continue
                    sink_map[int(o["id"])] = sname
                    if props.get("object.serial") is not None:
                        sink_map[int(props["object.serial"])] = sname

        # Fallback / authoritative PulseAudio index mapping (matches `pactl list sink-inputs` Sink: <N>)
        rc, short_out = _run_cmd(["pactl", "list", "short", "sinks"], timeout=1.5)
        if rc == 0 and short_out:
            for line in short_out.splitlines():
                parts = line.split("\t")
                if len(parts) >= 2 and parts[0].strip().isdigit():
                    sink_map[int(parts[0].strip())] = parts[1].strip()
        return sink_map

    def route_all_app_streams(self, objs: Optional[List[Dict]] = None) -> bool:
        """Ensure every application stream matches its desired route (DSP by default, or Direct override).

        Returns True if one or more streams were moved.
        """
        objs = objs if objs is not None else query_pw_dump()
        sink_id_to_name = self._build_sink_id_map(objs)

        moved = False
        for si in self._list_raw_sink_inputs():
            if si["is_internal"]:
                continue
            key = self._stream_key(si)
            mode = self._app_stream_overrides.get(key, "dsp")
            desired_sink = self.target_hw_sink if (mode == "direct" and self.target_hw_sink) else "xm2_spatial_sink"
            current_sink = sink_id_to_name.get(si["sink_id"], "")
            if desired_sink and current_sink != desired_sink:
                rc, _ = _run_cmd(["pactl", "move-sink-input", str(si["index"]), desired_sink])
                if rc == 0:
                    moved = True
        return moved

    def set_hardware_volume(self, sink_name: str, volume_pct: int) -> bool:
        pct = int(max(0, min(100, volume_pct)))
        rc, _ = _run_cmd(["pactl", "set-sink-volume", sink_name, f"{pct}%"], timeout=2.0)
        return rc == 0

    def _stream_key(self, si: Dict) -> str:
        return f"{si['app_name']}::{si['node_name']}"

    def set_stream_route_override(self, stream_index: int, target_mode: str) -> None:
        mode = "direct" if target_mode == "direct" else "dsp"
        for si in self._list_raw_sink_inputs():
            if si["index"] == stream_index and not si["is_internal"]:
                self._app_stream_overrides[self._stream_key(si)] = mode
                dest = self.target_hw_sink if (mode == "direct" and self.target_hw_sink) else "xm2_spatial_sink"
                if dest:
                    _run_cmd(["pactl", "move-sink-input", str(stream_index), dest])
                    # Give PipeWire/WirePlumber a brief beat to reflect the new sink before snapshotting
                    time.sleep(0.05)
                break

    def list_active_streams(self, objs: Optional[List[Dict]] = None) -> List[Dict]:
        objs = objs if objs is not None else query_pw_dump()
        sink_id_to_name = self._build_sink_id_map(objs)

        streams: List[Dict] = []
        for si in self._list_raw_sink_inputs():
            if si["is_internal"]:
                continue
            key = self._stream_key(si)
            sink_name = sink_id_to_name.get(si["sink_id"], "")
            override = self._app_stream_overrides.get(key)
            if sink_name == "xm2_spatial_sink":
                route_mode = "dsp"
            elif sink_name:
                # Known physical sink: only report "direct" if user chose direct OR DSP sink isn't running
                route_mode = "direct" if (override == "direct" or self.xm2_sink_id is None) else "dsp"
            else:
                # Transient lookup miss (e.g. pw-dump race): never falsely bounce to "direct"
                route_mode = override if override in ("dsp", "direct") else "dsp"
            streams.append(
                {
                    "index": si["index"],
                    "app_name": si["app_name"],
                    "media_name": si["media_name"],
                    "node_name": si["node_name"],
                    "channels": si["channels"],
                    "channel_label": {1: "1.0 Mono", 2: "2.0 Stéréo", 6: "5.1 Surround", 8: "7.1 Surround"}.get(
                        si["channels"], f"{si['channels']}ch"
                    ),
                    "rate": si["rate"],
                    "corked": si["corked"],
                    "routed_to": route_mode,
                    "sink_name": sink_name or ("xm2_spatial_sink" if route_mode == "dsp" else ""),
                }
            )
        return streams

    def select_output_sink(self, hw_sink_name: str) -> bool:
        objs = query_pw_dump()
        sinks = resolve_physical_sinks(objs)
        if not any(s["node_name"] == hw_sink_name for s in sinks):
            return False
        ok = self._pin_output_to_hw(hw_sink_name, objs)
        if ok:
            self.route_all_app_streams(objs)
            self._notify_device_memory_check(sinks)
        return ok

    def set_wired_anc_mode(self, mode: str) -> None:
        self.wired_anc_mode = "passive" if mode == "passive" else "anc_on"
        self._notify_device_memory_check()

    def _notify_device_memory_check(self, sinks: Optional[List[Dict]] = None) -> None:
        key = self.current_device_memory_key(sinks)
        if key and key != self._last_profile_key:
            self._last_profile_key = key
            if self._last_device_switch_cb:
                self._last_device_switch_cb(key, self.wired_anc_mode)

    def set_sample_rate_mode(self, mode: str) -> None:
        self.sample_rate_mode = mode
        if mode == "auto_native":
            _run_cmd(["pw-metadata", "-n", "settings", "0", "clock.allowed-rates", "[ 44100 48000 88200 96000 ]"])
            _run_cmd(["pw-metadata", "-n", "settings", "0", "clock.force-rate", "0"])
        elif mode in ("44100", "48000", "88200", "96000"):
            _run_cmd(["pw-metadata", "-n", "settings", "0", "clock.allowed-rates", f"[ {mode} ]"])
            _run_cmd(["pw-metadata", "-n", "settings", "0", "clock.force-rate", mode])

    def set_quantum(self, quantum: int) -> None:
        q = int(max(128, min(2048, quantum)))
        self.quantum = q
        _run_cmd(["pw-metadata", "-n", "settings", "0", "clock.force-quantum", str(q)])

    def set_bluetooth_profile(self, card_name: str, profile_name: str) -> bool:
        # Before setting A2DP, ensure default mic is internal ALSA so apps don't drag BT back to HFP
        if "a2dp" in profile_name.lower():
            self._prefer_internal_mic_source()
        rc, _ = _run_cmd(["pactl", "set-card-profile", card_name, profile_name], timeout=4.0)
        if rc == 0:
            time.sleep(0.35)
            objs = query_pw_dump()
            sinks = resolve_physical_sinks(objs)
            bt_sink = next((s for s in sinks if s["device_name"] == card_name), None)
            if bt_sink:
                self._pin_output_to_hw(bt_sink["node_name"], objs)
            return True
        return False

    def restore_a2dp(self, card_name: Optional[str] = None) -> bool:
        objs = query_pw_dump()
        bt = parse_bluetooth_cards(objs)
        cards = bt["connected_cards"]
        target_card = None
        if card_name:
            target_card = next((c for c in cards if c["card_name"] == card_name), None)
        if not target_card and cards:
            target_card = cards[0]
        if not target_card:
            return False

        a2dp_profs = [p for p in target_card["profiles"] if not p["is_hfp"] and p["available"]]
        if not a2dp_profs:
            return False
        best = next((p for p in a2dp_profs if "ldac" in p["name"]), a2dp_profs[0])
        return self.set_bluetooth_profile(target_card["card_name"], best["name"])

    def _prefer_internal_mic_source(self) -> None:
        objs = query_pw_dump()
        for o in objs:
            if o.get("type") == "PipeWire:Interface:Node":
                props = (o.get("info") or {}).get("props") or {}
                if props.get("media.class") == "Audio/Source" and str(props.get("node.name", "")).startswith("alsa_input."):
                    _run_cmd(["pactl", "set-default-source", str(props["node.name"])])
                    _run_cmd(["wpctl", "set-default", str(o["id"])])
                    break

    async def connect_bluetooth_device(self, mac: str = WH1000XM2_MAC) -> Tuple[bool, str]:
        proc = await asyncio.create_subprocess_exec(
            "bluetoothctl",
            "connect",
            mac,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
        )
        try:
            stdout, _ = await asyncio.wait_for(proc.communicate(), timeout=12.0)
            msg = stdout.decode("utf-8", errors="ignore").strip()
            return proc.returncode == 0, msg
        except asyncio.TimeoutError:
            proc.kill()
            return False, "Timeout de connexion Bluetooth"

    def get_hardware_snapshot(self) -> Dict:
        objs = query_pw_dump()
        sinks = resolve_physical_sinks(objs, include_volumes=True)
        bt = parse_bluetooth_cards(objs)
        xm2_alive = self._locate_xm2_nodes(objs)
        streams = self.list_active_streams(objs=objs)

        active_sink = next((s for s in sinks if s["node_name"] == self.target_hw_sink), None)
        return {
            "engine_running": bool(self.engine_proc and self.engine_proc.poll() is None and xm2_alive),
            "xm2_sink_id": self.xm2_sink_id,
            "xm2_sink_serial": self.xm2_sink_serial,
            "target_hw_sink": self.target_hw_sink,
            "active_sink": active_sink,
            "physical_sinks": sinks,
            "bluetooth": bt,
            "auto_lock_a2dp": self.auto_lock_a2dp,
            "wired_anc_mode": self.wired_anc_mode,
            "sample_rate_mode": self.sample_rate_mode,
            "quantum": self.quantum,
            "active_streams": streams,
            "device_memory_key": self.current_device_memory_key(sinks),
        }

    async def start_event_monitor(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop
        self._monitor_task = asyncio.create_task(self._pactl_subscribe_loop())

    async def _pactl_subscribe_loop(self) -> None:
        """Event-driven PipeWire/Pulse hot-plug watcher (zero polling)."""
        while not self._cleaned_up:
            try:
                env = dict(os.environ, LC_ALL="C")
                self.subscribe_proc = await asyncio.create_subprocess_exec(
                    "pactl",
                    "subscribe",
                    env=env,
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.DEVNULL,
                )
                pending_event = False
                last_check = time.monotonic()

                while not self._cleaned_up and self.subscribe_proc.stdout:
                    try:
                        line_b = await asyncio.wait_for(self.subscribe_proc.stdout.readline(), timeout=1.0)
                    except asyncio.TimeoutError:
                        # Periodic safety check on BT HFP / loop prevention without rapid polling
                        if pending_event or (time.monotonic() - last_check > 4.0):
                            pending_event = False
                            last_check = time.monotonic()
                            await asyncio.to_thread(self._handle_graph_event)
                        continue

                    if not line_b:
                        break
                    line = line_b.decode("utf-8", errors="ignore")
                    if any(k in line for k in ("on sink", "on card", "on sink-input", "on server")):
                        pending_event = True
                        # Coalesce rapid burst events for 100 ms
                        await asyncio.sleep(0.10)
                        while self.subscribe_proc.stdout and not self.subscribe_proc.stdout.at_eof():
                            try:
                                _ = await asyncio.wait_for(self.subscribe_proc.stdout.readline(), timeout=0.01)
                            except asyncio.TimeoutError:
                                break
                        pending_event = False
                        last_check = time.monotonic()
                        await asyncio.to_thread(self._handle_graph_event)
            except asyncio.CancelledError:
                break
            except Exception:
                await asyncio.sleep(1.0)

    def _handle_graph_event(self) -> None:
        if self._cleaned_up:
            return
        objs = query_pw_dump()
        if not objs:
            return
        sinks = resolve_physical_sinks(objs)
        if not sinks:
            return

        # 1. Check if current target_hw_sink disappeared or a higher-priority hot-plugged device arrived (e.g. BT XM2 / USB DAC)
        current = next((s for s in sinks if s["node_name"] == self.target_hw_sink), None)
        if current is None:
            # Immediate failover to highest-priority available physical sink (zero silence / zero loop!)
            self._pin_output_to_hw(sinks[0]["node_name"], objs)
        else:
            # Auto-switch if WH-1000XM2 Bluetooth or a USB DAC newly appeared and has higher priority than internal speakers/jack
            if sinks[0]["node_name"] != current["node_name"] and sinks[0]["kind"] in ("bluetooth", "usb_dac"):
                if current["kind"] == "wired_analog":
                    self._pin_output_to_hw(sinks[0]["node_name"], objs)
                else:
                    self._verify_and_repair_output_links(current["node_name"], objs)
            else:
                self._verify_and_repair_output_links(current["node_name"], objs)

        # 2. Enforce HFP auto-lock rescue if enabled
        bt = parse_bluetooth_cards(objs)
        if self.auto_lock_a2dp:
            for c in bt["connected_cards"]:
                if c["is_hfp_warning"]:
                    self.restore_a2dp(c["card_name"])
                    break

        # 3. Route any newly spawned application streams into xm2_spatial_sink
        moved = self.route_all_app_streams(objs)
        if moved:
            # Wait briefly for PipeWire to settle the moved stream so UI never sees a transient bounce
            time.sleep(0.06)
        self._notify_device_memory_check(sinks)

        # Only broadcast when graph / stream / BT state actually changed (avoids idle 4s churn)
        streams_now = self.list_active_streams(objs=objs)
        graph_sig = (
            self.target_hw_sink,
            tuple((s["node_name"], s["active_port"], s["bt_codec"]) for s in sinks),
            tuple((c["card_name"], c["active_profile"], c["is_hfp_warning"], c["battery_pct"]) for c in bt["connected_cards"]),
            tuple((st["index"], st["app_name"], st["media_name"], st["corked"], st["routed_to"]) for st in streams_now),
        )
        if moved or graph_sig != self._last_graph_sig:
            self._last_graph_sig = graph_sig
            if self.on_state_change:
                self.on_state_change()

    def shutdown(self) -> None:
        """Idempotent hermetic teardown: restore original sink & clocks, destroy xm2_spatial_sink immediately."""
        if self._cleaned_up:
            return
        self._cleaned_up = True

        if self._monitor_task and not self._monitor_task.done():
            self._monitor_task.cancel()
        if self.subscribe_proc and self.subscribe_proc.returncode is None:
            try:
                self.subscribe_proc.terminate()
            except Exception:
                pass

        # 1. Restore default sink BEFORE killing filter-chain so active apps don't glitch onto dummy/wrong sink
        objs = query_pw_dump()
        phys_sinks = resolve_physical_sinks(objs)
        restore_sink = self.original_default_sink
        if not restore_sink or not any(s["node_name"] == restore_sink for s in phys_sinks):
            # Also check if original was a user sink like easyeffects that still exists
            all_sink_names = {
                (o.get("info") or {}).get("props", {}).get("node.name")
                for o in objs
                if o.get("type") == "PipeWire:Interface:Node"
                and (o.get("info") or {}).get("props", {}).get("media.class") == "Audio/Sink"
            }
            if restore_sink not in all_sink_names:
                restore_sink = phys_sinks[0]["node_name"] if phys_sinks else None

        if restore_sink:
            self._set_default_sink_by_name(restore_sink, objs)
            for si in self._list_raw_sink_inputs():
                if not si["is_internal"]:
                    _run_cmd(["pactl", "move-sink-input", str(si["index"]), restore_sink])

        # 2. Restore original PipeWire clock settings
        self._restore_clock_settings(self.original_clock_settings)

        # 3. Terminate child pipewire filter-chain process
        if self.engine_proc and self.engine_proc.poll() is None:
            try:
                self.engine_proc.terminate()
                self.engine_proc.wait(timeout=1.5)
            except subprocess.TimeoutExpired:
                self.engine_proc.kill()
                try:
                    self.engine_proc.wait(timeout=1.0)
                except Exception:
                    pass
            except Exception:
                pass

        # 4. Double-ensure zero leftover pids/files
        ENGINE_PID_PATH.unlink(missing_ok=True)
        PW_CONF_PATH.unlink(missing_ok=True)
        SAVED_STATE_PATH.unlink(missing_ok=True)
        SHM_PATH.unlink(missing_ok=True)
