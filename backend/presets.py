from __future__ import annotations

import json
import re
from typing import Dict, List

from .config import USER_PRESETS_PATH, ensure_dirs


BUILTIN_PRESETS: List[Dict] = [
    {
        "id": "music_bs2b",
        "name": "Musique BS2B",
        "category": "Musique",
        "description": "Crossfeed Bauer naturel (700 Hz / 4.5 dB) + AutoEq WH-1000XM2 — zéro fatigue d'écoute",
        "builtin": True,
        "params": {
            "bypass_mode": "off",
            "spatial_engine": "bs2b",
            "bs2b_fcut_hz": 700.0,
            "bs2b_feed_db": 4.5,
            "stereo_width": 1.0,
            "room_enabled": False,
            "room_mix": 0.0,
            "upmix_mode": "off",
            "upmix_amount": 0.0,
            "autoeq_intensity_pct": 100.0,
            "loudness_enabled": False,
            "limiter_enabled": True,
            "limiter_ceiling_db": -0.3,
            "user_eq_bands": [
                {"id": "ueq_1", "enabled": True, "ftype": "LSC", "freq_hz": 85.0, "gain_db": 0.0, "q": 0.70},
                {"id": "ueq_2", "enabled": True, "ftype": "PK", "freq_hz": 250.0, "gain_db": 0.0, "q": 1.20},
                {"id": "ueq_3", "enabled": True, "ftype": "PK", "freq_hz": 1000.0, "gain_db": 0.0, "q": 1.20},
                {"id": "ueq_4", "enabled": True, "ftype": "PK", "freq_hz": 3800.0, "gain_db": 0.0, "q": 1.40},
                {"id": "ueq_5", "enabled": True, "ftype": "HSC", "freq_hz": 9500.0, "gain_db": 0.0, "q": 0.70},
            ],
            "channels": {ch: {"gain_db": 0.0, "mute": False, "solo": False} for ch in ("FL", "FR", "FC", "LFE", "RL", "RR", "SL", "SR")},
        },
    },
    {
        "id": "pure_direct",
        "name": "Pure Direct",
        "category": "Mastering",
        "description": "Correction AutoEq transparente + limiteur True-Peak -0.3 dBTP sans coloration spatiale",
        "builtin": True,
        "params": {
            "bypass_mode": "off",
            "spatial_engine": "direct",
            "stereo_width": 1.0,
            "room_enabled": False,
            "room_mix": 0.0,
            "upmix_mode": "off",
            "upmix_amount": 0.0,
            "autoeq_intensity_pct": 100.0,
            "loudness_enabled": False,
            "limiter_enabled": True,
            "limiter_ceiling_db": -0.3,
            "user_eq_bands": [
                {"id": "ueq_1", "enabled": True, "ftype": "LSC", "freq_hz": 85.0, "gain_db": 0.0, "q": 0.70},
                {"id": "ueq_2", "enabled": True, "ftype": "PK", "freq_hz": 250.0, "gain_db": 0.0, "q": 1.20},
                {"id": "ueq_3", "enabled": True, "ftype": "PK", "freq_hz": 1000.0, "gain_db": 0.0, "q": 1.20},
                {"id": "ueq_4", "enabled": True, "ftype": "PK", "freq_hz": 3800.0, "gain_db": 0.0, "q": 1.40},
                {"id": "ueq_5", "enabled": True, "ftype": "HSC", "freq_hz": 9500.0, "gain_db": 0.0, "q": 0.70},
            ],
            "channels": {ch: {"gain_db": 0.0, "mute": False, "solo": False} for ch in ("FL", "FR", "FC", "LFE", "RL", "RR", "SL", "SR")},
        },
    },
    {
        "id": "cinema_precise",
        "name": "Cinéma Précis",
        "category": "Cinéma",
        "description": "Convolution SOFA MIT KEMAR DF-Equalized + Upmix Smart 48% + voix centrales claires",
        "builtin": True,
        "params": {
            "bypass_mode": "off",
            "spatial_engine": "hrir",
            "hrir_profile_id": "sofa_mit_kemar",
            "stereo_width": 1.0,
            "distance_m": 1.5,
            "room_enabled": True,
            "room_mix": 0.12,
            "room_size_ms": 16.0,
            "room_damping": 0.50,
            "upmix_mode": "smart",
            "upmix_amount": 0.48,
            "upmix_center_gain": 0.80,
            "upmix_surround_gain": 0.72,
            "upmix_rear_delay_ms": 12.0,
            "upmix_lfe_cutoff_hz": 120.0,
            "upmix_lfe_gain": 0.80,
            "autoeq_intensity_pct": 100.0,
            "loudness_enabled": False,
            "limiter_enabled": True,
            "limiter_ceiling_db": -0.3,
            "channels": {
                "FL": {"gain_db": 0.0, "mute": False, "solo": False},
                "FR": {"gain_db": 0.0, "mute": False, "solo": False},
                "FC": {"gain_db": 1.5, "mute": False, "solo": False},
                "LFE": {"gain_db": 0.8, "mute": False, "solo": False},
                "RL": {"gain_db": 0.0, "mute": False, "solo": False},
                "RR": {"gain_db": 0.0, "mute": False, "solo": False},
                "SL": {"gain_db": 0.0, "mute": False, "solo": False},
                "SR": {"gain_db": 0.0, "mute": False, "solo": False},
            },
        },
    },
    {
        "id": "cinema_wide",
        "name": "Cinéma Large",
        "category": "Cinéma",
        "description": "Scène acoustique auditorium large (120%) + réflexions latérales + impact LFE",
        "builtin": True,
        "params": {
            "bypass_mode": "off",
            "spatial_engine": "hrir",
            "hrir_profile_id": "cinema_auditorium",
            "stereo_width": 1.20,
            "distance_m": 2.2,
            "room_enabled": True,
            "room_mix": 0.20,
            "room_size_ms": 24.0,
            "room_damping": 0.42,
            "upmix_mode": "smart",
            "upmix_amount": 0.62,
            "upmix_center_gain": 0.75,
            "upmix_surround_gain": 0.88,
            "upmix_rear_delay_ms": 15.0,
            "upmix_lfe_cutoff_hz": 130.0,
            "upmix_lfe_gain": 0.90,
            "autoeq_intensity_pct": 100.0,
            "loudness_enabled": False,
            "limiter_enabled": True,
            "limiter_ceiling_db": -0.3,
            "channels": {
                "FL": {"gain_db": 0.0, "mute": False, "solo": False},
                "FR": {"gain_db": 0.0, "mute": False, "solo": False},
                "FC": {"gain_db": 1.0, "mute": False, "solo": False},
                "LFE": {"gain_db": 2.0, "mute": False, "solo": False},
                "RL": {"gain_db": 0.5, "mute": False, "solo": False},
                "RR": {"gain_db": 0.5, "mute": False, "solo": False},
                "SL": {"gain_db": 0.5, "mute": False, "solo": False},
                "SR": {"gain_db": 0.5, "mute": False, "solo": False},
            },
        },
    },
    {
        "id": "gaming_competitive",
        "name": "Gaming",
        "category": "Gaming",
        "description": "Localisation 360° ultra-sèche sans réverb + clarté des pas (3.5 kHz) et graves maîtrisés",
        "builtin": True,
        "params": {
            "bypass_mode": "off",
            "spatial_engine": "hrir",
            "hrir_profile_id": "gaming_competitive",
            "stereo_width": 1.15,
            "distance_m": 1.2,
            "room_enabled": False,
            "room_mix": 0.0,
            "upmix_mode": "smart",
            "upmix_amount": 0.50,
            "upmix_center_gain": 0.70,
            "upmix_surround_gain": 0.85,
            "upmix_rear_delay_ms": 9.0,
            "upmix_lfe_cutoff_hz": 100.0,
            "upmix_lfe_gain": 0.55,
            "autoeq_intensity_pct": 100.0,
            "loudness_enabled": False,
            "limiter_enabled": True,
            "limiter_ceiling_db": -0.3,
            "user_eq_bands": [
                {"id": "ueq_1", "enabled": True, "ftype": "LSC", "freq_hz": 90.0, "gain_db": -2.0, "q": 0.70},
                {"id": "ueq_2", "enabled": True, "ftype": "PK", "freq_hz": 250.0, "gain_db": -1.5, "q": 1.10},
                {"id": "ueq_3", "enabled": True, "ftype": "PK", "freq_hz": 1000.0, "gain_db": 0.5, "q": 1.20},
                {"id": "ueq_4", "enabled": True, "ftype": "PK", "freq_hz": 3500.0, "gain_db": 2.8, "q": 1.50},
                {"id": "ueq_5", "enabled": True, "ftype": "HSC", "freq_hz": 9500.0, "gain_db": 1.5, "q": 0.70},
            ],
            "channels": {ch: {"gain_db": 0.0, "mute": False, "solo": False} for ch in ("FL", "FR", "FC", "LFE", "RL", "RR", "SL", "SR")},
        },
    },
    {
        "id": "night_dialogue",
        "name": "Nuit / Dialogues",
        "category": "Nuit",
        "description": "Voix +4.5 dB, LFE réduit (-6 dB) + Loudness isotonique Fletcher-Munson (62 Phon)",
        "builtin": True,
        "params": {
            "bypass_mode": "off",
            "spatial_engine": "parametric",
            "stereo_width": 0.90,
            "itd_scale": 0.95,
            "head_shadow_db": 5.5,
            "distance_m": 1.4,
            "room_enabled": True,
            "room_mix": 0.10,
            "room_size_ms": 14.0,
            "room_damping": 0.55,
            "upmix_mode": "smart",
            "upmix_amount": 0.60,
            "upmix_center_gain": 1.0,
            "upmix_surround_gain": 0.55,
            "upmix_rear_delay_ms": 11.0,
            "upmix_lfe_cutoff_hz": 95.0,
            "upmix_lfe_gain": 0.40,
            "autoeq_intensity_pct": 100.0,
            "loudness_enabled": True,
            "loudness_phon": 62.0,
            "limiter_enabled": True,
            "limiter_ceiling_db": -1.0,
            "user_eq_bands": [
                {"id": "ueq_1", "enabled": True, "ftype": "LSC", "freq_hz": 75.0, "gain_db": -2.5, "q": 0.70},
                {"id": "ueq_2", "enabled": True, "ftype": "PK", "freq_hz": 250.0, "gain_db": -1.0, "q": 1.20},
                {"id": "ueq_3", "enabled": True, "ftype": "PK", "freq_hz": 1800.0, "gain_db": 2.2, "q": 1.20},
                {"id": "ueq_4", "enabled": True, "ftype": "PK", "freq_hz": 3600.0, "gain_db": 2.0, "q": 1.40},
                {"id": "ueq_5", "enabled": True, "ftype": "HSC", "freq_hz": 9500.0, "gain_db": 0.0, "q": 0.70},
            ],
            "channels": {
                "FL": {"gain_db": 0.0, "mute": False, "solo": False},
                "FR": {"gain_db": 0.0, "mute": False, "solo": False},
                "FC": {"gain_db": 4.5, "mute": False, "solo": False},
                "LFE": {"gain_db": -6.0, "mute": False, "solo": False},
                "RL": {"gain_db": -2.0, "mute": False, "solo": False},
                "RR": {"gain_db": -2.0, "mute": False, "solo": False},
                "SL": {"gain_db": -1.5, "mute": False, "solo": False},
                "SR": {"gain_db": -1.5, "mute": False, "solo": False},
            },
        },
    },
    {
        "id": "bypass",
        "name": "Bypass",
        "category": "Référence",
        "description": "Audio brut d'origine (égalisé en volume pour comparaison A/B objective)",
        "builtin": True,
        "params": {
            "bypass_mode": "loudness_match",
        },
    },
]


def _slugify(name: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9_-]+", "_", name.strip()).strip("_").lower()
    return s or "user_preset"


class PresetManager:
    def __init__(self) -> None:
        ensure_dirs()
        self.user_presets: Dict[str, Dict] = {}
        self._load_user_presets()

    def _load_user_presets(self) -> None:
        self.user_presets.clear()
        if not USER_PRESETS_PATH.is_file():
            return
        try:
            raw = json.loads(USER_PRESETS_PATH.read_text(encoding="utf-8"))
            if isinstance(raw, list):
                for item in raw:
                    if isinstance(item, dict) and item.get("id"):
                        item["builtin"] = False
                        self.user_presets[str(item["id"])] = item
        except Exception:
            pass

    def _save_user_presets(self) -> None:
        ensure_dirs()
        USER_PRESETS_PATH.write_text(
            json.dumps(list(self.user_presets.values()), indent=2, ensure_ascii=False),
            encoding="utf-8",
        )

    def list_all(self) -> List[Dict]:
        return BUILTIN_PRESETS + list(self.user_presets.values())

    def get(self, preset_id: str) -> Dict | None:
        for p in BUILTIN_PRESETS:
            if p["id"] == preset_id:
                return p
        return self.user_presets.get(preset_id)

    def save_user_preset(self, name: str, params: Dict, description: str = "") -> Dict:
        slug = _slugify(name)
        pid = f"usr_{slug}"
        preset = {
            "id": pid,
            "name": name.strip() or "Preset Perso",
            "category": "Personnel",
            "description": description or "Preset utilisateur XM2 Spatial Studio",
            "builtin": False,
            "params": params,
        }
        self.user_presets[pid] = preset
        self._save_user_presets()
        return preset

    def delete_user_preset(self, preset_id: str) -> bool:
        if preset_id in self.user_presets:
            self.user_presets.pop(preset_id)
            self._save_user_presets()
            return True
        return False

    def export_json(self, preset_id: str) -> str:
        p = self.get(preset_id)
        if not p:
            raise KeyError(f"Preset introuvable: {preset_id}")
        return json.dumps(p, indent=2, ensure_ascii=False)

    def import_json(self, raw_json: str) -> Dict:
        data = json.loads(raw_json)
        if not isinstance(data, dict) or "params" not in data:
            raise ValueError("JSON invalide : champ 'params' manquant.")
        name = str(data.get("name") or "Import Studio")
        desc = str(data.get("description") or "Importé depuis JSON")
        return self.save_user_preset(name=name, params=data["params"], description=desc)
