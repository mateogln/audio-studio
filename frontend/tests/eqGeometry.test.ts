import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  dbToY,
  EQ_DB_RANGES,
  formatFreq,
  freqToNote,
  freqToX,
  getDbTicks,
  xToFreq,
  yToDb,
} from '../src/utils/eqGeometry.ts';

describe('eqGeometry coordinate conversions', () => {
  it('round-trips logarithmic frequencies across 20 Hz .. 20 kHz', () => {
    const width = 1000;
    for (const freq of [20, 63, 250, 1000, 3800, 10000, 20000]) {
      const x = freqToX(freq, width);
      const back = xToFreq(x, width);
      assert.ok(Math.abs(back - freq) / freq < 1e-6, `Expected ${freq}, got ${back}`);
    }
    assert.equal(freqToX(20, width), 0);
    assert.equal(freqToX(20000, width), width);
    assert.equal(freqToX(10, width), 0);
    assert.equal(freqToX(30000, width), width);
  });

  it('maps 0 dB to center and round-trips all vertical ranges (±3, ±6, ±12, ±24)', () => {
    const height = 400;
    for (const range of EQ_DB_RANGES) {
      assert.equal(dbToY(0, height, range), height / 2);
      assert.equal(dbToY(range, height, range), 0);
      assert.equal(dbToY(-range, height, range), height);
      assert.equal(yToDb(0, height, range), range);
      assert.equal(yToDb(height / 2, height, range), 0);
      assert.equal(yToDb(height, height, range), -range);

      const sampleDb = range * 0.45;
      const y = dbToY(sampleDb, height, range);
      const back = yToDb(y, height, range);
      assert.ok(Math.abs(back - sampleDb) < 1e-9);
    }
  });

  it('preserves unclamped coordinates when plotting off-scale curves', () => {
    const height = 400;
    assert.ok(dbToY(12, height, 6, false) < 0);
    assert.ok(dbToY(-12, height, 6, false) > height);
    assert.equal(dbToY(12, height, 6, true), 0);
    assert.equal(dbToY(-12, height, 6, true), height);
  });

  it('returns symmetric dB ticks including 0 for every scale', () => {
    for (const range of EQ_DB_RANGES) {
      const ticks = getDbTicks(range);
      assert.ok(ticks.includes(0));
      assert.ok(ticks.every((t) => Math.abs(t) < range));
      assert.equal(ticks[0], -ticks[ticks.length - 1]);
    }
  });

  it('formats frequencies and musical notes accurately', () => {
    assert.equal(freqToNote(440), 'A4');
    assert.equal(freqToNote(10), '');
    assert.equal(formatFreq(85), '85 Hz');
    assert.equal(formatFreq(1000), '1 kHz');
    assert.equal(formatFreq(3850), '3.85 kHz');
    assert.equal(formatFreq(12500), '12.5 kHz');
  });
});
