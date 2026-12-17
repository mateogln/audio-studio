from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from backend.autoeq import AutoEqLibrary
from backend.hrir_loader import HrirLibrary
from backend.pipewire_manager import (
    PipeWireManager,
    is_virtual_sink_props,
    parse_bluetooth_cards,
    resolve_physical_sinks,
)
from backend.presets import PresetManager
from backend.server import StudioController, create_app
from backend.shm_bridge import DspBridge


def test_virtual_sink_exclusion_and_physical_resolver():
    mock_pw_dump = [
        {
            "id": 48,
            "type": "PipeWire:Interface:Device",
            "info": {
                "props": {"device.name": "alsa_card.pci-0000_00_1f.3"},
                "params": {
                    "Route": [{"direction": "Output", "name": "analog-output-headphones", "description": "Headphones"}],
                    "EnumRoute": [{"direction": "Output", "name": "analog-output-headphones", "description": "Headphones", "available": "yes"}],
                    "Profile": [{"name": "output:analog-stereo+input:analog-stereo"}],
                },
            },
        },
        {
            "id": 35,
            "type": "PipeWire:Interface:Node",
            "info": {
                "state": "idle",
                "props": {
                    "media.class": "Audio/Sink",
                    "node.name": "effect_input.virtual-surround-7.1-hesuvi",
                    "node.virtual": "true",
                },
            },
        },
        {
            "id": 87,
            "type": "PipeWire:Interface:Node",
            "info": {
                "state": "running",
                "props": {
                    "media.class": "Audio/Sink",
                    "node.name": "easyeffects_sink",
                    "factory.name": "support.null-audio-sink",
                    "node.virtual": "true",
                },
            },
        },
        {
            "id": 120,
            "type": "PipeWire:Interface:Node",
            "info": {
                "state": "running",
                "props": {
                    "media.class": "Audio/Sink",
                    "node.name": "xm2_spatial_sink",
                    "node.virtual": "true",
                },
            },
        },
        {
            "id": 46,
            "type": "PipeWire:Interface:Node",
            "info": {
                "state": "running",
                "props": {
                    "media.class": "Audio/Sink",
                    "node.name": "alsa_output.pci-0000_00_1f.3.analog-stereo",
                    "device.description": "Built-in Audio",
                    "device.id": "48",
                    "object.serial": "77",
                },
                "params": {"Format": [{"rate": 48000, "channels": 2}]},
            },
        },
        {
            "id": 200,
            "type": "PipeWire:Interface:Node",
            "info": {
                "state": "running",
                "props": {
                    "media.class": "Audio/Sink",
                    "node.name": "bluez_output.70_26_05_9C_EA_51.1",
                    "device.description": "WH-1000XM2",
                    "device.api": "bluez5",
                    "api.bluez5.codec": "ldac",
                    "object.serial": "205",
                },
                "params": {"Format": [{"rate": 48000, "channels": 2}]},
            },
        },
    ]

    assert is_virtual_sink_props("easyeffects_sink", {"media.class": "Audio/Sink"}) is True
    assert is_virtual_sink_props("xm2_spatial_sink", {"media.class": "Audio/Sink"}) is True
    assert is_virtual_sink_props("effect_input.virtual-surround-7.1-hesuvi", {"media.class": "Audio/Sink"}) is True

    sinks = resolve_physical_sinks(mock_pw_dump)
    names = [s["node_name"] for s in sinks]
    assert "easyeffects_sink" not in names
    assert "xm2_spatial_sink" not in names
    assert "effect_input.virtual-surround-7.1-hesuvi" not in names
    # WH-1000XM2 Bluetooth must take highest priority over wired jack
    assert names == [
        "bluez_output.70_26_05_9C_EA_51.1",
        "alsa_output.pci-0000_00_1f.3.analog-stereo",
    ]
    assert sinks[0]["is_xm2"] is True
    assert sinks[1]["active_port"] == "analog-output-headphones"


def test_bluetooth_hfp_trap_detection():
    mock_bt_dump = [
        {
            "id": 90,
            "type": "PipeWire:Interface:Device",
            "info": {
                "props": {
                    "device.name": "bluez_card.70_26_05_9C_EA_51",
                    "device.description": "WH-1000XM2",
                    "api.bluez5.address": "70:26:05:9C:EA:51",
                },
                "params": {
                    "Profile": [{"name": "headset-head-unit-msbc"}],
                    "EnumProfile": [
                        {"name": "a2dp-sink-ldac", "description": "High Fidelity Playback (LDAC)", "available": "yes", "priority": 200},
                        {"name": "headset-head-unit-msbc", "description": "Handsfree Head Unit (mSBC)", "available": "yes", "priority": 50},
                    ],
                },
            },
        }
    ]
    bt = parse_bluetooth_cards(mock_bt_dump)
    assert len(bt["connected_cards"]) == 1
    card = bt["connected_cards"][0]
    assert card["is_xm2"] is True
    assert card["is_hfp_warning"] is True
    assert card["profiles"][0]["name"] == "a2dp-sink-ldac"


def test_presets_crud_and_api_smoke(tmp_path: Path):
    mgr = PresetManager()
    assert len(mgr.list_all()) >= 7
    custom = mgr.save_user_preset("Test Unit Preset", {"spatial_engine": "bs2b"}, "Unit test")
    assert mgr.get(custom["id"]) is not None
    exported = mgr.export_json(custom["id"])
    assert "Test Unit Preset" in exported
    assert mgr.delete_user_preset(custom["id"]) is True

    bridge = DspBridge(shm_path=tmp_path / "api_smoke.shm", autoeq_lib=AutoEqLibrary(), hrir_lib=HrirLibrary())
    pw = PipeWireManager()
    ctrl = StudioController(bridge=bridge, pw=pw, preset_mgr=mgr)
    app = create_app(ctrl)

    client = TestClient(app)
    r = client.get("/api/state")
    assert r.status_code == 200
    body = r.json()
    assert "dsp" in body and "presets" in body and "autoeq_profiles" in body

    r2 = client.post("/api/params", json={"patch": {"autoeq_intensity_pct": 75.0, "spatial_engine": "parametric"}})
    assert r2.status_code == 200
    assert r2.json()["dsp"]["autoeq_intensity_pct"] == 75.0
    assert r2.json()["dsp"]["spatial_engine"] == "parametric"
    bridge.close()


def test_list_active_streams_never_flickers_to_direct(monkeypatch):
    """Regression test: transient sink lookup misses or mid-move streams must not bounce DSP -> Direct -> DSP."""
    pw = PipeWireManager()
    pw.xm2_sink_id = 120
    pw.xm2_sink_serial = 999
    pw.target_hw_sink = "alsa_output.pci-0000_00_1f.3.analog-stereo"

    mock_objs = [
        {
            "id": 120,
            "type": "PipeWire:Interface:Node",
            "info": {
                "props": {
                    "media.class": "Audio/Sink",
                    "node.name": "xm2_spatial_sink",
                    "object.serial": "999",
                }
            },
        },
        {
            "id": 46,
            "type": "PipeWire:Interface:Node",
            "info": {
                "props": {
                    "media.class": "Audio/Sink",
                    "node.name": "alsa_output.pci-0000_00_1f.3.analog-stereo",
                    "object.serial": "77",
                }
            },
        },
    ]

    # Case 1: stream matched by node.id (120) instead of serial (999) -> must be "dsp"
    monkeypatch.setattr("backend.pipewire_manager._run_cmd", lambda *a, **k: (0, ""))
    monkeypatch.setattr(
        pw,
        "_list_raw_sink_inputs",
        lambda: [
            {
                "index": 1,
                "sink_id": 120,
                "node_name": "chrome",
                "app_name": "Google Chrome",
                "media_name": "YouTube",
                "channels": 2,
                "rate": "48000Hz",
                "corked": False,
                "is_internal": False,
            }
        ],
    )
    st = pw.list_active_streams(objs=mock_objs)
    assert len(st) == 1 and st[0]["routed_to"] == "dsp"

    # Case 2: transient unmapped sink_id (e.g. pw-dump race) -> must stay "dsp", NOT flicker "direct"
    monkeypatch.setattr(
        pw,
        "_list_raw_sink_inputs",
        lambda: [
            {
                "index": 1,
                "sink_id": 55555,
                "node_name": "chrome",
                "app_name": "Google Chrome",
                "media_name": "YouTube",
                "channels": 2,
                "rate": "48000Hz",
                "corked": False,
                "is_internal": False,
            }
        ],
    )
    st_unmapped = pw.list_active_streams(objs=[])
    assert st_unmapped[0]["routed_to"] == "dsp"

    # Case 3: transient newly-spawned stream on hw sink before route_all_app_streams finishes -> stays "dsp"
    monkeypatch.setattr(
        pw,
        "_list_raw_sink_inputs",
        lambda: [
            {
                "index": 1,
                "sink_id": 77,
                "node_name": "chrome",
                "app_name": "Google Chrome",
                "media_name": "YouTube",
                "channels": 2,
                "rate": "48000Hz",
                "corked": False,
                "is_internal": False,
            }
        ],
    )
    st_mid_move = pw.list_active_streams(objs=mock_objs)
    assert st_mid_move[0]["routed_to"] == "dsp"

    # Case 4: explicit user "direct" override on hw sink -> cleanly reports "direct"
    pw._app_stream_overrides["Google Chrome::chrome"] = "direct"
    st_direct = pw.list_active_streams(objs=mock_objs)
    assert st_direct[0]["routed_to"] == "direct"
