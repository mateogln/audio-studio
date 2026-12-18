import type { ChannelName, DspState, FilterBand, PresetItem } from '../types';

const TRANSIENT_KEYS = new Set<string>([
  'preset_id',
  'computed_headroom_db',
  'applied_preamp_db',
  'auto_makeup_db',
  'ab_match_offset_db',
  'sample_rate',
  'eq_curves',
  'telemetry_enabled',
  'test_signal_mode',
  'test_target_channel',
  'test_gain_db',
]);

function bandsEqual(a: FilterBand[], b: FilterBand[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ba = a[i];
    const bb = b[i];
    if (
      ba.enabled !== bb.enabled ||
      ba.ftype !== bb.ftype ||
      Math.abs(ba.freq_hz - bb.freq_hz) > 0.5 ||
      Math.abs(ba.gain_db - bb.gain_db) > 0.02 ||
      Math.abs(ba.q - bb.q) > 0.02
    ) {
      return false;
    }
  }
  return true;
}

export function isPresetModified(
  dsp: DspState,
  preset: PresetItem | undefined
): boolean {
  if (!preset || !preset.params) return false;

  const params = preset.params as Record<string, unknown>;
  for (const [key, expected] of Object.entries(params)) {
    if (expected === undefined || TRANSIENT_KEYS.has(key)) continue;

    // Toggling A/B comparison should not mark an active preset as edited
    if (key === 'bypass_mode' && preset.id !== 'bypass') continue;

    if (key === 'user_eq_bands' && Array.isArray(expected)) {
      if (!bandsEqual(dsp.user_eq_bands, expected as FilterBand[])) return true;
      continue;
    }

    if (key === 'channels' && typeof expected === 'object' && expected !== null) {
      const expCh = expected as Partial<DspState['channels']>;
      for (const chName of Object.keys(expCh) as ChannelName[]) {
        const ec = expCh[chName];
        const dc = dsp.channels[chName];
        if (!ec || !dc) continue;
        if (
          ec.mute !== dc.mute ||
          ec.solo !== dc.solo ||
          Math.abs(ec.gain_db - dc.gain_db) > 0.02
        ) {
          return true;
        }
      }
      continue;
    }

    const actual = (dsp as unknown as Record<string, unknown>)[key];
    if (typeof expected === 'number' && typeof actual === 'number') {
      if (Math.abs(expected - actual) > 0.02) return true;
    } else if (expected !== actual) {
      return true;
    }
  }

  return false;
}
