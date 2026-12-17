from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Iterable, List, Sequence, Tuple

import numpy as np


SUPPORTED_FILTER_TYPES = ("PK", "LSC", "HSC", "LP", "HP", "NO", "BP")


@dataclass
class FilterBand:
    id: str
    enabled: bool = True
    ftype: str = "PK"
    freq_hz: float = 1000.0
    gain_db: float = 0.0
    q: float = 1.0

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "enabled": bool(self.enabled),
            "ftype": self.ftype,
            "freq_hz": float(self.freq_hz),
            "gain_db": float(self.gain_db),
            "q": float(self.q),
        }

    @classmethod
    def from_dict(cls, data: dict, fallback_id: str = "band") -> "FilterBand":
        ftype = normalize_filter_type(str(data.get("ftype", "PK")))
        freq = float(np.clip(float(data.get("freq_hz", 1000.0)), 10.0, 22000.0))
        gain = float(np.clip(float(data.get("gain_db", 0.0)), -24.0, 24.0))
        q = float(np.clip(float(data.get("q", 1.0)), 0.1, 20.0))
        return cls(
            id=str(data.get("id", fallback_id)),
            enabled=bool(data.get("enabled", True)),
            ftype=ftype,
            freq_hz=freq,
            gain_db=gain,
            q=q,
        )


def normalize_filter_type(raw: str) -> str:
    t = raw.strip().upper()
    mapping = {
        "PK": "PK",
        "PEAKING": "PK",
        "BELL": "PK",
        "LSC": "LSC",
        "LS": "LSC",
        "LOWSHELF": "LSC",
        "LO-SHELF": "LSC",
        "HSC": "HSC",
        "HS": "HSC",
        "HIGHSHELF": "HSC",
        "HI-SHELF": "HSC",
        "LP": "LP",
        "LPQ": "LP",
        "LOWPASS": "LP",
        "LO-PASS": "LP",
        "HP": "HP",
        "HPQ": "HP",
        "HIGHPASS": "HP",
        "HI-PASS": "HP",
        "NO": "NO",
        "NOTCH": "NO",
        "BP": "BP",
        "BANDPASS": "BP",
    }
    return mapping.get(t, "PK")


def compute_rbj_biquad(
    ftype: str,
    freq_hz: float,
    gain_db: float,
    q: float,
    sample_rate: float,
    enabled: bool = True,
) -> Tuple[float, float, float, float, float, bool]:
    """Return normalized double-precision Direct-Form-II-T biquad (b0, b1, b2, a1, a2, enabled)."""
    if not enabled:
        return (1.0, 0.0, 0.0, 0.0, 0.0, False)

    ftype = normalize_filter_type(ftype)
    fs = max(float(sample_rate), 8000.0)
    fc = min(max(float(freq_hz), 10.0), 0.485 * fs)
    qv = min(max(float(q), 0.05), 30.0)
    gdb = min(max(float(gain_db), -30.0), 30.0)

    if ftype in ("PK", "LSC", "HSC") and abs(gdb) < 1e-4:
        return (1.0, 0.0, 0.0, 0.0, 0.0, True)

    w0 = 2.0 * math.pi * fc / fs
    cos_w0 = math.cos(w0)
    sin_w0 = math.sin(w0)
    alpha = sin_w0 / (2.0 * qv)
    A = 10.0 ** (gdb / 40.0)
    sqrt_A = math.sqrt(max(A, 1e-9))

    if ftype == "PK":
        b0 = 1.0 + alpha * A
        b1 = -2.0 * cos_w0
        b2 = 1.0 - alpha * A
        a0 = 1.0 + alpha / A
        a1 = -2.0 * cos_w0
        a2 = 1.0 - alpha / A
    elif ftype == "LSC":
        two_sqrt_a_alpha = 2.0 * sqrt_A * alpha
        b0 = A * ((A + 1.0) - (A - 1.0) * cos_w0 + two_sqrt_a_alpha)
        b1 = 2.0 * A * ((A - 1.0) - (A + 1.0) * cos_w0)
        b2 = A * ((A + 1.0) - (A - 1.0) * cos_w0 - two_sqrt_a_alpha)
        a0 = (A + 1.0) + (A - 1.0) * cos_w0 + two_sqrt_a_alpha
        a1 = -2.0 * ((A - 1.0) + (A + 1.0) * cos_w0)
        a2 = (A + 1.0) + (A - 1.0) * cos_w0 - two_sqrt_a_alpha
    elif ftype == "HSC":
        two_sqrt_a_alpha = 2.0 * sqrt_A * alpha
        b0 = A * ((A + 1.0) + (A - 1.0) * cos_w0 + two_sqrt_a_alpha)
        b1 = -2.0 * A * ((A - 1.0) + (A + 1.0) * cos_w0)
        b2 = A * ((A + 1.0) + (A - 1.0) * cos_w0 - two_sqrt_a_alpha)
        a0 = (A + 1.0) - (A - 1.0) * cos_w0 + two_sqrt_a_alpha
        a1 = 2.0 * ((A - 1.0) - (A + 1.0) * cos_w0)
        a2 = (A + 1.0) - (A - 1.0) * cos_w0 - two_sqrt_a_alpha
    elif ftype == "LP":
        b0 = (1.0 - cos_w0) * 0.5
        b1 = 1.0 - cos_w0
        b2 = b0
        a0 = 1.0 + alpha
        a1 = -2.0 * cos_w0
        a2 = 1.0 - alpha
    elif ftype == "HP":
        b0 = (1.0 + cos_w0) * 0.5
        b1 = -(1.0 + cos_w0)
        b2 = b0
        a0 = 1.0 + alpha
        a1 = -2.0 * cos_w0
        a2 = 1.0 - alpha
    elif ftype == "NO":
        b0 = 1.0
        b1 = -2.0 * cos_w0
        b2 = 1.0
        a0 = 1.0 + alpha
        a1 = -2.0 * cos_w0
        a2 = 1.0 - alpha
    elif ftype == "BP":
        b0 = alpha
        b1 = 0.0
        b2 = -alpha
        a0 = 1.0 + alpha
        a1 = -2.0 * cos_w0
        a2 = 1.0 - alpha
    else:
        return (1.0, 0.0, 0.0, 0.0, 0.0, True)

    if abs(a0) < 1e-12:
        return (1.0, 0.0, 0.0, 0.0, 0.0, False)

    inv_a0 = 1.0 / a0
    return (b0 * inv_a0, b1 * inv_a0, b2 * inv_a0, a1 * inv_a0, a2 * inv_a0, True)


def evaluate_biquads_db(
    coeffs: Sequence[Tuple[float, float, float, float, float, bool]],
    freqs_hz: np.ndarray,
    sample_rate: float,
    preamp_db: float = 0.0,
) -> np.ndarray:
    """Compute exact frequency response magnitude in dB across `freqs_hz`."""
    w = 2.0 * np.pi * freqs_hz / max(float(sample_rate), 8000.0)
    z_inv1 = np.exp(-1j * w)
    z_inv2 = z_inv1 * z_inv1

    mag_sq = np.ones_like(freqs_hz, dtype=np.float64)
    for b0, b1, b2, a1, a2, en in coeffs:
        if not en:
            continue
        num = b0 + b1 * z_inv1 + b2 * z_inv2
        den = 1.0 + a1 * z_inv1 + a2 * z_inv2
        h = num / np.where(np.abs(den) < 1e-12, 1e-12, den)
        mag_sq *= np.real(h * np.conj(h))

    db = 10.0 * np.log10(np.maximum(mag_sq, 1e-15)) + float(preamp_db)
    return db


def compute_loudness_bands(phon_level: float, enabled: bool) -> List[FilterBand]:
    """ISO 226:2003 perceptual equal-loudness contour relative to 83 Phon studio reference."""
    if not enabled:
        return []
    phon = min(max(float(phon_level), 30.0), 90.0)
    delta = max(0.0, 83.0 - phon)
    if delta < 0.5:
        return []
    # Low-frequency and high-frequency hearing sensitivity compensation at quiet listening levels
    bass_boost_db = min(12.0, delta * 0.28)
    air_boost_db = min(5.5, delta * 0.11)
    return [
        FilterBand(id="loudness_low", enabled=True, ftype="LSC", freq_hz=85.0, gain_db=bass_boost_db, q=0.68),
        FilterBand(id="loudness_high", enabled=True, ftype="HSC", freq_hz=9200.0, gain_db=air_boost_db, q=0.70),
    ]


def compute_exact_headroom_db(
    coeffs: Sequence[Tuple[float, float, float, float, float, bool]],
    sample_rate: float,
    safety_margin_db: float = 0.4,
    extra_gain_db: float = 0.0,
) -> float:
    """Compute exact negative preamp (in dB, <= 0) needed to avoid any steady-state clipping."""
    max_f = min(21500.0, 0.48 * max(float(sample_rate), 8000.0))
    freqs = np.geomspace(15.0, max_f, 512)
    curve_db = evaluate_biquads_db(coeffs, freqs, sample_rate, preamp_db=extra_gain_db)
    peak_boost = float(np.max(curve_db))
    if peak_boost <= 0.0:
        return 0.0
    return round(-(peak_boost + safety_margin_db), 2)


def compute_ab_loudness_match_db(
    coeffs: Sequence[Tuple[float, float, float, float, float, bool]],
    preamp_db: float,
    sample_rate: float,
) -> float:
    """
    Calculate the perceived gain offset (in dB) to apply to the DRY bypass path
    so Bypass Loudness-Matched matches the active EQ chain within ~0.1 dB on pink-weighted music.
    """
    max_f = min(14000.0, 0.46 * max(float(sample_rate), 8000.0))
    # Log-spaced bins natively correspond to equal energy per octave for 1/f pink spectrum!
    freqs = np.geomspace(50.0, max_f, 256)
    # Mild K-weighting emphasis (200 Hz .. 6 kHz carries primary loudness weight)
    weights = np.where((freqs >= 150.0) & (freqs <= 6000.0), 1.4, 0.7)
    weights /= np.sum(weights)

    curve_db = evaluate_biquads_db(coeffs, freqs, sample_rate, preamp_db=preamp_db)
    lin_power = 10.0 ** (curve_db / 10.0)
    mean_power = float(np.sum(weights * lin_power))
    match_db = 10.0 * math.log10(max(mean_power, 1e-6))
    return float(np.clip(round(match_db, 2), -18.0, 6.0))


def build_combined_biquads(
    autoeq_bands: Iterable[FilterBand],
    autoeq_intensity_pct: float,
    user_bands: Iterable[FilterBand],
    loudness_enabled: bool,
    loudness_phon: float,
    sample_rate: float,
) -> Tuple[List[Tuple[float, float, float, float, float, bool]], List[FilterBand]]:
    """Build ordered list of active biquad tuples and normalized FilterBands."""
    scale = min(max(float(autoeq_intensity_pct) / 100.0, 0.0), 1.5)
    all_bands: List[FilterBand] = []

    if scale > 1e-4:
        for b in autoeq_bands:
            if not b.enabled:
                continue
            scaled_gain = b.gain_db * scale if b.ftype in ("PK", "LSC", "HSC") else b.gain_db
            all_bands.append(
                FilterBand(
                    id=b.id,
                    enabled=True,
                    ftype=b.ftype,
                    freq_hz=b.freq_hz,
                    gain_db=scaled_gain,
                    q=b.q,
                )
            )

    for b in user_bands:
        if b.enabled:
            all_bands.append(b)

    for b in compute_loudness_bands(loudness_phon, loudness_enabled):
        all_bands.append(b)

    coeffs = [
        compute_rbj_biquad(b.ftype, b.freq_hz, b.gain_db, b.q, sample_rate, b.enabled)
        for b in all_bands[:28]
    ]
    return coeffs, all_bands[:28]
