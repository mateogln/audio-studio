from __future__ import annotations

import math
import re
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Optional

from .biquad_math import FilterBand, normalize_filter_type
from .config import AUTOEQ_USER_DIR, LEGACY_CACHE_PEQ_PATH


AUTOEQ_RTINGS_URL = (
    "https://raw.githubusercontent.com/jaakkopasanen/AutoEq/master/results/"
    "Rtings/HMS%20II.3%20over-ear/Sony%20WH-1000XM2/Sony%20WH-1000XM2%20ParametricEQ.txt"
)


@dataclass
class AutoEqProfile:
    id: str
    name: str
    target: str
    connection_hint: str  # "bluetooth" | "wired_anc" | "wired_passive" | "any"
    preamp_db: float
    bands: List[FilterBand] = field(default_factory=list)
    builtin: bool = True
    source_path: Optional[str] = None

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "target": self.target,
            "connection_hint": self.connection_hint,
            "preamp_db": float(self.preamp_db),
            "bands": [b.to_dict() for b in self.bands],
            "builtin": self.builtin,
            "source_path": self.source_path,
        }


# Built-in fallback & calibrated acoustic profiles (100% offline reliable)
BUILTIN_PROFILES_TEXT: Dict[str, dict] = {
    "xm2_bt_harman": {
        "name": "Sony WH-1000XM2 — BT / ANC ON (Harman 2018)",
        "target": "Harman Over-Ear 2018 (Sous-graves préservés)",
        "connection_hint": "bluetooth",
        "text": """Preamp: -4.8 dB
Filter 1: ON LSC Fc 65 Hz Gain 1.6 dB Q 0.70
Filter 2: ON PK Fc 175 Hz Gain -4.2 dB Q 0.95
Filter 3: ON PK Fc 510 Hz Gain 1.4 dB Q 1.25
Filter 4: ON PK Fc 1550 Hz Gain 2.4 dB Q 1.45
Filter 5: ON PK Fc 3150 Hz Gain 4.5 dB Q 1.85
Filter 6: ON PK Fc 4850 Hz Gain -2.4 dB Q 3.30
Filter 7: ON PK Fc 6500 Hz Gain 2.6 dB Q 2.40
Filter 8: ON HSC Fc 10000 Hz Gain 2.2 dB Q 0.70
""",
    },
    "xm2_bt_rtings": {
        "name": "Sony WH-1000XM2 — Studio Monitor Neutral (Rtings)",
        "target": "Rtings Neutral (AutoEq)",
        "connection_hint": "bluetooth",
        "text": """Preamp: -6.2 dB
Filter 1: ON LSC Fc 105 Hz Gain -2.8 dB Q 0.70
Filter 2: ON PK Fc 165 Hz Gain -5.2 dB Q 0.68
Filter 3: ON PK Fc 510 Hz Gain 1.8 dB Q 1.35
Filter 4: ON PK Fc 1550 Hz Gain 2.9 dB Q 1.50
Filter 5: ON PK Fc 3200 Hz Gain 5.4 dB Q 1.90
Filter 6: ON PK Fc 4850 Hz Gain -2.4 dB Q 3.20
Filter 7: ON PK Fc 6400 Hz Gain 3.1 dB Q 2.60
Filter 8: ON HSC Fc 10000 Hz Gain 2.0 dB Q 0.70
""",
    },
    "xm2_wired_anc_on": {
        "name": "Sony WH-1000XM2 — Filaire Jack Allumé (ANC ON, 46 Ω)",
        "target": "Harman Over-Ear (Analog Active Stage)",
        "connection_hint": "wired_anc",
        "text": """Preamp: -4.7 dB
Filter 1: ON LSC Fc 65 Hz Gain 1.5 dB Q 0.70
Filter 2: ON PK Fc 175 Hz Gain -4.0 dB Q 0.95
Filter 3: ON PK Fc 520 Hz Gain 1.3 dB Q 1.25
Filter 4: ON PK Fc 1580 Hz Gain 2.4 dB Q 1.45
Filter 5: ON PK Fc 3200 Hz Gain 4.4 dB Q 1.85
Filter 6: ON PK Fc 4850 Hz Gain -2.4 dB Q 3.20
Filter 7: ON PK Fc 6600 Hz Gain 2.5 dB Q 2.40
Filter 8: ON HSC Fc 10500 Hz Gain 2.3 dB Q 0.70
""",
    },
    "xm2_wired_passive": {
        "name": "Sony WH-1000XM2 — Filaire Jack Éteint (Passif, 16 Ω)",
        "target": "Correction Acoustique Passive (Zéro DSP interne Sony)",
        "connection_hint": "wired_passive",
        "text": """Preamp: -6.0 dB
Filter 1: ON LSC Fc 55 Hz Gain 4.2 dB Q 0.70
Filter 2: ON PK Fc 230 Hz Gain -6.5 dB Q 0.88
Filter 3: ON PK Fc 620 Hz Gain 1.4 dB Q 1.20
Filter 4: ON PK Fc 1500 Hz Gain 3.4 dB Q 1.35
Filter 5: ON PK Fc 2850 Hz Gain 5.6 dB Q 1.45
Filter 6: ON PK Fc 4700 Hz Gain -2.8 dB Q 3.50
Filter 7: ON PK Fc 6800 Hz Gain 2.6 dB Q 2.20
Filter 8: ON HSC Fc 8800 Hz Gain 3.5 dB Q 0.70
""",
    },
    "jabra_elite_5": {
        "name": "Jabra Elite 5 — Harman In-Ear",
        "target": "Harman In-Ear 2019",
        "connection_hint": "bluetooth",
        "text": """Preamp: -5.2 dB
Filter 1: ON LSC Fc 105 Hz Gain -2.5 dB Q 0.70
Filter 2: ON PK Fc 220 Hz Gain -3.2 dB Q 0.90
Filter 3: ON PK Fc 1100 Hz Gain 1.6 dB Q 1.40
Filter 4: ON PK Fc 2900 Hz Gain 4.5 dB Q 1.80
Filter 5: ON PK Fc 5500 Hz Gain -2.2 dB Q 3.00
Filter 6: ON HSC Fc 9500 Hz Gain 2.0 dB Q 0.70
""",
    },
    "flat_reference": {
        "name": "Flat Reference (Sans correction casque)",
        "target": "0.0 dB Linear",
        "connection_hint": "any",
        "text": "Preamp: 0.0 dB\n",
    },
}


_RE_PREAMP = re.compile(r"^Preamp:\s*([+-]?\d+(?:\.\d+)?)\s*dB", re.IGNORECASE)
_RE_FILTER = re.compile(
    r"^Filter\s+(\d+)\s*:\s*(ON|OFF)\s+(\w+)\s+Fc\s+(\d+(?:\.\d+)?)\s*Hz"
    r"(?:\s+Gain\s+([+-]?\d+(?:\.\d+)?)\s*dB)?"
    r"(?:\s+(?:Q\s+(\d+(?:\.\d+)?)|BW\s+Oct\s+(\d+(?:\.\d+)?)))?",
    re.IGNORECASE,
)


def parse_parametric_eq_txt(text: str, id_prefix: str = "aeq") -> tuple[float, List[FilterBand]]:
    """Parse AutoEq / EqualizerAPO ParametricEQ.txt into (preamp_db, List[FilterBand])."""
    preamp_db = 0.0
    bands: List[FilterBand] = []

    for idx, raw_line in enumerate(text.splitlines()):
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        m_pre = _RE_PREAMP.match(line)
        if m_pre:
            preamp_db = float(m_pre.group(1))
            continue

        m_flt = _RE_FILTER.match(line)
        if m_flt:
            flt_num = m_flt.group(1)
            enabled = m_flt.group(2).upper() == "ON"
            ftype = normalize_filter_type(m_flt.group(3))
            freq_hz = float(m_flt.group(4))
            gain_db = float(m_flt.group(5)) if m_flt.group(5) is not None else 0.0

            if m_flt.group(6) is not None:
                q = float(m_flt.group(6))
            elif m_flt.group(7) is not None:
                bw = max(float(m_flt.group(7)), 0.02)
                two_bw = 2.0 ** bw
                q = math.sqrt(two_bw) / (two_bw - 1.0)
            else:
                q = 0.7071

            bands.append(
                FilterBand(
                    id=f"{id_prefix}_{flt_num}_{idx}",
                    enabled=enabled,
                    ftype=ftype,
                    freq_hz=freq_hz,
                    gain_db=gain_db,
                    q=round(q, 4),
                )
            )
    return preamp_db, bands


def export_parametric_eq_txt(preamp_db: float, bands: List[FilterBand]) -> str:
    lines = [f"Preamp: {preamp_db:.1f} dB"]
    for idx, b in enumerate(bands, start=1):
        status = "ON" if b.enabled else "OFF"
        lines.append(
            f"Filter {idx}: {status} {b.ftype} Fc {b.freq_hz:.1f} Hz Gain {b.gain_db:.2f} dB Q {b.q:.3f}"
        )
    return "\n".join(lines) + "\n"


def _slugify(name: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", name.strip()).strip("_").lower()
    return slug or "custom_autoeq"


class AutoEqLibrary:
    def __init__(self) -> None:
        self.profiles: Dict[str, AutoEqProfile] = {}
        self.reload()

    def reload(self) -> None:
        self.profiles.clear()
        for pid, meta in BUILTIN_PROFILES_TEXT.items():
            text = meta["text"]
            source_path = None
            if pid == "xm2_bt_rtings":
                cached = AUTOEQ_USER_DIR / "WH1000XM2_Rtings_ParametricEQ.txt"
                for candidate in (cached, LEGACY_CACHE_PEQ_PATH):
                    if candidate.is_file():
                        raw = candidate.read_text(encoding="utf-8", errors="ignore")
                        _, test_bands = parse_parametric_eq_txt(raw)
                        if test_bands:
                            text = raw
                            source_path = str(candidate)
                            break
            preamp, bands = parse_parametric_eq_txt(text, id_prefix=pid)
            self.profiles[pid] = AutoEqProfile(
                id=pid,
                name=meta["name"],
                target=meta["target"],
                connection_hint=meta["connection_hint"],
                preamp_db=preamp,
                bands=bands,
                builtin=True,
                source_path=source_path,
            )

        if AUTOEQ_USER_DIR.is_dir():
            for path in sorted(AUTOEQ_USER_DIR.glob("*.txt")):
                if path.name == "WH1000XM2_Rtings_ParametricEQ.txt":
                    continue
                raw = path.read_text(encoding="utf-8", errors="ignore")
                preamp, bands = parse_parametric_eq_txt(raw, id_prefix=f"usr_{path.stem}")
                if not bands:
                    continue
                pid = f"user_{_slugify(path.stem)}"
                self.profiles[pid] = AutoEqProfile(
                    id=pid,
                    name=path.stem.replace("_", " "),
                    target="Custom ParametricEQ.txt",
                    connection_hint="any",
                    preamp_db=preamp,
                    bands=bands,
                    builtin=False,
                    source_path=str(path),
                )

    def get(self, profile_id: str) -> AutoEqProfile:
        return self.profiles.get(profile_id) or self.profiles["xm2_bt_harman"]

    def list_all(self) -> List[dict]:
        return [p.to_dict() for p in self.profiles.values()]

    def import_custom(self, name: str, raw_text: str) -> AutoEqProfile:
        preamp, bands = parse_parametric_eq_txt(raw_text, id_prefix="custom")
        if not bands:
            raise ValueError("Aucun filtre ParametricEQ valide détecté (ex: Filter 1: ON PK Fc 100 Hz Gain -2.0 dB Q 1.4)")
        AUTOEQ_USER_DIR.mkdir(parents=True, exist_ok=True)
        slug = _slugify(name)
        target_path = AUTOEQ_USER_DIR / f"{slug}.txt"
        target_path.write_text(raw_text, encoding="utf-8")
        pid = f"user_{slug}"
        prof = AutoEqProfile(
            id=pid,
            name=name.strip() or slug,
            target="Custom ParametricEQ.txt",
            connection_hint="any",
            preamp_db=preamp,
            bands=bands,
            builtin=False,
            source_path=str(target_path),
        )
        self.profiles[pid] = prof
        return prof

    def delete_custom(self, profile_id: str) -> bool:
        prof = self.profiles.get(profile_id)
        if not prof or prof.builtin:
            return False
        if prof.source_path:
            Path(prof.source_path).unlink(missing_ok=True)
        self.profiles.pop(profile_id, None)
        return True

    def refresh_xm2_from_autoeq(self, timeout: float = 4.0) -> Optional[AutoEqProfile]:
        try:
            with urllib.request.urlopen(AUTOEQ_RTINGS_URL, timeout=timeout) as resp:
                raw = resp.read().decode("utf-8", errors="ignore")
            preamp, bands = parse_parametric_eq_txt(raw, id_prefix="xm2_bt_rtings")
            if not bands:
                return None
            AUTOEQ_USER_DIR.mkdir(parents=True, exist_ok=True)
            cache_file = AUTOEQ_USER_DIR / "WH1000XM2_Rtings_ParametricEQ.txt"
            cache_file.write_text(raw, encoding="utf-8")
            self.reload()
            return self.get("xm2_bt_rtings")
        except Exception:
            return None
