export type EqDbRange = 3 | 6 | 12 | 24;

export const EQ_DB_RANGES: EqDbRange[] = [3, 6, 12, 24];

export const MIN_FREQ_HZ = 20;
export const MAX_FREQ_HZ = 20000;
export const LOG_MIN_FREQ = Math.log10(MIN_FREQ_HZ);
export const LOG_MAX_FREQ = Math.log10(MAX_FREQ_HZ);

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function freqToX(freqHz: number, width: number): number {
  const clamped = Math.min(MAX_FREQ_HZ, Math.max(MIN_FREQ_HZ, freqHz));
  const norm = (Math.log10(clamped) - LOG_MIN_FREQ) / (LOG_MAX_FREQ - LOG_MIN_FREQ);
  return norm * width;
}

export function xToFreq(x: number, width: number): number {
  if (width <= 0) return MIN_FREQ_HZ;
  const norm = Math.min(1, Math.max(0, x / width));
  return Math.pow(10, LOG_MIN_FREQ + norm * (LOG_MAX_FREQ - LOG_MIN_FREQ));
}

export function dbToY(
  db: number,
  height: number,
  rangeDb: EqDbRange = 12,
  clamp = true
): number {
  const val = clamp ? Math.min(rangeDb, Math.max(-rangeDb, db)) : db;
  const norm = (rangeDb - val) / (2 * rangeDb);
  return norm * height;
}

export function yToDb(y: number, height: number, rangeDb: EqDbRange = 12): number {
  if (height <= 0) return 0;
  const norm = Math.min(1, Math.max(0, y / height));
  return rangeDb - norm * (2 * rangeDb);
}

export function getDbTicks(rangeDb: EqDbRange): number[] {
  switch (rangeDb) {
    case 3:
      return [-2, -1, 0, 1, 2];
    case 6:
      return [-4, -2, 0, 2, 4];
    case 12:
      return [-9, -6, -3, 0, 3, 6, 9];
    case 24:
      return [-18, -12, -6, 0, 6, 12, 18];
  }
}

export function freqToNote(hz: number): string {
  if (hz < 16 || hz > 22000) return '';
  const midi = Math.round(69 + 12 * Math.log2(hz / 440));
  const note = NOTE_NAMES[((midi % 12) + 12) % 12];
  const octave = Math.floor(midi / 12) - 1;
  return `${note}${octave}`;
}

export function formatFreq(hz: number): string {
  if (hz >= 1000) {
    return `${(hz / 1000).toFixed(hz >= 10000 ? 1 : 2).replace(/\.?0+$/, '')} kHz`;
  }
  return `${Math.round(hz)} Hz`;
}
