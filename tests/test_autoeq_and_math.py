from __future__ import annotations

import math
import numpy as np

from backend.autoeq import AutoEqLibrary, export_parametric_eq_txt, parse_parametric_eq_txt
from backend.biquad_math import (
    FilterBand,
    build_combined_biquads,
    compute_ab_loudness_match_db,
    compute_exact_headroom_db,
    compute_rbj_biquad,
    evaluate_biquads_db,
)


def test_parse_parametric_eq_rtings_and_bw_oct():
    raw = """
# Sample AutoEq
Preamp: -6.2 dB
Filter 1: ON LSC Fc 105 Hz Gain -2.8 dB Q 0.70
Filter 2: ON PK Fc 165 Hz Gain -5.2 dB Q 0.68
Filter 3: OFF PK Fc 510 Hz Gain 1.8 dB Q 1.35
Filter 4: ON PK Fc 3200 Hz Gain 5.4 dB BW Oct 0.75
Filter 5: ON HSC Fc 10000 Hz Gain 2.0 dB Q 0.70
"""
    preamp, bands = parse_parametric_eq_txt(raw)
    assert math.isclose(preamp, -6.2, abs_tol=1e-6)
    assert len(bands) == 5
    assert bands[0].ftype == "LSC" and bands[0].enabled is True
    assert bands[2].enabled is False
    # BW Oct = 0.75 -> Q = sqrt(2^0.75) / (2^0.75 - 1) ~ 1.9019
    expected_q = math.sqrt(2.0 ** 0.75) / ((2.0 ** 0.75) - 1.0)
    assert math.isclose(bands[3].q, expected_q, abs_tol=1e-3)

    exported = export_parametric_eq_txt(preamp, bands)
    preamp2, bands2 = parse_parametric_eq_txt(exported)
    assert math.isclose(preamp2, preamp, abs_tol=0.1)
    assert len(bands2) == 5


def test_builtin_autoeq_profiles_present():
    lib = AutoEqLibrary()
    for pid in (
        "xm2_bt_harman",
        "xm2_bt_rtings",
        "xm2_wired_anc_on",
        "xm2_wired_passive",
        "jabra_elite_5",
        "flat_reference",
    ):
        prof = lib.get(pid)
        assert prof.id == pid
    # Passive wired profile must differ significantly from ANC ON
    anc = lib.get("xm2_wired_anc_on")
    pas = lib.get("xm2_wired_passive")
    assert len(pas.bands) >= 6
    assert abs(pas.bands[1].gain_db - anc.bands[1].gain_db) > 1.5


def test_rbj_biquad_response_and_exact_headroom():
    sr = 48000.0
    # +6 dB peaking filter at 1 kHz + +4 dB high-shelf at 8 kHz
    b1 = compute_rbj_biquad("PK", 1000.0, 6.0, 1.4, sr)
    b2 = compute_rbj_biquad("HSC", 8000.0, 4.0, 0.7, sr)
    freqs = np.array([20.0, 1000.0, 18000.0])
    resp = evaluate_biquads_db([b1], freqs, sr)
    assert math.isclose(resp[1], 6.0, abs_tol=0.05)
    assert abs(resp[0]) < 0.05

    headroom = compute_exact_headroom_db([b1, b2], sr, safety_margin_db=0.4)
    assert headroom <= -6.4
    dense = np.geomspace(15.0, 21500.0, 512)
    safe_resp = evaluate_biquads_db([b1, b2], dense, sr, preamp_db=headroom)
    assert float(np.max(safe_resp)) <= -0.35


def test_autoeq_intensity_scaling_and_loudness_match():
    lib = AutoEqLibrary()
    harman = lib.get("xm2_bt_harman")
    freqs = np.geomspace(20.0, 20000.0, 256)

    c0, _ = build_combined_biquads(harman.bands, 0.0, [], False, 83.0, 48000.0)
    c50, _ = build_combined_biquads(harman.bands, 50.0, [], False, 83.0, 48000.0)
    c100, _ = build_combined_biquads(harman.bands, 100.0, [], True, 60.0, 48000.0)

    r0 = evaluate_biquads_db(c0, freqs, 48000.0)
    r50 = evaluate_biquads_db(c50, freqs, 48000.0)
    r100 = evaluate_biquads_db(c100, freqs, 48000.0)

    assert np.max(np.abs(r0)) < 1e-6
    assert np.max(np.abs(r50)) > 1.0
    assert r100[0] > r50[0]  # ISO loudness boosts sub-bass at 60 Phon

    preamp = compute_exact_headroom_db(c100, 48000.0)
    match_db = compute_ab_loudness_match_db(c100, preamp, 48000.0)
    assert -18.0 <= match_db <= 6.0
