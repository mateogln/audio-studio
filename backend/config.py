from __future__ import annotations

import os
from pathlib import Path

PROJECT_DIR = Path(__file__).resolve().parent.parent
DSP_DIR = PROJECT_DIR / "dsp"
BUILD_DIR = PROJECT_DIR / "build"
DSP_SO_PATH = BUILD_DIR / "libxm2_spatial_dsp.so"
FRONTEND_DIST_DIR = PROJECT_DIR / "frontend" / "dist"
ASSETS_DIR = PROJECT_DIR / "assets"

_runtime_base = Path(os.environ.get("XDG_RUNTIME_DIR") or f"/tmp/xm2_studio_{os.getuid()}")
RUNTIME_DIR = _runtime_base / "xm2_studio"
SHM_PATH = RUNTIME_DIR / "dsp_state.shm"
PW_CONF_PATH = RUNTIME_DIR / "filter-chain.conf"
ENGINE_PID_PATH = RUNTIME_DIR / "engine.pid"
APP_PID_PATH = RUNTIME_DIR / "app.pid"
SAVED_STATE_PATH = RUNTIME_DIR / "saved_state.json"

CONFIG_DIR = Path.home() / ".config" / "xm2-spatial-studio"
AUTOEQ_USER_DIR = CONFIG_DIR / "autoeq"
HRIR_USER_DIR = CONFIG_DIR / "hrir"
USER_PRESETS_PATH = CONFIG_DIR / "presets.json"
DEVICE_MEMORY_PATH = CONFIG_DIR / "device_memory.json"
APP_SETTINGS_PATH = CONFIG_DIR / "settings.json"

LEGACY_CACHE_PEQ_PATH = Path.home() / ".cache" / "xm2_spatial" / "WH1000XM2_Rtings_ParametricEQ.txt"

WH1000XM2_MAC = "70:26:05:9C:EA:51"
WH1000XM2_BLUEZ_SUBSTR = "70_26_05_9C_EA_51"

SYSTEM_SOFA_MIT_KEMAR = Path("/usr/share/libmysofa/MIT_KEMAR_normal_pinna.sofa")
SYSTEM_SOFA_DEFAULT = Path("/usr/share/libmysofa/default.sofa")

MAX_BIQUADS = 28
MAX_AUTOEQ_BANDS = 12
MAX_USER_EQ_BANDS = 12
MAX_HRIR_TAPS = 2048
RING_SIZE = 4096

CHANNEL_NAMES = ["FL", "FR", "FC", "LFE", "RL", "RR", "SL", "SR"]
CHANNEL_LABELS = {
    "FL": "Front Left",
    "FR": "Front Right",
    "FC": "Center",
    "LFE": "Subwoofer (LFE)",
    "RL": "Rear Left",
    "RR": "Rear Right",
    "SL": "Side Left",
    "SR": "Side Right",
}


def ensure_dirs() -> None:
    RUNTIME_DIR.mkdir(parents=True, exist_ok=True)
    CONFIG_DIR.mkdir(parents=True, exist_ok=True)
    AUTOEQ_USER_DIR.mkdir(parents=True, exist_ok=True)
    HRIR_USER_DIR.mkdir(parents=True, exist_ok=True)
