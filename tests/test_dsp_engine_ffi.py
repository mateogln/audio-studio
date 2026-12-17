from __future__ import annotations

import ctypes
import os
from pathlib import Path

import numpy as np

from backend.config import DSP_SO_PATH, SYSTEM_SOFA_MIT_KEMAR
from backend.shm_bridge import DspBridge, verify_dsp_shm_abi


class LADSPA_PortRangeHint(ctypes.Structure):
    _fields_ = [("HintDescriptor", ctypes.c_int), ("LowerBound", ctypes.c_float), ("UpperBound", ctypes.c_float)]


class LADSPA_Descriptor(ctypes.Structure):
    pass


LADSPA_Descriptor._fields_ = [
    ("UniqueID", ctypes.c_ulong),
    ("Label", ctypes.c_char_p),
    ("Properties", ctypes.c_int),
    ("Name", ctypes.c_char_p),
    ("Maker", ctypes.c_char_p),
    ("Copyright", ctypes.c_char_p),
    ("PortCount", ctypes.c_ulong),
    ("PortDescriptors", ctypes.POINTER(ctypes.c_int)),
    ("PortNames", ctypes.POINTER(ctypes.c_char_p)),
    ("PortRangeHints", ctypes.POINTER(LADSPA_PortRangeHint)),
    ("ImplementationData", ctypes.c_void_p),
    ("instantiate", ctypes.CFUNCTYPE(ctypes.c_void_p, ctypes.POINTER(LADSPA_Descriptor), ctypes.c_ulong)),
    ("connect_port", ctypes.CFUNCTYPE(None, ctypes.c_void_p, ctypes.c_ulong, ctypes.POINTER(ctypes.c_float))),
    ("activate", ctypes.CFUNCTYPE(None, ctypes.c_void_p)),
    ("run", ctypes.CFUNCTYPE(None, ctypes.c_void_p, ctypes.c_ulong)),
    ("run_adding", ctypes.c_void_p),
    ("set_run_adding_gain", ctypes.c_void_p),
    ("deactivate", ctypes.CFUNCTYPE(None, ctypes.c_void_p)),
    ("cleanup", ctypes.CFUNCTYPE(None, ctypes.c_void_p)),
]


def _make_dsp_harness(tmp_path: Path):
    shm_file = tmp_path / "test_dsp.shm"
    os.environ["XM2_SHM_PATH"] = str(shm_file)
    bridge = DspBridge(shm_path=shm_file)

    lib = ctypes.CDLL(str(DSP_SO_PATH))
    lib.ladspa_descriptor.argtypes = [ctypes.c_ulong]
    lib.ladspa_descriptor.restype = ctypes.POINTER(LADSPA_Descriptor)

    desc_ptr = lib.ladspa_descriptor(0)
    assert desc_ptr
    desc = desc_ptr.contents
    assert desc.Label == b"xm2_spatial_master"
    assert desc.PortCount == 10

    inst = desc.instantiate(desc_ptr, 48000)
    assert inst
    desc.activate(inst)
    return bridge, desc, inst


def _run_block(desc: LADSPA_Descriptor, inst, inputs_8ch: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    n = inputs_8ch.shape[1]
    bufs = [np.ascontiguousarray(inputs_8ch[c], dtype=np.float32) for c in range(8)]
    out_l = np.zeros(n, dtype=np.float32)
    out_r = np.zeros(n, dtype=np.float32)

    for c in range(8):
        desc.connect_port(inst, c, bufs[c].ctypes.data_as(ctypes.POINTER(ctypes.c_float)))
    desc.connect_port(inst, 8, out_l.ctypes.data_as(ctypes.POINTER(ctypes.c_float)))
    desc.connect_port(inst, 9, out_r.ctypes.data_as(ctypes.POINTER(ctypes.c_float)))
    desc.run(inst, n)
    return out_l, out_r


def test_shm_abi_exact_match():
    c_sz, py_sz = verify_dsp_shm_abi()
    assert c_sz == py_sz


def test_unity_bypass_and_brickwall_true_peak_limiter(tmp_path: Path):
    bridge, desc, inst = _make_dsp_harness(tmp_path)
    try:
        # 1. Unity bypass passes 1 kHz stereo sine wave cleanly after 15ms smoother settles
        bridge.update_state({"bypass_mode": "unity", "limiter_enabled": False})
        t = np.arange(8192, dtype=np.float32) / 48000.0
        sig = 0.25 * np.sin(2.0 * np.pi * 1000.0 * t).astype(np.float32)
        in_8 = np.zeros((8, 8192), dtype=np.float32)
        in_8[0] = sig
        in_8[1] = -sig
        out_l, out_r = _run_block(desc, inst, in_8)
        assert np.all(np.isfinite(out_l)) and np.all(np.isfinite(out_r))
        assert np.max(np.abs(out_l[-1024:] - sig[-1024:])) < 1e-4
        assert np.max(np.abs(out_r[-1024:] - (-sig[-1024:]))) < 1e-4

        # 2. Brickwall True-Peak Limiter strictly clamps +9 dBFS burst below -0.3 dBTP (0.96605)
        bridge.update_state({
            "bypass_mode": "off",
            "spatial_engine": "direct",
            "upmix_mode": "off",
            "autoeq_profile_id": "flat_reference",
            "limiter_enabled": True,
            "limiter_ceiling_db": -0.3,
        })
        loud_8 = np.zeros((8, 8192), dtype=np.float32)
        loud_8[0] = 2.8 * np.sin(2.0 * np.pi * 440.0 * t).astype(np.float32)
        loud_8[1] = 2.8 * np.sin(2.0 * np.pi * 440.0 * t).astype(np.float32)
        out_l2, out_r2 = _run_block(desc, inst, loud_8)
        assert np.all(np.isfinite(out_l2)) and np.all(np.isfinite(out_r2))
        ceiling_lin = 10.0 ** (-0.3 / 20.0)
        assert float(np.max(np.abs(out_l2))) <= ceiling_lin + 1e-4
        assert float(np.max(np.abs(out_r2))) <= ceiling_lin + 1e-4
        assert bridge.shm.limiter_gr_db < -3.0
    finally:
        desc.deactivate(inst)
        desc.cleanup(inst)
        bridge.close()


def test_mit_kemar_sofa_convolution_and_localization(tmp_path: Path):
    if not SYSTEM_SOFA_MIT_KEMAR.is_file():
        return
    bridge, desc, inst = _make_dsp_harness(tmp_path)
    try:
        bridge.update_state({
            "bypass_mode": "off",
            "spatial_engine": "hrir",
            "hrir_profile_id": "sofa_mit_kemar",
            "upmix_mode": "off",
            "room_enabled": False,
            "autoeq_profile_id": "flat_reference",
            "limiter_enabled": True,
        })
        assert 558 <= bridge.shm.hrir_length[bridge.shm.active_hrir_bank] <= 2048

        # Feed pure Front-Left (FL) pink/sine signal -> Left ear RMS must strongly dominate Right ear!
        t = np.arange(4096, dtype=np.float32) / 48000.0
        sig = (0.3 * np.sin(2.0 * np.pi * 1200.0 * t) + 0.15 * np.sin(2.0 * np.pi * 3200.0 * t)).astype(np.float32)
        in_8 = np.zeros((8, 4096), dtype=np.float32)
        in_8[0] = sig  # FL only
        out_l, out_r = _run_block(desc, inst, in_8)
        rms_l = float(np.sqrt(np.mean(out_l[1024:] ** 2)))
        rms_r = float(np.sqrt(np.mean(out_r[1024:] ** 2)))
        assert rms_l > 0.05
        assert rms_l > 1.6 * rms_r
    finally:
        desc.deactivate(inst)
        desc.cleanup(inst)
        bridge.close()


def test_smart_upmixer_and_test_generator(tmp_path: Path):
    bridge, desc, inst = _make_dsp_harness(tmp_path)
    try:
        # Pink noise calibration on FR channel -> Right ear dominates
        bridge.update_state({
            "bypass_mode": "off",
            "spatial_engine": "parametric",
            "upmix_mode": "off",
            "room_enabled": False,
            "autoeq_profile_id": "flat_reference",
            "test_signal_mode": "pink",
            "test_target_channel": "FR",
            "test_gain_db": -12.0,
        })
        zeros = np.zeros((8, 4096), dtype=np.float32)
        out_l, out_r = _run_block(desc, inst, zeros)
        rms_l = float(np.sqrt(np.mean(out_l[1024:] ** 2)))
        rms_r = float(np.sqrt(np.mean(out_r[1024:] ** 2)))
        assert rms_r > 0.02
        assert rms_r > 1.35 * rms_l

        # Side Right (SR) should show even stronger ILD separation
        bridge.update_state({"test_target_channel": "SR"})
        out_sr_l, out_sr_r = _run_block(desc, inst, zeros)
        rms_sr_l = float(np.sqrt(np.mean(out_sr_l[1024:] ** 2)))
        rms_sr_r = float(np.sqrt(np.mean(out_sr_r[1024:] ** 2)))
        assert rms_sr_r > 1.7 * rms_sr_l

        # Discrete surround detector flag asserts when FC/SL carry signal
        bridge.update_state({"test_signal_mode": "off", "upmix_mode": "smart", "upmix_amount": 0.8})
        in_51 = np.zeros((8, 2048), dtype=np.float32)
        t = np.arange(2048, dtype=np.float32) / 48000.0
        in_51[2] = 0.25 * np.sin(2.0 * np.pi * 500.0 * t).astype(np.float32)  # FC
        _run_block(desc, inst, in_51)
        assert bridge.shm.discrete_surround_detected == 1
    finally:
        desc.deactivate(inst)
        desc.cleanup(inst)
        bridge.close()
