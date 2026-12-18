import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { FilterBand } from '../src/types.ts';
import {
  createEqHistory,
  type EqSnapshot,
  pushEqHistory,
  redoEqHistory,
  undoEqHistory,
} from '../src/utils/eqHistory.ts';

function makeBand(id: string, freq = 1000, gain = 0, q = 1.2): FilterBand {
  return { id, enabled: true, ftype: 'PK', freq_hz: freq, gain_db: gain, q };
}

function makeSnap(gain: number, intensity = 100): EqSnapshot {
  return {
    autoeq_profile_id: 'xm2_bt_harman',
    autoeq_intensity_pct: intensity,
    user_eq_bands: [makeBand('ueq_1', 250, gain, 1.2)],
  };
}

describe('eqHistory undo/redo stack', () => {
  it('ignores no-op transitions', () => {
    let h = createEqHistory();
    const s0 = makeSnap(0);
    h = pushEqHistory(h, s0, makeSnap(0));
    assert.equal(h.past.length, 0);
  });

  it('records one undo entry for a complete drag gesture and supports undo/redo', () => {
    let h = createEqHistory();
    const startSnap = makeSnap(0);
    const endSnap = makeSnap(3.5);

    h = pushEqHistory(h, startSnap, endSnap);
    assert.equal(h.past.length, 1);
    assert.equal(h.future.length, 0);

    const undone = undoEqHistory(h, endSnap);
    assert.ok(undone);
    assert.equal(undone.target.user_eq_bands[0].gain_db, 0);
    assert.equal(undone.history.past.length, 0);
    assert.equal(undone.history.future.length, 1);

    const redone = redoEqHistory(undone.history, undone.target);
    assert.ok(redone);
    assert.equal(redone.target.user_eq_bands[0].gain_db, 3.5);
    assert.equal(redone.history.past.length, 1);
    assert.equal(redone.history.future.length, 0);
  });

  it('clears redo future when a new edit occurs after undo', () => {
    let h = createEqHistory();
    const s0 = makeSnap(0);
    const s1 = makeSnap(2);
    const s2 = makeSnap(-4);

    h = pushEqHistory(h, s0, s1);
    const undone = undoEqHistory(h, s1)!;
    assert.equal(undone.history.future.length, 1);

    const branched = pushEqHistory(undone.history, undone.target, s2);
    assert.equal(branched.future.length, 0);
    assert.equal(branched.past.length, 1);
    assert.equal(branched.past[0].user_eq_bands[0].gain_db, 0);
  });

  it('enforces history depth limit cleanly', () => {
    let h = createEqHistory();
    for (let i = 0; i < 60; i++) {
      h = pushEqHistory(h, makeSnap(i * 0.1), makeSnap((i + 1) * 0.1), 50);
    }
    assert.equal(h.past.length, 50);
    assert.ok(Math.abs(h.past[0].user_eq_bands[0].gain_db - 1.0) < 1e-6);
  });

  it('deep-clones snapshots so mutations do not corrupt stored history', () => {
    let h = createEqHistory();
    const s0 = makeSnap(0);
    const s1 = makeSnap(4);
    h = pushEqHistory(h, s0, s1);
    s0.user_eq_bands[0].gain_db = 99;
    assert.equal(h.past[0].user_eq_bands[0].gain_db, 0);
  });
});
