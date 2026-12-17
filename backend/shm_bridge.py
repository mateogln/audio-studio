from __future__ import annotations

import ctypes
import math
import mmap
import os
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np

from .autoeq import AutoEqLibrary
from .biquad_math import (
    FilterBand,
    build_combined_biquads,
    compute_ab_loudness_match_db,
    compute_exact_headroom_db,
    evaluate_biquads_db,
)
from .config import (
    CHANNEL_NAMES,
    DSP_SO_PATH,
    MAX_BIQUADS,
    MAX_HRIR_TAPS,
    RING_SIZE,
    SHM_PATH,
    ensure_dirs,
)
from .hrir_loader import HrirLibrary


XM2_SHM_MAGIC = 0x584D3253
XM2_SHM_VERSION = 1
XM2_NUM_IN_CH = 8


class Xm2BiquadCoeffs(ctypes.Structure):
    _fields_ = [
        ("b0", ctypes.c_double),
        ("b1", ctypes.c_double),
        ("b2", ctypes.c_double),
        ("a1", ctypes.c_double),
        ("a2", ctypes.c_double),
        ("enabled", ctypes.c_int32),
        ("_pad", ctypes.c_int32),
    ]


class Xm2DspParams(ctypes.Structure):
    _fields_ = [
        ("bypass_mode", ctypes.c_int32),
        ("bypass_match_gain_lin", ctypes.c_float),
        ("master_preamp_lin", ctypes.c_float),
        ("post_makeup_lin", ctypes.c_float),
        ("spatial_engine", ctypes.c_int32),
        ("bs2b_fcut_hz", ctypes.c_float),
        ("bs2b_feed_db", ctypes.c_float),
        ("stereo_width", ctypes.c_float),
        ("itd_scale", ctypes.c_float),
        ("head_shadow_db", ctypes.c_float),
        ("distance_m", ctypes.c_float),
        ("room_enabled", ctypes.c_int32),
        ("room_mix", ctypes.c_float),
        ("room_size_ms", ctypes.c_float),
        ("room_damping", ctypes.c_float),
        ("upmix_mode", ctypes.c_int32),
        ("upmix_amount", ctypes.c_float),
        ("upmix_center_gain", ctypes.c_float),
        ("upmix_surround_gain", ctypes.c_float),
        ("upmix_rear_delay_ms", ctypes.c_float),
        ("upmix_lfe_cutoff_hz", ctypes.c_float),
        ("upmix_lfe_gain", ctypes.c_float),
        ("ch_gain_lin", ctypes.c_float * XM2_NUM_IN_CH),
        ("ch_mute", ctypes.c_int32 * XM2_NUM_IN_CH),
        ("ch_solo_mask", ctypes.c_int32),
        ("test_signal_mode", ctypes.c_int32),
        ("test_target_channel", ctypes.c_int32),
        ("test_gain_lin", ctypes.c_float),
        ("limiter_enabled", ctypes.c_int32),
        ("limiter_ceiling_lin", ctypes.c_float),
        ("limiter_release_ms", ctypes.c_float),
        ("num_active_biquads", ctypes.c_int32),
        ("biquads", Xm2BiquadCoeffs * MAX_BIQUADS),
    ]


class Xm2ShmState(ctypes.Structure):
    _fields_ = [
        ("magic", ctypes.c_uint32),
        ("version", ctypes.c_uint32),
        ("struct_size", ctypes.c_uint32),
        ("active_param_slot", ctypes.c_uint32),
        ("param_generation", ctypes.c_uint32),
        ("active_hrir_bank", ctypes.c_uint32),
        ("hrir_generation", ctypes.c_uint32),
        ("_hdr_pad", ctypes.c_uint32),
        ("params", Xm2DspParams * 2),
        ("hrir_length", ctypes.c_uint32 * 2),
        ("hrir_taps", (((ctypes.c_float * MAX_HRIR_TAPS) * 2) * XM2_NUM_IN_CH) * 2),
        ("telemetry_enabled", ctypes.c_uint32),
        ("engine_sample_rate", ctypes.c_uint32),
        ("heartbeat_counter", ctypes.c_uint32),
        ("xrun_or_clip_count", ctypes.c_uint32),
        ("discrete_surround_detected", ctypes.c_uint32),
        ("_tel_pad", ctypes.c_uint32),
        ("in_ch_rms", ctypes.c_float * XM2_NUM_IN_CH),
        ("in_ch_peak", ctypes.c_float * XM2_NUM_IN_CH),
        ("out_rms_l", ctypes.c_float),
        ("out_rms_r", ctypes.c_float),
        ("out_peak_l", ctypes.c_float),
        ("out_peak_r", ctypes.c_float),
        ("out_true_peak_l", ctypes.c_float),
        ("out_true_peak_r", ctypes.c_float),
        ("limiter_gr_db", ctypes.c_float),
        ("ring_write_idx", ctypes.c_uint32),
        ("pre_ring_l", ctypes.c_float * RING_SIZE),
        ("pre_ring_r", ctypes.c_float * RING_SIZE),
        ("post_ring_l", ctypes.c_float * RING_SIZE),
        ("post_ring_r", ctypes.c_float * RING_SIZE),
    ]


def db_to_lin(db: float) -> float:
    return float(10.0 ** (db / 20.0))


def lin_to_db(lin: float, floor_db: float = -96.0) -> float:
    if lin <= 1e-6:
        return floor_db
    return max(floor_db, float(20.0 * math.log10(lin)))


def verify_dsp_shm_abi() -> Tuple[int, int]:
    """Verify exact binary struct size parity between Python ctypes and compiled C shared library."""
    lib = ctypes.CDLL(str(DSP_SO_PATH))
    lib.xm2_shm_sizeof.restype = ctypes.c_uint32
    c_size = int(lib.xm2_shm_sizeof())
    py_size = ctypes.sizeof(Xm2ShmState)
    if c_size != py_size:
        raise RuntimeError(f"ABI mismatch: C sizeof={c_size}, Python ctypes sizeof={py_size}")
    return c_size, py_size


class DspBridge:
    """Thread-safe high-level DSP state controller backed by lock-free POSIX mmap."""

    def __init__(
        self,
        shm_path: Path = SHM_PATH,
        autoeq_lib: Optional[AutoEqLibrary] = None,
        hrir_lib: Optional[HrirLibrary] = None,
    ) -> None:
        ensure_dirs()
        self.shm_path = shm_path
        self.autoeq_lib = autoeq_lib or AutoEqLibrary()
        self.hrir_lib = hrir_lib or HrirLibrary()

        shm_size = ctypes.sizeof(Xm2ShmState)
        self.shm_path.parent.mkdir(parents=True, exist_ok=True)
        self._fd = os.open(str(self.shm_path), os.O_RDWR | os.O_CREAT, 0o600)
        st = os.fstat(self._fd)
        need_init = st.st_size < shm_size
        if need_init:
            os.ftruncate(self._fd, shm_size)
        self._mmap = mmap.mmap(self._fd, shm_size, mmap.MAP_SHARED, mmap.PROT_READ | mmap.PROT_WRITE)
        self.shm = Xm2ShmState.from_buffer(self._mmap)

        if need_init or self.shm.magic != XM2_SHM_MAGIC or self.shm.struct_size != shm_size:
            ctypes.memset(ctypes.addressof(self.shm), 0, shm_size)
            self.shm.magic = XM2_SHM_MAGIC
            self.shm.version = XM2_SHM_VERSION
            self.shm.struct_size = shm_size
            self.shm.active_param_slot = 0
            self.shm.param_generation = 1
            self.shm.active_hrir_bank = 0
            self.shm.hrir_generation = 1
            self.shm.engine_sample_rate = 48000
            self.shm.telemetry_enabled = 1

        # High-level UI / Studio State
        self.state: Dict = self._default_state()
        self._cached_sample_rate = int(self.shm.engine_sample_rate) or 48000
        self._cached_hrir_key = None

        # Precompute Hann window + log-frequency FFT bin mapping (128 bins from 20 Hz to 20 kHz)
        self._fft_n = 2048
        self._hann = np.hanning(self._fft_n).astype(np.float32)
        self._hann_norm = float(np.sum(self._hann)) * 0.5
        self._bin_edges_hz = np.geomspace(20.0, 20000.0, 129)
        self._fft_sr = 0
        self._bin_masks: List[np.ndarray] = []

        self.apply_state(force_hrir=True)

    def _default_state(self) -> Dict:
        return {
            "preset_id": "music_bs2b",
            "bypass_mode": "off",  # "off" | "unity" | "loudness_match"
            "autoeq_profile_id": "xm2_bt_harman",
            "autoeq_intensity_pct": 100.0,
            "user_eq_bands": [
                {"id": "ueq_1", "enabled": True, "ftype": "LSC", "freq_hz": 85.0, "gain_db": 0.0, "q": 0.70},
                {"id": "ueq_2", "enabled": True, "ftype": "PK", "freq_hz": 250.0, "gain_db": 0.0, "q": 1.20},
                {"id": "ueq_3", "enabled": True, "ftype": "PK", "freq_hz": 1000.0, "gain_db": 0.0, "q": 1.20},
                {"id": "ueq_4", "enabled": True, "ftype": "PK", "freq_hz": 3800.0, "gain_db": 0.0, "q": 1.40},
                {"id": "ueq_5", "enabled": True, "ftype": "HSC", "freq_hz": 9500.0, "gain_db": 0.0, "q": 0.70},
            ],
            "auto_headroom": True,
            "loudness_compensate": True,
            "auto_makeup_db": 0.0,
            "manual_preamp_db": 0.0,
            "computed_headroom_db": -4.8,
            "applied_preamp_db": -4.8,
            "ab_match_offset_db": 0.0,
            "post_makeup_db": 0.0,
            "loudness_enabled": False,
            "loudness_phon": 65.0,
            "limiter_enabled": True,
            "limiter_ceiling_db": -0.3,
            "limiter_release_ms": 80.0,
            "spatial_engine": "bs2b",  # "direct" | "bs2b" | "parametric" | "hrir"
            "hrir_profile_id": self.hrir_lib.default_profile_id(),
            "bs2b_fcut_hz": 700.0,
            "bs2b_feed_db": 4.5,
            "stereo_width": 1.0,
            "itd_scale": 1.0,
            "head_shadow_db": 6.5,
            "distance_m": 1.6,
            "room_enabled": False,
            "room_mix": 0.0,
            "room_size_ms": 18.0,
            "room_damping": 0.45,
            "upmix_mode": "off",  # "off" | "smart" | "force"
            "upmix_amount": 0.0,
            "upmix_center_gain": 0.75,
            "upmix_surround_gain": 0.80,
            "upmix_rear_delay_ms": 12.0,
            "upmix_lfe_cutoff_hz": 120.0,
            "upmix_lfe_gain": 0.75,
            "channels": {
                ch: {"gain_db": 0.0, "mute": False, "solo": False}
                for ch in CHANNEL_NAMES
            },
            "test_signal_mode": "off",  # "off" | "pink" | "tone"
            "test_target_channel": "FL",
            "test_gain_db": -16.0,
            "telemetry_enabled": True,
        }

    def close(self) -> None:
        try:
            self._mmap.close()
        except Exception:
            pass
        try:
            os.close(self._fd)
        except Exception:
            pass

    def get_sample_rate(self) -> int:
        sr = int(self.shm.engine_sample_rate)
        return sr if 8000 <= sr <= 384000 else 48000

    def sync_sample_rate_if_changed(self) -> bool:
        sr = self.get_sample_rate()
        if sr != self._cached_sample_rate:
            self._cached_sample_rate = sr
            self.apply_state(force_hrir=True)
            return True
        return False

    def set_telemetry_enabled(self, enabled: bool) -> None:
        self.state["telemetry_enabled"] = bool(enabled)
        self.shm.telemetry_enabled = 1 if enabled else 0

    def update_state(self, patch: Dict) -> Dict:
        """Apply partial dict patch cleanly and push to real-time SHM."""
        hrir_dirty = False
        for k, v in patch.items():
            if k == "channels" and isinstance(v, dict):
                for ch_name, ch_val in v.items():
                    if ch_name in self.state["channels"] and isinstance(ch_val, dict):
                        self.state["channels"][ch_name].update(ch_val)
            elif k == "user_eq_bands" and isinstance(v, list):
                cleaned = []
                for idx, raw_b in enumerate(v[:12]):
                    cleaned.append(FilterBand.from_dict(raw_b, fallback_id=f"ueq_{idx+1}").to_dict())
                self.state["user_eq_bands"] = cleaned
            elif k in self.state:
                if k in ("hrir_profile_id", "stereo_width", "distance_m") and self.state[k] != v:
                    if self.state.get("spatial_engine") == "hrir" or k == "hrir_profile_id":
                        hrir_dirty = True
                self.state[k] = v

        self.apply_state(force_hrir=hrir_dirty)
        return self.get_public_state()

    def apply_state(self, force_hrir: bool = False) -> None:
        sr = self.get_sample_rate()
        self._cached_sample_rate = sr

        autoeq_prof = self.autoeq_lib.get(self.state["autoeq_profile_id"])
        user_bands = [
            FilterBand.from_dict(b, fallback_id=f"ueq_{i}")
            for i, b in enumerate(self.state["user_eq_bands"])
        ]

        coeffs, active_bands = build_combined_biquads(
            autoeq_bands=autoeq_prof.bands,
            autoeq_intensity_pct=float(self.state["autoeq_intensity_pct"]),
            user_bands=user_bands,
            loudness_enabled=bool(self.state["loudness_enabled"]),
            loudness_phon=float(self.state["loudness_phon"]),
            sample_rate=sr,
        )

        exact_headroom_db = compute_exact_headroom_db(coeffs, sr, safety_margin_db=0.3)
        self.state["computed_headroom_db"] = exact_headroom_db

        manual_trim = float(np.clip(float(self.state["manual_preamp_db"]), -24.0, 12.0))
        if self.state["auto_headroom"]:
            applied_preamp_db = exact_headroom_db + manual_trim
        else:
            applied_preamp_db = manual_trim
        applied_preamp_db = float(np.clip(applied_preamp_db, -30.0, 12.0))
        self.state["applied_preamp_db"] = round(applied_preamp_db, 2)

        makeup_db = float(np.clip(float(self.state["post_makeup_db"]), -12.0, 12.0))
        raw_insertion_db = compute_ab_loudness_match_db(coeffs, applied_preamp_db, sr)
        if self.state.get("loudness_compensate", True) and self.state.get("limiter_enabled", True):
            auto_makeup_db = float(np.clip(-raw_insertion_db, 0.0, 5.5))
        else:
            auto_makeup_db = 0.0
        self.state["auto_makeup_db"] = round(auto_makeup_db, 2)
        total_makeup_db = makeup_db + auto_makeup_db

        match_offset_db = compute_ab_loudness_match_db(coeffs, applied_preamp_db + total_makeup_db, sr)
        self.state["ab_match_offset_db"] = match_offset_db

        # Update HRIR bank if requested or if SOFA parameters changed
        hrir_key = (
            self.state["hrir_profile_id"],
            sr,
            round(float(self.state["stereo_width"]), 2),
            round(float(self.state["distance_m"]), 2),
        )
        if force_hrir or self._cached_hrir_key != hrir_key:
            taps, length, meta = self.hrir_lib.load_taps(
                self.state["hrir_profile_id"],
                sample_rate=sr,
                width=float(self.state["stereo_width"]),
                distance_m=float(self.state["distance_m"]),
            )
            self.state["hrir_profile_id"] = meta.id
            next_bank = 1 - (int(self.shm.active_hrir_bank) & 1)
            self.shm.hrir_length[next_bank] = int(length)
            # Zero and copy fast into ctypes buffer
            dst_arr = np.ctypeslib.as_array(self.shm.hrir_taps[next_bank])
            dst_arr.fill(0.0)
            dst_arr[:, :, :length] = taps[:, :, :length]
            self.shm.active_hrir_bank = next_bank
            self.shm.hrir_generation += 1
            self._cached_hrir_key = hrir_key

        # Write parameters to inactive double-buffered SHM slot, then atomically flip slot & generation
        next_slot = 1 - (int(self.shm.active_param_slot) & 1)
        p = self.shm.params[next_slot]

        bypass_map = {"off": 0, "unity": 1, "loudness_match": 2}
        eng_map = {"direct": 0, "bs2b": 1, "parametric": 2, "hrir": 3}
        upmix_map = {"off": 0, "smart": 1, "force": 2}
        test_map = {"off": 0, "pink": 1, "tone": 2}

        p.bypass_mode = bypass_map.get(str(self.state["bypass_mode"]), 0)
        p.bypass_match_gain_lin = db_to_lin(match_offset_db)
        p.master_preamp_lin = db_to_lin(applied_preamp_db)
        p.post_makeup_lin = db_to_lin(total_makeup_db)

        p.spatial_engine = eng_map.get(str(self.state["spatial_engine"]), 2)
        p.bs2b_fcut_hz = float(self.state["bs2b_fcut_hz"])
        p.bs2b_feed_db = float(self.state["bs2b_feed_db"])

        p.stereo_width = float(self.state["stereo_width"])
        p.itd_scale = float(self.state["itd_scale"])
        p.head_shadow_db = float(self.state["head_shadow_db"])
        p.distance_m = float(self.state["distance_m"])

        p.room_enabled = 1 if self.state["room_enabled"] else 0
        p.room_mix = float(self.state["room_mix"])
        p.room_size_ms = float(self.state["room_size_ms"])
        p.room_damping = float(self.state["room_damping"])

        p.upmix_mode = upmix_map.get(str(self.state["upmix_mode"]), 1)
        p.upmix_amount = float(self.state["upmix_amount"])
        p.upmix_center_gain = float(self.state["upmix_center_gain"])
        p.upmix_surround_gain = float(self.state["upmix_surround_gain"])
        p.upmix_rear_delay_ms = float(self.state["upmix_rear_delay_ms"])
        p.upmix_lfe_cutoff_hz = float(self.state["upmix_lfe_cutoff_hz"])
        p.upmix_lfe_gain = float(self.state["upmix_lfe_gain"])

        solo_mask = 0
        for idx, ch_name in enumerate(CHANNEL_NAMES):
            ch_cfg = self.state["channels"][ch_name]
            p.ch_gain_lin[idx] = db_to_lin(float(ch_cfg["gain_db"]))
            p.ch_mute[idx] = 1 if ch_cfg["mute"] else 0
            if ch_cfg.get("solo"):
                solo_mask |= (1 << idx)
        p.ch_solo_mask = solo_mask

        p.test_signal_mode = test_map.get(str(self.state["test_signal_mode"]), 0)
        tgt_ch = str(self.state["test_target_channel"]).upper()
        p.test_target_channel = CHANNEL_NAMES.index(tgt_ch) if tgt_ch in CHANNEL_NAMES else 0
        p.test_gain_lin = db_to_lin(float(self.state["test_gain_db"]))

        p.limiter_enabled = 1 if self.state["limiter_enabled"] else 0
        p.limiter_ceiling_lin = db_to_lin(float(self.state["limiter_ceiling_db"]))
        p.limiter_release_ms = float(self.state["limiter_release_ms"])

        p.num_active_biquads = len(coeffs)
        for idx in range(MAX_BIQUADS):
            if idx < len(coeffs):
                b0, b1, b2, a1, a2, en = coeffs[idx]
                p.biquads[idx].b0 = b0
                p.biquads[idx].b1 = b1
                p.biquads[idx].b2 = b2
                p.biquads[idx].a1 = a1
                p.biquads[idx].a2 = a2
                p.biquads[idx].enabled = 1 if en else 0
            else:
                p.biquads[idx].enabled = 0

        self.shm.telemetry_enabled = 1 if self.state["telemetry_enabled"] else 0
        self.shm.active_param_slot = next_slot
        self.shm.param_generation += 1

    def get_eq_curves(self, num_points: int = 160) -> Dict:
        """Compute AutoEq curve, User PEQ curve, and Total Resultant curve for display."""
        sr = self.get_sample_rate()
        freqs = np.geomspace(20.0, 20000.0, num_points)
        autoeq_prof = self.autoeq_lib.get(self.state["autoeq_profile_id"])
        scale = float(self.state["autoeq_intensity_pct"]) / 100.0

        aeq_coeffs, _ = build_combined_biquads(autoeq_prof.bands, self.state["autoeq_intensity_pct"], [], False, 83.0, sr)
        user_bands = [FilterBand.from_dict(b) for b in self.state["user_eq_bands"]]
        usr_coeffs, _ = build_combined_biquads([], 0.0, user_bands, False, 83.0, sr)
        tot_coeffs, _ = build_combined_biquads(
            autoeq_prof.bands,
            self.state["autoeq_intensity_pct"],
            user_bands,
            bool(self.state["loudness_enabled"]),
            float(self.state["loudness_phon"]),
            sr,
        )

        aeq_db = evaluate_biquads_db(aeq_coeffs, freqs, sr, preamp_db=0.0)
        usr_db = evaluate_biquads_db(usr_coeffs, freqs, sr, preamp_db=0.0)
        tot_db = evaluate_biquads_db(tot_coeffs, freqs, sr, preamp_db=0.0)

        return {
            "freqs_hz": [round(float(x), 1) for x in freqs],
            "autoeq_db": [round(float(x), 2) for x in aeq_db],
            "user_db": [round(float(x), 2) for x in usr_db],
            "total_db": [round(float(x), 2) for x in tot_db],
        }

    def get_public_state(self) -> Dict:
        return {
            **self.state,
            "sample_rate": self.get_sample_rate(),
            "eq_curves": self.get_eq_curves(),
        }

    def _ensure_fft_bins(self, sr: int) -> None:
        if self._fft_sr == sr and self._bin_masks:
            return
        self._fft_sr = sr
        freqs = np.fft.rfftfreq(self._fft_n, d=1.0 / float(sr))
        masks: List[np.ndarray] = []
        for i in range(128):
            f_lo = self._bin_edges_hz[i]
            f_hi = self._bin_edges_hz[i + 1]
            idx = np.where((freqs >= f_lo) & (freqs <= f_hi))[0]
            if len(idx) == 0:
                nearest = int(np.argmin(np.abs(freqs - 0.5 * (f_lo + f_hi))))
                idx = np.array([nearest], dtype=np.int64)
            masks.append(idx)
        self._bin_masks = masks

    def _read_ring_fft(self, ring_arr_l, ring_arr_r, w_idx: int, sr: int) -> List[float]:
        n = self._fft_n
        l_buf = np.ctypeslib.as_array(ring_arr_l)
        r_buf = np.ctypeslib.as_array(ring_arr_r)
        start = (w_idx - n) & (RING_SIZE - 1)
        if start + n <= RING_SIZE:
            mono = 0.5 * (l_buf[start : start + n] + r_buf[start : start + n])
        else:
            tail = RING_SIZE - start
            mono = 0.5 * (
                np.concatenate((l_buf[start:], l_buf[: n - tail]))
                + np.concatenate((r_buf[start:], r_buf[: n - tail]))
            )
        if float(np.max(np.abs(mono))) < 1e-7:
            return [-96.0] * 128

        spec = np.abs(np.fft.rfft(mono * self._hann)) / self._hann_norm
        self._ensure_fft_bins(sr)
        out = []
        for idx in self._bin_masks:
            pk = float(np.max(spec[idx]))
            db = -96.0 if pk < 1e-5 else max(-96.0, min(6.0, 20.0 * math.log10(pk)))
            out.append(round(db, 1))
        return out

    def read_telemetry(self) -> Dict:
        sr = self.get_sample_rate()
        tel_on = bool(self.shm.telemetry_enabled)
        in_rms = {
            ch: round(lin_to_db(float(self.shm.in_ch_rms[i])), 1)
            for i, ch in enumerate(CHANNEL_NAMES)
        }
        in_peak = {
            ch: round(lin_to_db(float(self.shm.in_ch_peak[i])), 1)
            for i, ch in enumerate(CHANNEL_NAMES)
        }
        res = {
            "telemetry_enabled": tel_on,
            "sample_rate": sr,
            "heartbeat": int(self.shm.heartbeat_counter),
            "clip_count": int(self.shm.xrun_or_clip_count),
            "discrete_surround": bool(self.shm.discrete_surround_detected),
            "in_ch_rms_db": in_rms,
            "in_ch_peak_db": in_peak,
            "out_rms_l_db": round(lin_to_db(float(self.shm.out_rms_l)), 1),
            "out_rms_r_db": round(lin_to_db(float(self.shm.out_rms_r)), 1),
            "out_peak_l_db": round(lin_to_db(float(self.shm.out_peak_l)), 1),
            "out_peak_r_db": round(lin_to_db(float(self.shm.out_peak_r)), 1),
            "out_true_peak_l_db": round(lin_to_db(float(self.shm.out_true_peak_l)), 1),
            "out_true_peak_r_db": round(lin_to_db(float(self.shm.out_true_peak_r)), 1),
            "limiter_gr_db": round(float(self.shm.limiter_gr_db), 2),
        }
        if tel_on:
            w_idx = int(self.shm.ring_write_idx)
            res["pre_fft_db"] = self._read_ring_fft(self.shm.pre_ring_l, self.shm.pre_ring_r, w_idx, sr)
            res["post_fft_db"] = self._read_ring_fft(self.shm.post_ring_l, self.shm.post_ring_r, w_idx, sr)
        else:
            res["pre_fft_db"] = []
            res["post_fft_db"] = []
        return res
