from __future__ import annotations

import ctypes
import math
import wave
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
from scipy import signal as scipy_signal
from scipy.io import wavfile

from .config import (
    HRIR_USER_DIR,
    MAX_HRIR_TAPS,
    SYSTEM_SOFA_DEFAULT,
    SYSTEM_SOFA_MIT_KEMAR,
)


# Standard ITU 7.1 speaker placement (azimuth_deg: +Left, -Right; elevation_deg; radius_m)
ITU_7_1_SPEAKERS = [
    ("FL", +30.0, 0.0),
    ("FR", -30.0, 0.0),
    ("FC", 0.0, 0.0),
    ("LFE", 0.0, -10.0),
    ("RL", +145.0, 2.0),
    ("RR", -145.0, 2.0),
    ("SL", +100.0, 0.0),
    ("SR", -100.0, 0.0),
]

# Authentic HeSuVi 14-channel mapping (matches /usr/share/pipewire/filter-chain/sink-virtual-surround-7.1-hesuvi.conf)
# Channel index in 14ch WAV:
# 0:FL_L, 1:FL_R, 2:SL_L, 3:SL_R, 4:RL_L, 5:RL_R, 6:FC_L,
# 7:FR_R, 8:FR_L, 9:SR_R, 10:SR_L, 11:RR_R, 12:RR_L, 13:FC_R
HESUVI_14CH_MAP = {
    0: (0, 1),   # FL: (L=0, R=1)
    1: (8, 7),   # FR: (L=8, R=7)
    2: (6, 13),  # FC: (L=6, R=13)
    3: (6, 13),  # LFE -> treated like FC (low-passed in C DSP)
    4: (4, 5),   # RL: (L=4, R=5)
    5: (12, 11), # RR: (L=12, R=11)
    6: (2, 3),   # SL: (L=2, R=3)
    7: (10, 9),  # SR: (L=10, R=9)
}


@dataclass
class HrirMeta:
    id: str
    name: str
    kind: str  # "sofa" | "wav14" | "wav7" | "wav6" | "synthetic"
    description: str
    path: Optional[str] = None
    builtin: bool = True

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "kind": self.kind,
            "description": self.description,
            "path": self.path,
            "builtin": self.builtin,
        }


class _MySofaBinding:
    def __init__(self) -> None:
        self.lib = None
        self._dfe_cache: Dict[Tuple[str, int], np.ndarray] = {}
        try:
            lib = ctypes.CDLL("libmysofa.so.1")
            lib.mysofa_open.argtypes = [
                ctypes.c_char_p,
                ctypes.c_float,
                ctypes.POINTER(ctypes.c_int),
                ctypes.POINTER(ctypes.c_int),
            ]
            lib.mysofa_open.restype = ctypes.c_void_p
            lib.mysofa_s2c.argtypes = [ctypes.POINTER(ctypes.c_float)]
            lib.mysofa_s2c.restype = None
            lib.mysofa_getfilter_float.argtypes = [
                ctypes.c_void_p,
                ctypes.c_float,
                ctypes.c_float,
                ctypes.c_float,
                ctypes.POINTER(ctypes.c_float),
                ctypes.POINTER(ctypes.c_float),
                ctypes.POINTER(ctypes.c_float),
                ctypes.POINTER(ctypes.c_float),
            ]
            lib.mysofa_getfilter_float.restype = None
            lib.mysofa_close.argtypes = [ctypes.c_void_p]
            lib.mysofa_close.restype = None
            self.lib = lib
        except Exception:
            self.lib = None

    @property
    def available(self) -> bool:
        return self.lib is not None

    def _compute_sofa_dfe_minphase_fir(
        self,
        handle: ctypes.c_void_p,
        sofa_path: Path,
        raw_len: int,
        sample_rate: int,
    ) -> np.ndarray:
        """
        Compute a 192-tap causal minimum-phase Diffuse-Field Equalization (DFE) FIR
        so raw anechoic SOFA datasets (e.g. MIT KEMAR 1994) have neutral bass/mid/treble balance
        while preserving exact ITD/IPD/ILD directional cues.
        """
        cache_key = (str(sofa_path.resolve()), int(sample_rate))
        if cache_key in self._dfe_cache:
            return self._dfe_cache[cache_key]

        n_fft = 8192
        ir_l_buf = (ctypes.c_float * raw_len)()
        ir_r_buf = (ctypes.c_float * raw_len)()
        dl = ctypes.c_float(0.0)
        dr = ctypes.c_float(0.0)

        angles = [(az, 0.0) for az in range(0, 360, 15)] + [
            (az, 25.0) for az in (0.0, 60.0, 120.0, 180.0, -120.0, -60.0)
        ]

        power_sum = np.zeros(n_fft // 2 + 1, dtype=np.float64)
        for az, el in angles:
            coords = (ctypes.c_float * 3)(float(az), float(el), 1.5)
            self.lib.mysofa_s2c(coords)
            self.lib.mysofa_getfilter_float(
                handle,
                coords[0],
                coords[1],
                coords[2],
                ir_l_buf,
                ir_r_buf,
                ctypes.byref(dl),
                ctypes.byref(dr),
            )
            l_arr = np.ctypeslib.as_array(ir_l_buf)[:raw_len].astype(np.float64)
            r_arr = np.ctypeslib.as_array(ir_r_buf)[:raw_len].astype(np.float64)
            hl = np.fft.rfft(l_arr, n=n_fft)
            hr = np.fft.rfft(r_arr, n=n_fft)
            power_sum += (hl.real ** 2 + hl.imag ** 2) + (hr.real ** 2 + hr.imag ** 2)

        mean_power = power_sum / float(2 * len(angles))
        raw_db = 10.0 * np.log10(np.maximum(mean_power, 1e-12))
        freqs = np.fft.rfftfreq(n_fft, d=1.0 / float(sample_rate))

        # Smooth in log2-frequency space (~0.35 octaves) to remove speaker/ear-canal tilt
        # without erasing directional pinna notches
        log_f = np.log2(np.maximum(freqs, 10.0))
        grid_lf = np.linspace(math.log2(15.0), math.log2(max(20000.0, 0.49 * sample_rate)), 300)
        interp_db = np.interp(grid_lf, log_f, raw_db)
        sigma_bins = 0.35 / (grid_lf[1] - grid_lf[0])
        rad = max(2, int(round(3.0 * sigma_bins)))
        kx = np.arange(-rad, rad + 1, dtype=np.float64)
        kern = np.exp(-0.5 * (kx / max(sigma_bins, 1e-3)) ** 2)
        kern /= np.sum(kern)
        padded = np.pad(interp_db, rad, mode="edge")
        smooth_grid = np.convolve(padded, kern, mode="valid")
        smooth_db = np.interp(log_f, grid_lf, smooth_grid)

        # Reference 500 Hz - 2000 Hz average to 0 dB
        ref_mask = (freqs >= 500.0) & (freqs <= 2000.0)
        ref_db = float(np.mean(smooth_db[ref_mask])) if np.any(ref_mask) else 0.0
        inv_db = ref_db - smooth_db

        # Gentle subsonic rolloff below 28 Hz & Nyquist safety taper above 15.5 kHz
        sub_mask = freqs < 28.0
        if np.any(sub_mask):
            t_sub = np.clip((freqs[sub_mask] - 10.0) / 18.0, 0.0, 1.0)
            inv_db[sub_mask] = -6.0 * (1.0 - t_sub) + inv_db[sub_mask] * t_sub

        hi_start = 15500.0
        nyq = 0.5 * float(sample_rate)
        hi_mask = freqs > hi_start
        if np.any(hi_mask) and nyq > hi_start + 500.0:
            t_hi = np.clip((freqs[hi_mask] - hi_start) / (nyq - hi_start), 0.0, 1.0)
            inv_db[hi_mask] = inv_db[hi_mask] * (1.0 - t_hi)

        inv_db = np.clip(inv_db, -16.0, 30.0)

        # Minimum-phase FIR synthesis via real cepstrum
        log_mag = inv_db * (math.log(10.0) / 20.0)
        cep = np.fft.irfft(log_mag, n=n_fft)
        cep_min = np.zeros_like(cep)
        cep_min[0] = cep[0]
        cep_min[1 : n_fft // 2] = 2.0 * cep[1 : n_fft // 2]
        cep_min[n_fft // 2] = cep[n_fft // 2]
        minphase_spec = np.exp(np.fft.rfft(cep_min))
        w_full = np.fft.irfft(minphase_spec, n=n_fft)

        dfe_len = min(1200, max(256, MAX_HRIR_TAPS - raw_len))
        w_dfe = w_full[:dfe_len].copy()
        taper_len = min(128, dfe_len // 4)
        w_dfe[-taper_len:] *= np.hanning(2 * taper_len)[taper_len:]
        w_dfe = w_dfe.astype(np.float32)

        self._dfe_cache[cache_key] = w_dfe
        return w_dfe

    def extract_7_1(
        self,
        sofa_path: Path,
        sample_rate: int,
        width: float = 1.0,
        distance_m: float = 1.5,
    ) -> Tuple[np.ndarray, int]:
        if not self.lib:
            raise RuntimeError("libmysofa.so.1 unavailable")

        flen = ctypes.c_int(0)
        err = ctypes.c_int(0)
        handle = self.lib.mysofa_open(
            str(sofa_path).encode("utf-8"),
            ctypes.c_float(float(sample_rate)),
            ctypes.byref(flen),
            ctypes.byref(err),
        )
        if not handle or err.value != 0 or flen.value <= 0:
            raise RuntimeError(f"Failed to open SOFA '{sofa_path}' (err={err.value}, len={flen.value})")

        try:
            raw_len = int(flen.value)
            w_dfe = self._compute_sofa_dfe_minphase_fir(handle, sofa_path, raw_len, sample_rate)
            conv_len = min(raw_len + len(w_dfe) - 1, MAX_HRIR_TAPS)

            ir_l_buf = (ctypes.c_float * raw_len)()
            ir_r_buf = (ctypes.c_float * raw_len)()
            dl = ctypes.c_float(0.0)
            dr = ctypes.c_float(0.0)

            w_scale = float(np.clip(width, 0.25, 1.55))
            dist = float(np.clip(distance_m, 0.5, 4.0))

            taps = np.zeros((8, 2, MAX_HRIR_TAPS), dtype=np.float32)
            max_used = conv_len

            for ch_idx, (name, base_az, base_el) in enumerate(ITU_7_1_SPEAKERS):
                if name in ("FL", "FR"):
                    az = base_az * w_scale
                elif name in ("SL", "SR"):
                    az = math.copysign(min(135.0, abs(base_az) * (0.85 + 0.15 * w_scale)), base_az)
                else:
                    az = base_az

                coords = (ctypes.c_float * 3)(float(az), float(base_el), dist)
                self.lib.mysofa_s2c(coords)
                self.lib.mysofa_getfilter_float(
                    handle,
                    coords[0],
                    coords[1],
                    coords[2],
                    ir_l_buf,
                    ir_r_buf,
                    ctypes.byref(dl),
                    ctypes.byref(dr),
                )
                l_raw = np.ctypeslib.as_array(ir_l_buf)[:raw_len].astype(np.float32)
                r_raw = np.ctypeslib.as_array(ir_r_buf)[:raw_len].astype(np.float32)

                # Apply shared minimum-phase Diffuse-Field EQ (preserves ITD & ILD exactly)
                l_arr = np.convolve(l_raw, w_dfe)[:conv_len].astype(np.float32)
                r_arr = np.convolve(r_raw, w_dfe)[:conv_len].astype(np.float32)

                d_samp_l = max(0, int(round(float(dl.value) * sample_rate)))
                d_samp_r = max(0, int(round(float(dr.value) * sample_rate)))
                if d_samp_l + len(l_arr) <= MAX_HRIR_TAPS:
                    taps[ch_idx, 0, d_samp_l : d_samp_l + len(l_arr)] = l_arr
                    max_used = max(max_used, d_samp_l + len(l_arr))
                else:
                    avail = max(1, MAX_HRIR_TAPS - d_samp_l)
                    taps[ch_idx, 0, d_samp_l : d_samp_l + avail] = l_arr[:avail]
                    max_used = MAX_HRIR_TAPS

                if d_samp_r + len(r_arr) <= MAX_HRIR_TAPS:
                    taps[ch_idx, 1, d_samp_r : d_samp_r + len(r_arr)] = r_arr
                    max_used = max(max_used, d_samp_r + len(r_arr))
                else:
                    avail = max(1, MAX_HRIR_TAPS - d_samp_r)
                    taps[ch_idx, 1, d_samp_r : d_samp_r + avail] = r_arr[:avail]
                    max_used = MAX_HRIR_TAPS

            return normalize_hrir_bank(taps, max_used), max_used
        finally:
            self.lib.mysofa_close(handle)


def normalize_hrir_bank(taps: np.ndarray, length: int) -> np.ndarray:
    """Normalize HRIR energy so FL/FR stereo playback matches Direct 2.0 perceived loudness."""
    n = max(1, min(length, MAX_HRIR_TAPS))
    fl_energy = float(np.sum(taps[0, 0, :n] ** 2) + np.sum(taps[0, 1, :n] ** 2))
    fr_energy = float(np.sum(taps[1, 0, :n] ** 2) + np.sum(taps[1, 1, :n] ** 2))
    avg_energy = max(0.5 * (fl_energy + fr_energy), 1e-12)
    target_energy = 1.05
    scale = math.sqrt(target_energy / avg_energy)
    out = taps.copy()
    out[:, :, :n] *= scale
    return out


def _read_wav_float32(path: Path) -> Tuple[int, np.ndarray]:
    """Read PCM 16/24/32-bit or IEEE float32 WAV into shape (samples, channels) float32 [-1, 1]."""
    try:
        sr, data = wavfile.read(str(path))
        if data.ndim == 1:
            data = data[:, None]
        if data.dtype == np.int16:
            arr = data.astype(np.float32) / 32768.0
        elif data.dtype == np.int32:
            arr = data.astype(np.float32) / 2147483648.0
        elif data.dtype == np.uint8:
            arr = (data.astype(np.float32) - 128.0) / 128.0
        else:
            arr = data.astype(np.float32)
        return int(sr), arr
    except Exception:
        with wave.open(str(path), "rb") as wf:
            n_ch = wf.getnchannels()
            sw = wf.getsampwidth()
            sr = wf.getframerate()
            n_frames = wf.getnframes()
            raw = wf.readframes(n_frames)
        if sw == 3:
            b = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 3)
            vals = (
                b[:, 0].astype(np.int32)
                | (b[:, 1].astype(np.int32) << 8)
                | (b[:, 2].astype(np.int32) << 16)
            )
            vals = np.where(vals >= 0x800000, vals - 0x1000000, vals)
            arr = (vals.astype(np.float32) / 8388608.0).reshape(-1, n_ch)
            return int(sr), arr
        raise


def load_hesuvi_wav(wav_path: Path, target_sr: int) -> Tuple[np.ndarray, int]:
    """Load 14ch HeSuVi, 7ch symmetric HeSuVi, or 6ch KEMAR WAV and resample to target_sr."""
    src_sr, data = _read_wav_float32(wav_path)
    if src_sr != target_sr and src_sr > 0:
        g = math.gcd(target_sr, src_sr)
        up = target_sr // g
        down = src_sr // g
        data = scipy_signal.resample_poly(data, up, down, axis=0).astype(np.float32)

    n_samples = min(data.shape[0], MAX_HRIR_TAPS)
    n_ch = data.shape[1]
    taps = np.zeros((8, 2, MAX_HRIR_TAPS), dtype=np.float32)

    if n_ch >= 14:
        for ch_idx, (l_c, r_c) in HESUVI_14CH_MAP.items():
            taps[ch_idx, 0, :n_samples] = data[:n_samples, l_c]
            taps[ch_idx, 1, :n_samples] = data[:n_samples, r_c]
    elif n_ch >= 7:
        # 7ch symmetric: 0:FL_L, 1:FL_R, 2:SL_L, 3:SL_R, 4:RL_L, 5:RL_R, 6:FC
        taps[0, 0, :n_samples] = data[:n_samples, 0]
        taps[0, 1, :n_samples] = data[:n_samples, 1]
        taps[1, 0, :n_samples] = data[:n_samples, 1]
        taps[1, 1, :n_samples] = data[:n_samples, 0]
        taps[2, 0, :n_samples] = data[:n_samples, 6]
        taps[2, 1, :n_samples] = data[:n_samples, 6]
        taps[3, 0, :n_samples] = data[:n_samples, 6]
        taps[3, 1, :n_samples] = data[:n_samples, 6]
        taps[4, 0, :n_samples] = data[:n_samples, 4]
        taps[4, 1, :n_samples] = data[:n_samples, 5]
        taps[5, 0, :n_samples] = data[:n_samples, 5]
        taps[5, 1, :n_samples] = data[:n_samples, 4]
        taps[6, 0, :n_samples] = data[:n_samples, 2]
        taps[6, 1, :n_samples] = data[:n_samples, 3]
        taps[7, 0, :n_samples] = data[:n_samples, 3]
        taps[7, 1, :n_samples] = data[:n_samples, 2]
    elif n_ch >= 6:
        # 6ch KEMAR style (FL_L, FL_R, FC, LFE, SL_L, SL_R)
        taps[0, 0, :n_samples] = data[:n_samples, 0]
        taps[0, 1, :n_samples] = data[:n_samples, 1]
        taps[1, 0, :n_samples] = data[:n_samples, 1]
        taps[1, 1, :n_samples] = data[:n_samples, 0]
        taps[2, 0, :n_samples] = data[:n_samples, 2]
        taps[2, 1, :n_samples] = data[:n_samples, 2]
        taps[3, 0, :n_samples] = data[:n_samples, 3]
        taps[3, 1, :n_samples] = data[:n_samples, 3]
        taps[6, 0, :n_samples] = data[:n_samples, 4]
        taps[6, 1, :n_samples] = data[:n_samples, 5]
        taps[7, 0, :n_samples] = data[:n_samples, 5]
        taps[7, 1, :n_samples] = data[:n_samples, 4]
        taps[4, 0, :n_samples] = 0.85 * data[:n_samples, 4]
        taps[4, 1, :n_samples] = 0.85 * data[:n_samples, 5]
        taps[5, 0, :n_samples] = 0.85 * data[:n_samples, 5]
        taps[5, 1, :n_samples] = 0.85 * data[:n_samples, 4]
    elif n_ch == 2:
        taps[0, 0, :n_samples] = data[:n_samples, 0]
        taps[1, 1, :n_samples] = data[:n_samples, 1]
        taps[2, 0, :n_samples] = 0.707 * data[:n_samples, 0]
        taps[2, 1, :n_samples] = 0.707 * data[:n_samples, 1]
    else:
        raise ValueError(f"Format WAV HRIR non supporté ({n_ch} canaux; attendu 14ch HeSuVi, 7ch, 6ch ou 2ch)")

    return normalize_hrir_bank(taps, n_samples), n_samples


def synthesize_studio_hrir(
    preset: str,
    sample_rate: int,
    width: float = 1.0,
) -> Tuple[np.ndarray, int]:
    """
    Generate acoustically modeled minimum-phase spherical-head + pinna-notch + early-reflection HRIRs
    for Studio Nearfield, Cinema Auditorium, and Competitive Gaming modes.
    """
    if preset == "cinema_auditorium":
        n_taps = min(MAX_HRIR_TAPS, int(round(0.022 * sample_rate)))
        refl_level = 0.16
        rear_dark = 4600.0
    elif preset == "gaming_competitive":
        n_taps = min(MAX_HRIR_TAPS, int(round(0.008 * sample_rate)))
        refl_level = 0.0
        rear_dark = 6200.0
    else:  # studio_nearfield
        n_taps = min(MAX_HRIR_TAPS, int(round(0.011 * sample_rate)))
        refl_level = 0.065
        rear_dark = 5200.0

    taps = np.zeros((8, 2, MAX_HRIR_TAPS), dtype=np.float32)
    w_scale = float(np.clip(width, 0.3, 1.5))

    def make_binaural_ir(az_deg: float, is_rear: bool, gain: float) -> Tuple[np.ndarray, np.ndarray]:
        az_rad = math.radians(az_deg)
        sin_a = math.sin(abs(az_rad))
        wrap = abs(az_rad) if abs(az_rad) <= math.pi * 0.5 else math.pi - abs(az_rad)
        itd_s = (0.0875 / 343.0) * (sin_a + wrap)
        itd_samples = itd_s * sample_rate

        base_d = 16.0
        d_l = base_d + (itd_samples if az_deg < 0.0 else 0.0)
        d_r = base_d + (itd_samples if az_deg > 0.0 else 0.0)

        ir_l = np.zeros(n_taps, dtype=np.float64)
        ir_r = np.zeros(n_taps, dtype=np.float64)

        # Windowed sinc fractional impulse placement
        idx = np.arange(n_taps, dtype=np.float64)
        win = np.hanning(min(31, n_taps))
        half_w = len(win) // 2

        for ear_ir, d_val in ((ir_l, d_l), (ir_r, d_r)):
            center = int(round(d_val))
            for k in range(-half_w, half_w + 1):
                pos = center + k
                if 0 <= pos < n_taps:
                    ear_ir[pos] += np.sinc(pos - d_val) * win[k + half_w]

        # Contralateral head shadow lowpass + ILD
        shadow_fc = max(1100.0, 4200.0 - 2600.0 * sin_a)
        b_sh, a_sh = scipy_signal.butter(1, shadow_fc / (0.5 * sample_rate), btype="low")
        ild = 10.0 ** ((-5.5 * sin_a) / 20.0)

        if az_deg > 1.0:
            ir_r = scipy_signal.lfilter(b_sh, a_sh, ir_r) * ild
        elif az_deg < -1.0:
            ir_l = scipy_signal.lfilter(b_sh, a_sh, ir_l) * ild

        # Pinna elevation/front-back spectral shaping
        if is_rear:
            b_rear, a_rear = scipy_signal.butter(1, rear_dark / (0.5 * sample_rate), btype="low")
            ir_l = scipy_signal.lfilter(b_rear, a_rear, ir_l)
            ir_r = scipy_signal.lfilter(b_rear, a_rear, ir_r)
        else:
            # Subtle 3.2 kHz pinna concha gain & 7.8 kHz pinna notch
            b_p, a_p = scipy_signal.iirpeak(3200.0 / (0.5 * sample_rate), Q=2.2)
            ir_l = 0.85 * ir_l + 0.25 * scipy_signal.lfilter(b_p, a_p, ir_l)
            ir_r = 0.85 * ir_r + 0.25 * scipy_signal.lfilter(b_p, a_p, ir_r)

        # Controlled room early reflections
        if refl_level > 1e-4:
            for ms, g_r, cross in ((4.2, 0.72, True), (7.8, -0.52, False), (12.1, 0.36, True), (16.4, -0.25, False)):
                s_del = int(round(ms * 0.001 * sample_rate))
                if s_del + 32 < n_taps:
                    src_l, src_r = (ir_r, ir_l) if cross else (ir_l, ir_r)
                    ir_l[s_del:] += src_l[:-s_del] * (refl_level * g_r)
                    ir_r[s_del:] += src_r[:-s_del] * (refl_level * g_r)

        return (ir_l * gain).astype(np.float32), (ir_r * gain).astype(np.float32)

    gains = [0.85, 0.85, 0.65, 0.50, 0.70, 0.70, 0.76, 0.76]
    for ch_idx, (name, base_az, _) in enumerate(ITU_7_1_SPEAKERS):
        az = base_az * w_scale if name in ("FL", "FR") else base_az
        is_rear = name in ("RL", "RR", "SL", "SR")
        l_ir, r_ir = make_binaural_ir(az, is_rear, gains[ch_idx])
        taps[ch_idx, 0, :n_taps] = l_ir
        taps[ch_idx, 1, :n_taps] = r_ir

    return normalize_hrir_bank(taps, n_taps), n_taps


class HrirLibrary:
    def __init__(self) -> None:
        self.mysofa = _MySofaBinding()
        self.profiles: Dict[str, HrirMeta] = {}
        self.reload()

    def reload(self) -> None:
        self.profiles.clear()
        if self.mysofa.available and SYSTEM_SOFA_MIT_KEMAR.is_file():
            self.profiles["sofa_mit_kemar"] = HrirMeta(
                id="sofa_mit_kemar",
                name="MIT KEMAR DF-Equalized (SOFA AES69)",
                kind="sofa",
                description="Mesures KEMAR avec égalisation champ diffus phase-minimale (basses & timbres neutres)",
                path=str(SYSTEM_SOFA_MIT_KEMAR),
                builtin=True,
            )
        if (
            self.mysofa.available
            and SYSTEM_SOFA_DEFAULT.is_file()
            and SYSTEM_SOFA_DEFAULT.resolve() != SYSTEM_SOFA_MIT_KEMAR.resolve()
        ):
            self.profiles["sofa_default"] = HrirMeta(
                id="sofa_default",
                name="SOFA Reference Default",
                kind="sofa",
                description="Base SOFA système libmysofa (interpolation sphérique 7.1 temps réel)",
                path=str(SYSTEM_SOFA_DEFAULT),
                builtin=True,
            )

        self.profiles["studio_nearfield"] = HrirMeta(
            id="studio_nearfield",
            name="Studio Nearfield Control Room",
            kind="synthetic",
            description="Modèle acoustique régie de mastering traitée (réflexions précoces subtiles)",
            builtin=True,
        )
        self.profiles["cinema_auditorium"] = HrirMeta(
            id="cinema_auditorium",
            name="Cinéma Auditorium Wide Stage",
            kind="synthetic",
            description="Scène large salle de projection avec réflexions latérales immersives",
            builtin=True,
        )
        self.profiles["gaming_competitive"] = HrirMeta(
            id="gaming_competitive",
            name="Gaming Competitive Pinpoint",
            kind="synthetic",
            description="Anéchoïque ultra-sec 384 taps pour localisation chirurgicale des pas et tirs",
            builtin=True,
        )

        if HRIR_USER_DIR.is_dir():
            for p in sorted(HRIR_USER_DIR.iterdir()):
                if p.suffix.lower() == ".sofa" and self.mysofa.available:
                    pid = f"user_sofa_{p.stem.lower()}"
                    self.profiles[pid] = HrirMeta(
                        id=pid,
                        name=f"{p.stem} (SOFA)",
                        kind="sofa",
                        description="Fichier SOFA importé par l'utilisateur",
                        path=str(p),
                        builtin=False,
                    )
                elif p.suffix.lower() == ".wav":
                    pid = f"user_wav_{p.stem.lower()}"
                    self.profiles[pid] = HrirMeta(
                        id=pid,
                        name=f"{p.stem} (HeSuVi WAV)",
                        kind="wav14",
                        description="Impulsion HRIR WAV importée (14ch HeSuVi / 7ch / 6ch)",
                        path=str(p),
                        builtin=False,
                    )

    def default_profile_id(self) -> str:
        if "sofa_mit_kemar" in self.profiles:
            return "sofa_mit_kemar"
        return "studio_nearfield"

    def list_all(self) -> List[dict]:
        return [m.to_dict() for m in self.profiles.values()]

    def load_taps(
        self,
        profile_id: str,
        sample_rate: int,
        width: float = 1.0,
        distance_m: float = 1.5,
    ) -> Tuple[np.ndarray, int, HrirMeta]:
        meta = self.profiles.get(profile_id) or self.profiles[self.default_profile_id()]
        if meta.kind == "sofa" and meta.path:
            taps, length = self.mysofa.extract_7_1(
                Path(meta.path),
                sample_rate=sample_rate,
                width=width,
                distance_m=distance_m,
            )
            return taps, length, meta
        if meta.kind.startswith("wav") and meta.path:
            taps, length = load_hesuvi_wav(Path(meta.path), sample_rate)
            return taps, length, meta
        taps, length = synthesize_studio_hrir(meta.id, sample_rate, width=width)
        return taps, length, meta

    def import_file(self, filename: str, content: bytes) -> HrirMeta:
        HRIR_USER_DIR.mkdir(parents=True, exist_ok=True)
        safe_name = Path(filename).name
        ext = Path(safe_name).suffix.lower()
        if ext not in (".sofa", ".wav"):
            raise ValueError("Format non supporté : utilisez un fichier .sofa ou .wav (HeSuVi 14ch).")
        if ext == ".sofa" and not self.mysofa.available:
            raise RuntimeError("libmysofa.so.1 indisponible sur ce système.")
        dest = HRIR_USER_DIR / safe_name
        dest.write_bytes(content)
        self.reload()
        pid = f"user_{'sofa' if ext == '.sofa' else 'wav'}_{dest.stem.lower()}"
        # Verify file actually parses cleanly before accepting
        try:
            self.load_taps(pid, 48000)
        except Exception as exc:
            dest.unlink(missing_ok=True)
            self.reload()
            raise ValueError(f"Fichier HRIR invalide : {exc}") from exc
        return self.profiles[pid]
