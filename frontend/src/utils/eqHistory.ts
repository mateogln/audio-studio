import type { DspState, FilterBand } from '../types';

export interface EqSnapshot {
  user_eq_bands: FilterBand[];
  autoeq_profile_id: string;
  autoeq_intensity_pct: number;
}

export interface EqHistoryState {
  past: EqSnapshot[];
  future: EqSnapshot[];
}

export function cloneEqSnapshot(snap: EqSnapshot): EqSnapshot {
  return {
    autoeq_profile_id: snap.autoeq_profile_id,
    autoeq_intensity_pct: snap.autoeq_intensity_pct,
    user_eq_bands: snap.user_eq_bands.map((b) => ({ ...b })),
  };
}

export function snapshotFromDsp(dsp: DspState): EqSnapshot {
  return cloneEqSnapshot({
    user_eq_bands: dsp.user_eq_bands,
    autoeq_profile_id: dsp.autoeq_profile_id,
    autoeq_intensity_pct: dsp.autoeq_intensity_pct,
  });
}

export function snapshotsEqual(a: EqSnapshot, b: EqSnapshot): boolean {
  if (
    a.autoeq_profile_id !== b.autoeq_profile_id ||
    Math.abs(a.autoeq_intensity_pct - b.autoeq_intensity_pct) > 0.05 ||
    a.user_eq_bands.length !== b.user_eq_bands.length
  ) {
    return false;
  }
  for (let i = 0; i < a.user_eq_bands.length; i++) {
    const ba = a.user_eq_bands[i];
    const bb = b.user_eq_bands[i];
    if (
      ba.id !== bb.id ||
      ba.enabled !== bb.enabled ||
      ba.ftype !== bb.ftype ||
      Math.abs(ba.freq_hz - bb.freq_hz) > 0.05 ||
      Math.abs(ba.gain_db - bb.gain_db) > 0.02 ||
      Math.abs(ba.q - bb.q) > 0.005
    ) {
      return false;
    }
  }
  return true;
}

export function createEqHistory(): EqHistoryState {
  return { past: [], future: [] };
}

export function pushEqHistory(
  history: EqHistoryState,
  prevSnapshot: EqSnapshot,
  nextSnapshot: EqSnapshot,
  limit = 50
): EqHistoryState {
  if (snapshotsEqual(prevSnapshot, nextSnapshot)) {
    return history;
  }
  const nextPast = [...history.past, cloneEqSnapshot(prevSnapshot)];
  if (nextPast.length > limit) {
    nextPast.splice(0, nextPast.length - limit);
  }
  return {
    past: nextPast,
    future: [],
  };
}

export function undoEqHistory(
  history: EqHistoryState,
  current: EqSnapshot
): { history: EqHistoryState; target: EqSnapshot } | null {
  if (history.past.length === 0) return null;
  const target = history.past[history.past.length - 1];
  return {
    history: {
      past: history.past.slice(0, -1),
      future: [...history.future, cloneEqSnapshot(current)],
    },
    target: cloneEqSnapshot(target),
  };
}

export function redoEqHistory(
  history: EqHistoryState,
  current: EqSnapshot
): { history: EqHistoryState; target: EqSnapshot } | null {
  if (history.future.length === 0) return null;
  const target = history.future[history.future.length - 1];
  return {
    history: {
      past: [...history.past, cloneEqSnapshot(current)],
      future: history.future.slice(0, -1),
    },
    target: cloneEqSnapshot(target),
  };
}
