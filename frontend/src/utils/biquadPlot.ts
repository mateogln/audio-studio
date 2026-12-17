import type { FilterBand, FilterType } from '../types';

interface Coeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

export function computeBiquadCoeffs(
  ftype: FilterType,
  freqHz: number,
  gainDb: number,
  q: number,
  fs: number
): Coeffs {
  const sr = Math.max(fs, 8000);
  const fc = Math.min(Math.max(freqHz, 10), 0.485 * sr);
  const qv = Math.min(Math.max(q, 0.05), 30);
  const gdb = Math.min(Math.max(gainDb, -30), 30);

  if ((ftype === 'PK' || ftype === 'LSC' || ftype === 'HSC') && Math.abs(gdb) < 1e-4) {
    return { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0 };
  }

  const w0 = (2 * Math.PI * fc) / sr;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * qv);
  const A = Math.pow(10, gdb / 40);
  const sqrtA = Math.sqrt(Math.max(A, 1e-9));

  let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;

  if (ftype === 'PK') {
    b0 = 1 + alpha * A;
    b1 = -2 * cosW0;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cosW0;
    a2 = 1 - alpha / A;
  } else if (ftype === 'LSC') {
    const t = 2 * sqrtA * alpha;
    b0 = A * (A + 1 - (A - 1) * cosW0 + t);
    b1 = 2 * A * (A - 1 - (A + 1) * cosW0);
    b2 = A * (A + 1 - (A - 1) * cosW0 - t);
    a0 = A + 1 + (A - 1) * cosW0 + t;
    a1 = -2 * (A - 1 + (A + 1) * cosW0);
    a2 = A + 1 + (A - 1) * cosW0 - t;
  } else if (ftype === 'HSC') {
    const t = 2 * sqrtA * alpha;
    b0 = A * (A + 1 + (A - 1) * cosW0 + t);
    b1 = -2 * A * (A - 1 + (A + 1) * cosW0);
    b2 = A * (A + 1 + (A - 1) * cosW0 - t);
    a0 = A + 1 - (A - 1) * cosW0 + t;
    a1 = 2 * (A - 1 - (A + 1) * cosW0);
    a2 = A + 1 - (A - 1) * cosW0 - t;
  } else if (ftype === 'LP') {
    b0 = (1 - cosW0) * 0.5;
    b1 = 1 - cosW0;
    b2 = b0;
    a0 = 1 + alpha;
    a1 = -2 * cosW0;
    a2 = 1 - alpha;
  } else if (ftype === 'HP') {
    b0 = (1 + cosW0) * 0.5;
    b1 = -(1 + cosW0);
    b2 = b0;
    a0 = 1 + alpha;
    a1 = -2 * cosW0;
    a2 = 1 - alpha;
  } else if (ftype === 'NO') {
    b0 = 1;
    b1 = -2 * cosW0;
    b2 = 1;
    a0 = 1 + alpha;
    a1 = -2 * cosW0;
    a2 = 1 - alpha;
  } else if (ftype === 'BP') {
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
    a0 = 1 + alpha;
    a1 = -2 * cosW0;
    a2 = 1 - alpha;
  }

  const inv = 1 / (Math.abs(a0) < 1e-12 ? 1 : a0);
  return {
    b0: b0 * inv,
    b1: b1 * inv,
    b2: b2 * inv,
    a1: a1 * inv,
    a2: a2 * inv,
  };
}

export function evalBandsMagnitudeDb(
  bands: FilterBand[],
  freqsHz: number[],
  fs: number,
  scale = 1.0
): Float64Array {
  const active = bands.filter((b) => b.enabled);
  const coeffs = active.map((b) => {
    const g = b.ftype === 'PK' || b.ftype === 'LSC' || b.ftype === 'HSC' ? b.gain_db * scale : b.gain_db;
    return computeBiquadCoeffs(b.ftype, b.freq_hz, g, b.q, fs);
  });

  const out = new Float64Array(freqsHz.length);
  for (let i = 0; i < freqsHz.length; i++) {
    const w = (2 * Math.PI * freqsHz[i]) / fs;
    const c1 = Math.cos(w);
    const s1 = -Math.sin(w);
    const c2 = Math.cos(2 * w);
    const s2 = -Math.sin(2 * w);

    let magSq = 1.0;
    for (let k = 0; k < coeffs.length; k++) {
      const c = coeffs[k];
      const nr = c.b0 + c.b1 * c1 + c.b2 * c2;
      const ni = c.b1 * s1 + c.b2 * s2;
      const dr = 1 + c.a1 * c1 + c.a2 * c2;
      const di = c.a1 * s1 + c.a2 * s2;
      const den = dr * dr + di * di;
      magSq *= (nr * nr + ni * ni) / (den < 1e-16 ? 1e-16 : den);
    }
    out[i] = 10 * Math.log10(Math.max(magSq, 1e-15));
  }
  return out;
}
