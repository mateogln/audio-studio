from __future__ import annotations

import argparse
import atexit
import os
import shutil
import signal
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Optional

import uvicorn

from .autoeq import AutoEqLibrary
from .config import APP_PID_PATH, PROJECT_ROOT, RUNTIME_DIR, ensure_dirs
from .hrir_loader import HrirLibrary
from .pipewire_manager import PipeWireManager, _set_pdeathsig_sigterm
from .presets import PresetManager
from .server import StudioController, create_app
from .shm_bridge import DspBridge


APP_PROFILE_DIR = RUNTIME_DIR / "chrome_app_profile"


def _find_free_port(preferred: int = 18420) -> int:
    for p in (preferred, 0):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                s.bind(("127.0.0.1", p))
                return int(s.getsockname()[1])
            except OSError:
                continue
    return 18420


def _find_app_browser() -> Optional[str]:
    for name in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "brave-browser"):
        found = shutil.which(name)
        if found:
            return found
    return None


def run_studio(headless: bool = False, port: int = 18420) -> int:
    ensure_dirs()
    APP_PID_PATH.write_text(str(os.getpid()), encoding="utf-8")

    autoeq_lib = AutoEqLibrary()
    hrir_lib = HrirLibrary()
    bridge = DspBridge(autoeq_lib=autoeq_lib, hrir_lib=hrir_lib)
    pw = PipeWireManager()
    preset_mgr = PresetManager()

    # Start PipeWire hermetic DSP graph before UI opens
    pw.start()

    initial_key = pw.current_device_memory_key()
    shutdown_lock = threading.Lock()
    cleaned = {"done": False}
    ui_state: dict = {
        "main_loop": None,
        "window_proc": None,
        "tray": None,
        "server": None,
        "visible": not headless,
        "minimized_to_tray": False,
        "telemetry_before_hide": True,
    }

    def terminate_app_window() -> None:
        proc: Optional[subprocess.Popen] = ui_state["window_proc"]
        ui_state["window_proc"] = None
        if proc is None:
            return
        if proc.poll() is None:
            try:
                os.killpg(proc.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
            except Exception:
                try:
                    proc.terminate()
                except Exception:
                    pass
            try:
                proc.wait(timeout=0.4)
            except subprocess.TimeoutExpired:
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except Exception:
                    try:
                        proc.kill()
                    except Exception:
                        pass
                try:
                    proc.wait(timeout=0.5)
                except Exception:
                    pass

    def full_shutdown(*_args) -> None:
        with shutdown_lock:
            if cleaned["done"]:
                return
            cleaned["done"] = True
        if ui_state["tray"]:
            try:
                ui_state["tray"].stop()
            except Exception:
                pass
        if ui_state["server"]:
            ui_state["server"].should_exit = True
        terminate_app_window()
        pw.shutdown()
        bridge.close()
        APP_PID_PATH.unlink(missing_ok=True)
        shutil.rmtree(APP_PROFILE_DIR, ignore_errors=True)
        loop = ui_state["main_loop"]
        if loop is not None:
            try:
                loop.quit()
            except Exception:
                pass

    atexit.register(full_shutdown)

    actual_port = _find_free_port(port)
    (RUNTIME_DIR / "server.port").write_text(str(actual_port), encoding="utf-8")

    def spawn_app_window() -> None:
        if cleaned["done"] or headless:
            return
        existing: Optional[subprocess.Popen] = ui_state["window_proc"]
        if existing is not None and existing.poll() is None:
            return

        browser_bin = _find_app_browser()
        if not browser_bin:
            raise RuntimeError("Aucun navigateur compatible --app (google-chrome/chromium) trouvé.")

        APP_PROFILE_DIR.mkdir(parents=True, exist_ok=True)
        for lock_name in ("SingletonLock", "SingletonSocket", "SingletonCookie"):
            (APP_PROFILE_DIR / lock_name).unlink(missing_ok=True)

        proc = subprocess.Popen(
            [
                browser_bin,
                f"--app=http://127.0.0.1:{actual_port}/",
                f"--user-data-dir={APP_PROFILE_DIR}",
                "--class=xm2-spatial-studio",
                "--window-size=1380,860",
                "--no-first-run",
                "--no-default-browser-check",
                "--disable-extensions",
                "--disable-sync",
                "--disable-background-networking",
                "--disable-features=Translate,MediaRouter",
                "--autoplay-policy=no-user-gesture-required",
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
            preexec_fn=_set_pdeathsig_sigterm,
        )
        ui_state["window_proc"] = proc
        ui_state["visible"] = True
        ui_state["minimized_to_tray"] = False
        bridge.set_telemetry_enabled(bool(ui_state.get("telemetry_before_hide", True)))

    def show_window() -> None:
        if cleaned["done"] or headless:
            return
        proc: Optional[subprocess.Popen] = ui_state["window_proc"]
        if proc is None or proc.poll() is not None:
            spawn_app_window()
        else:
            ui_state["visible"] = True
            ui_state["minimized_to_tray"] = False
            bridge.set_telemetry_enabled(bool(ui_state.get("telemetry_before_hide", True)))
        if ui_state["tray"]:
            ui_state["tray"].refresh_menu()

    def hide_window() -> None:
        if cleaned["done"] or headless:
            return
        ui_state["telemetry_before_hide"] = bool(bridge.state.get("telemetry_enabled", True))
        ui_state["minimized_to_tray"] = True
        ui_state["visible"] = False
        terminate_app_window()
        bridge.set_telemetry_enabled(False)
        if ui_state["tray"]:
            ui_state["tray"].refresh_menu()

    def toggle_window() -> None:
        if ui_state["visible"]:
            hide_window()
        else:
            show_window()

    def _schedule_on_glib(fn) -> None:
        if headless:
            fn()
            return
        from gi.repository import GLib
        GLib.idle_add(lambda: (fn(), False)[1])

    def refresh_tray() -> None:
        if ui_state["tray"] and not headless:
            from gi.repository import GLib
            GLib.idle_add(lambda: (ui_state["tray"].refresh_menu(), False)[1])

    controller = StudioController(
        bridge=bridge,
        pw=pw,
        preset_mgr=preset_mgr,
        on_window_show=lambda: _schedule_on_glib(show_window),
        on_window_hide=lambda: _schedule_on_glib(hide_window),
        on_app_quit=lambda: _schedule_on_glib(full_shutdown),
        on_tray_refresh=refresh_tray,
    )

    if initial_key:
        controller._on_device_switched(initial_key, pw.wired_anc_mode)
    else:
        controller.apply_preset("music_bs2b", remember=False)

    fastapi_app = create_app(controller)
    uvi_config = uvicorn.Config(
        fastapi_app,
        host="127.0.0.1",
        port=actual_port,
        log_level="warning",
        access_log=False,
        ws="websockets-sansio",
    )
    uvi_server = uvicorn.Server(uvi_config)
    ui_state["server"] = uvi_server

    server_thread = threading.Thread(target=uvi_server.run, name="xm2-uvicorn", daemon=True)
    server_thread.start()

    deadline = time.monotonic() + 4.0
    while time.monotonic() < deadline and not uvi_server.started:
        time.sleep(0.03)

    if headless:
        stop_event = threading.Event()

        def _sig_handler(_signum, _frame) -> None:
            stop_event.set()

        for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
            signal.signal(sig, _sig_handler)

        print(
            f"XM2 Spatial Studio headless ready on http://127.0.0.1:{actual_port} "
            f"(sink=xm2_spatial_sink -> {pw.target_hw_sink})",
            flush=True,
        )
        try:
            while not stop_event.is_set():
                stop_event.wait(0.3)
        finally:
            full_shutdown()
            server_thread.join(timeout=2.0)
        return 0

    # GUI Mode: GLib.MainLoop + Native GNOME StatusNotifierItem Tray + Dedicated Chrome App Window
    from gi.repository import GLib
    from .tray_sni import StatusNotifierTray

    def get_tray_summary() -> dict:
        snap = pw.get_hardware_snapshot()
        active = snap.get("active_sink")
        bt_cards = snap.get("bluetooth", {}).get("connected_cards", [])
        hfp_warn = any(c.get("is_hfp_warning") for c in bt_cards)
        label = active["description"] if active else "Aucune"
        if active and active.get("kind") == "bluetooth" and active.get("bt_codec"):
            label = f"{label} ({active['bt_codec'].upper()})"
        elif active and active.get("rate"):
            label = f"{label} ({active['rate']//1000} kHz)"
        pid = str(bridge.state.get("preset_id", ""))
        cur_preset = preset_mgr.get(pid)
        custom_presets = [
            {"id": p["id"], "name": p["name"]}
            for p in preset_mgr.list_all()
            if not p.get("builtin", True)
        ]
        return {
            "output_label": label,
            "bypass_on": bridge.state.get("bypass_mode", "off") != "off",
            "preset_id": pid,
            "preset_name": cur_preset["name"] if cur_preset else pid,
            "custom_presets": custom_presets,
            "eco_mode": not bool(bridge.state.get("telemetry_enabled", True)),
            "hfp_warning": hfp_warn,
            "window_visible": ui_state["visible"],
        }

    def tray_apply_preset(pid: str) -> None:
        controller.apply_preset(pid)
        controller._schedule_state_broadcast()

    def tray_restore_a2dp() -> None:
        pw.restore_a2dp()
        controller._schedule_state_broadcast()

    def tray_toggle_eco() -> None:
        next_tel = not bool(bridge.state.get("telemetry_enabled", True))
        ui_state["telemetry_before_hide"] = next_tel
        bridge.set_telemetry_enabled(next_tel)
        controller._schedule_state_broadcast()

    icon_theme_dir = Path.home() / ".local" / "share" / "icons"
    try:
        src_icon = PROJECT_ROOT / "assets" / "xm2-spatial-studio.svg"
        dst_icon = icon_theme_dir / "hicolor" / "scalable" / "apps" / "xm2-spatial-studio.svg"
        if src_icon.is_file():
            dst_icon.parent.mkdir(parents=True, exist_ok=True)
            if not dst_icon.is_file() or dst_icon.read_bytes() != src_icon.read_bytes():
                shutil.copy2(src_icon, dst_icon)
    except Exception:
        pass

    tray = StatusNotifierTray(
        icon_theme_dir=icon_theme_dir,
        on_toggle_window=toggle_window,
        on_toggle_bypass=controller.toggle_bypass,
        on_apply_preset=tray_apply_preset,
        on_restore_a2dp=tray_restore_a2dp,
        on_toggle_eco=tray_toggle_eco,
        on_quit=full_shutdown,
        get_summary=get_tray_summary,
    )
    ui_state["tray"] = tray
    tray.start()

    main_loop = GLib.MainLoop()
    ui_state["main_loop"] = main_loop

    spawn_app_window()

    def watch_window_process() -> bool:
        if cleaned["done"]:
            return False
        proc: Optional[subprocess.Popen] = ui_state["window_proc"]
        if not ui_state["minimized_to_tray"] and proc is not None and proc.poll() is not None:
            # User closed the window via the window X button -> hermetic immediate teardown!
            full_shutdown()
            return False
        return True

    GLib.timeout_add(150, watch_window_process)

    for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        GLib.unix_signal_add(GLib.PRIORITY_HIGH, sig, lambda _s=sig: (full_shutdown(), GLib.SOURCE_REMOVE)[1])

    try:
        main_loop.run()
    finally:
        full_shutdown()
        server_thread.join(timeout=2.0)
    return 0


def main() -> None:
    parser = argparse.ArgumentParser(description="XM2 Spatial Studio — PipeWire 7.1 Binaural & Mastering DSP")
    parser.add_argument("--headless", action="store_true", help="Run DSP engine + Web API without desktop window")
    parser.add_argument("--port", type=int, default=18420, help="Localhost API/UI port")
    args = parser.parse_args()
    sys.exit(run_studio(headless=args.headless, port=args.port))


if __name__ == "__main__":
    main()
