import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ChannelName, DspState, PresetItem } from '../src/types.ts';
import { isPresetModified } from '../src/utils/presetDiff.ts';

const CHANNELS: ChannelName[] = ['FL', 'FR', 'FC', 'LFE', 'RL', 'RR', 'SL', 'SR'];

function makeChannels() {
  return Object.fromEntries(
    CHANNELS.map((ch) => [ch, { gain_db: 0, mute: false, solo: false }])
  ) as DspState['channels'];
}

function makeDsp(): DspState {
  return {
    preset_id: 'music_bs2b',
    bypass_mode: 'off',
    autoeq_profile_id: 'xm2_bt_harman',
    autoeq_intensity_pct: 100,
    user_eq_bands: [
      { id: 'ueq_1', enabled: true, ftype: 'LSC', freq_hz: 85, gain_db: 0, q: 0.7 },
      { id: 'ueq_2', enabled: true, ftype: 'PK', freq_hz: 250, gain_db: 0, q: 1.2 },
    ],
    auto_headroom: true,
    loudness_compensate: true,
    auto_makeup_db: 0,
    manual_preamp_db: 0,
    computed_headroom_db: -4.8,
    applied_preamp_db: -4.8,
    ab_match_offset_db: 0,
    post_makeup_db: 0,
    loudness_enabled: false,
    loudness_phon: 65,
    limiter_enabled: true,
    limiter_ceiling_db: -0.3,
    limiter_release_ms: 80,
    spatial_engine: 'bs2b',
    hrir_profile_id: 'sofa_mit_kemar',
    bs2b_fcut_hz: 700,
    bs2b_feed_db: 4.5,
    stereo_width: 1.0,
    itd_scale: 1.0,
    head_shadow_db: 6.5,
    distance_m: 1.6,
    room_enabled: false,
    room_mix: 0,
    room_size_ms: 18,
    room_damping: 0.45,
    upmix_mode: 'off',
    upmix_amount: 0,
    upmix_center_gain: 0.75,
    upmix_surround_gain: 0.8,
    upmix_rear_delay_ms: 12,
    upmix_lfe_cutoff_hz: 120,
    upmix_lfe_gain: 0.75,
    channels: makeChannels(),
    test_signal_mode: 'off',
    test_target_channel: 'FL',
    test_gain_db: -16,
    telemetry_enabled: true,
    sample_rate: 48000,
    eq_curves: { freqs_hz: [], autoeq_db: [], user_db: [], total_db: [] },
  };
}

function makePreset(): PresetItem {
  return {
    id: 'music_bs2b',
    name: 'Musique BS2B',
    category: 'Musique',
    description: 'Crossfeed naturel',
    builtin: true,
    params: {
      bypass_mode: 'off',
      spatial_engine: 'bs2b',
      bs2b_fcut_hz: 700,
      bs2b_feed_db: 4.5,
      stereo_width: 1.0,
      room_enabled: false,
      limiter_enabled: true,
      limiter_ceiling_db: -0.3,
      user_eq_bands: [
        { id: 'ueq_1', enabled: true, ftype: 'LSC', freq_hz: 85, gain_db: 0, q: 0.7 },
        { id: 'ueq_2', enabled: true, ftype: 'PK', freq_hz: 250, gain_db: 0, q: 1.2 },
      ],
      channels: makeChannels(),
    },
  };
}

describe('isPresetModified', () => {
  it('returns false when DSP matches preset within tolerances', () => {
    const dsp = makeDsp();
    const preset = makePreset();
    assert.equal(isPresetModified(dsp, preset), false);

    // Floating tolerance + transient fields like sample_rate / bypass A/B should not trigger modified
    dsp.sample_rate = 96000;
    dsp.telemetry_enabled = false;
    dsp.bypass_mode = 'loudness_match';
    dsp.bs2b_feed_db = 4.51;
    assert.equal(isPresetModified(dsp, preset), false);
  });

  it('detects changes in EQ bands, channels, or spatial params', () => {
    const preset = makePreset();

    const dspGain = makeDsp();
    dspGain.user_eq_bands[0].gain_db = 2.0;
    assert.equal(isPresetModified(dspGain, preset), true);

    const dspChannel = makeDsp();
    dspChannel.channels.FC.mute = true;
    assert.equal(isPresetModified(dspChannel, preset), true);

    const dspEngine = makeDsp();
    dspEngine.spatial_engine = 'hrir';
    assert.equal(isPresetModified(dspEngine, preset), true);
  });

  it('tracks bypass_mode properly when active preset is the Bypass preset', () => {
    const bypassPreset: PresetItem = {
      id: 'bypass',
      name: 'Bypass',
      category: 'Référence',
      description: 'Bypass',
      builtin: true,
      params: { bypass_mode: 'loudness_match' },
    };
    const dsp = makeDsp();
    dsp.preset_id = 'bypass';
    dsp.bypass_mode = 'loudness_match';
    assert.equal(isPresetModified(dsp, bypassPreset), false);

    dsp.bypass_mode = 'off';
    assert.equal(isPresetModified(dsp, bypassPreset), true);
  });
});
