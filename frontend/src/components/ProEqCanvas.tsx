import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Copy,
  FileUp,
  Maximize2,
  Minimize2,
  Plus,
  Redo2,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Table2,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type { AutoEqProfile, DspState, FilterBand, FilterType, PresetItem, TelemetryFrame } from '../types';
import { evalBandsMagnitudeDb } from '../utils/biquadPlot';
import {
  dbToY,
  EQ_DB_RANGES,
  type EqDbRange,
  formatFreq,
  freqToNote,
  freqToX,
  getDbTicks,
  LOG_MAX_FREQ,
  LOG_MIN_FREQ,
  xToFreq,
  yToDb,
} from '../utils/eqGeometry';
import {
  cloneEqSnapshot,
  createEqHistory,
  type EqHistoryState,
  type EqSnapshot,
  pushEqHistory,
  redoEqHistory,
  snapshotFromDsp,
  undoEqHistory,
} from '../utils/eqHistory';
import { readCanvasThemeTokens, type ResolvedTheme } from '../utils/theme';
import { EqBandTable, FILTER_TYPE_OPTIONS, filterSupportsGain } from './EqBandTable';
import { InfoTip, SegmentedControl, SmoothCollapse, SoftSlider, ToggleSwitch } from './ui/Controls';

interface Props {
  dsp: DspState;
  presets: PresetItem[];
  autoeqProfiles: AutoEqProfile[];
  telemetryRef: React.MutableRefObject<TelemetryFrame | null>;
  resolvedTheme: ResolvedTheme;
  focusMode?: boolean;
  onToggleFocusMode?: () => void;
  onPatchDsp: (patch: Partial<DspState>, immediate?: boolean) => void;
  onPostAction: (url: string, body?: unknown) => Promise<unknown>;
  onOpenImportAutoEq: () => void;
}

const REGISTER_BANDS: { freq: number; label: string }[] = [
  { freq: 38, label: 'Sub' },
  { freq: 110, label: 'Graves' },
  { freq: 320, label: 'Bas-méd' },
  { freq: 1000, label: 'Médiums' },
  { freq: 3800, label: 'Présence' },
  { freq: 12000, label: 'Air' },
];

function traceSmoothSpline(
  ctx: CanvasRenderingContext2D,
  xs: Float32Array,
  ys: Float32Array,
  count: number,
  closedToBottomY?: number
) {
  if (count < 2) return;
  ctx.beginPath();
  if (closedToBottomY !== undefined) {
    ctx.moveTo(xs[0], closedToBottomY);
    ctx.lineTo(xs[0], ys[0]);
  } else {
    ctx.moveTo(xs[0], ys[0]);
  }
  for (let i = 1; i < count - 1; i++) {
    const midX = (xs[i] + xs[i + 1]) * 0.5;
    const midY = (ys[i] + ys[i + 1]) * 0.5;
    ctx.quadraticCurveTo(xs[i], ys[i], midX, midY);
  }
  ctx.lineTo(xs[count - 1], ys[count - 1]);
  if (closedToBottomY !== undefined) {
    ctx.lineTo(xs[count - 1], closedToBottomY);
    ctx.closePath();
  }
}

function smoothSpectrumSpatial(src: Float32Array, dst: Float32Array, n: number) {
  for (let i = 0; i < n; i++) {
    const radius = i < 36 ? 3 : i < 68 ? 2 : 1;
    let sum = 0;
    let wSum = 0;
    for (let k = -radius; k <= radius; k++) {
      const j = i + k;
      if (j >= 0 && j < n) {
        const w = radius + 1 - Math.abs(k);
        sum += src[j] * w;
        wSum += w;
      }
    }
    dst[i] = sum / wSum;
  }
}

interface NodeAnimState {
  freq: number;
  gain: number;
  halo: number;
  radius: number;
}

export const ProEqCanvas: React.FC<Props> = ({
  dsp,
  presets,
  autoeqProfiles,
  telemetryRef,
  resolvedTheme,
  focusMode = false,
  onToggleFocusMode,
  onPatchDsp,
  onPostAction,
  onOpenImportAutoEq,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const [canvasSize, setCanvasSize] = useState({ w: 800, h: 380 });

  const [selectedBandId, setSelectedBandId] = useState<string | null>(
    dsp.user_eq_bands[0]?.id ?? null
  );
  const [refreshing, setRefreshing] = useState(false);

  // Vertical range & independent curve/FFT layers
  const [dbRange, setDbRange] = useState<EqDbRange>(12);
  const [showTotal, setShowTotal] = useState(true);
  const [showAutoEq, setShowAutoEq] = useState(true);
  const [showManual, setShowManual] = useState(true);
  const [showBandCurve, setShowBandCurve] = useState(true);
  const [showFft, setShowFft] = useState(true);
  const [fftTiltEnabled, setFftTiltEnabled] = useState(true);
  const [fftPeakHoldEnabled, setFftPeakHoldEnabled] = useState(true);

  const [showInspector, setShowInspector] = useState(true);
  const [showBandTable, setShowBandTable] = useState(false);
  const [isDraggingNode, setIsDraggingNode] = useState(false);

  // Local EQ Undo/Redo History
  const [history, setHistory] = useState<EqHistoryState>(createEqHistory);
  const dragStartSnapRef = useRef<EqSnapshot | null>(null);
  const sliderStartSnapRef = useRef<EqSnapshot | null>(null);
  const wheelStartSnapRef = useRef<EqSnapshot | null>(null);
  const wheelCommitTimerRef = useRef<number | null>(null);

  // Local EQ A/B Memory Comparison (separate from global Signal Bypass A/B)
  const [activeMemSlot, setActiveMemSlot] = useState<'A' | 'B'>('A');
  const [memPopulated, setMemPopulated] = useState<{ A: boolean; B: boolean }>({
    A: true,
    B: false,
  });
  const memSlotsRef = useRef<{ A: EqSnapshot | null; B: EqSnapshot | null }>({
    A: null,
    B: null,
  });

  // Refs for 60fps canvas loop
  const tokensRef = useRef(readCanvasThemeTokens());
  const dbRangeRef = useRef<EqDbRange>(dbRange);
  dbRangeRef.current = dbRange;
  const layersRef = useRef({
    showTotal,
    showAutoEq,
    showManual,
    showBandCurve,
    showFft,
    fftTiltEnabled,
    fftPeakHoldEnabled,
  });
  layersRef.current = {
    showTotal,
    showAutoEq,
    showManual,
    showBandCurve,
    showFft,
    fftTiltEnabled,
    fftPeakHoldEnabled,
  };

  useEffect(() => {
    tokensRef.current = readCanvasThemeTokens();
  }, [resolvedTheme]);

  useEffect(() => {
    const el = canvasWrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateSize = () => {
      const r = el.getBoundingClientRect();
      setCanvasSize({
        w: Math.max(240, Math.round(r.width)),
        h: Math.max(180, Math.round(r.height)),
      });
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const draggingRef = useRef<{ bandId: string; mode: 'xy' | 'q' } | null>(null);
  const hoveredBandRef = useRef<string | null>(null);
  const pointerPosRef = useRef<{ x: number; y: number } | null>(null);

  const smoothedPostFftRef = useRef<Float32Array>(new Float32Array(128).fill(-96));
  const smoothedPreFftRef = useRef<Float32Array>(new Float32Array(128).fill(-96));
  const peakHoldFftRef = useRef<Float32Array>(new Float32Array(128).fill(-96));
  const peakHoldTsRef = useRef<Float64Array>(new Float64Array(128).fill(0));
  const spatialPostRef = useRef<Float32Array>(new Float32Array(128).fill(-96));
  const spatialPreRef = useRef<Float32Array>(new Float32Array(128).fill(-96));
  const spatialPeakRef = useRef<Float32Array>(new Float32Array(128).fill(-96));
  const fftXsRef = useRef<Float32Array>(new Float32Array(128));
  const fftYsPostRef = useRef<Float32Array>(new Float32Array(128));
  const fftYsPreRef = useRef<Float32Array>(new Float32Array(128));
  const fftYsPeakRef = useRef<Float32Array>(new Float32Array(128));

  const animTotDbRef = useRef<Float64Array | null>(null);
  const animUsrDbRef = useRef<Float64Array | null>(null);
  const animAeqDbRef = useRef<Float64Array | null>(null);
  const animSelDbRef = useRef<Float64Array | null>(null);
  const nodeAnimRef = useRef<Map<string, NodeAnimState>>(new Map());

  const activeAutoEq = useMemo(
    () => autoeqProfiles.find((p) => p.id === dsp.autoeq_profile_id) || autoeqProfiles[0],
    [autoeqProfiles, dsp.autoeq_profile_id]
  );

  const selectedBand = useMemo(
    () => dsp.user_eq_bands.find((b) => b.id === selectedBandId) || dsp.user_eq_bands[0] || null,
    [dsp.user_eq_bands, selectedBandId]
  );

  const sampleFreqs = useMemo(() => {
    const arr: number[] = [];
    const n = 260;
    for (let i = 0; i < n; i++) {
      arr.push(Math.pow(10, LOG_MIN_FREQ + (i / (n - 1)) * (LOG_MAX_FREQ - LOG_MIN_FREQ)));
    }
    return arr;
  }, []);

  const fftBinMeta = useMemo(() => {
    const freqs = new Float32Array(128);
    const tilt45 = new Float32Array(128);
    for (let i = 0; i < 128; i++) {
      const f = Math.pow(10, LOG_MIN_FREQ + (i / 127) * (LOG_MAX_FREQ - LOG_MIN_FREQ));
      freqs[i] = f;
      tilt45[i] = 4.5 * Math.log2(f / 1000);
    }
    return { freqs, tilt45 };
  }, []);

  const curves = useMemo(() => {
    const sr = dsp.sample_rate || 48000;
    const scale = dsp.autoeq_intensity_pct / 100.0;
    const aeqDb = activeAutoEq
      ? evalBandsMagnitudeDb(activeAutoEq.bands, sampleFreqs, sr, scale)
      : new Float64Array(sampleFreqs.length);
    const usrDb = evalBandsMagnitudeDb(dsp.user_eq_bands, sampleFreqs, sr, 1.0);

    let loudDb: Float64Array = new Float64Array(sampleFreqs.length);
    if (dsp.loudness_enabled) {
      const delta = Math.max(0, 83 - dsp.loudness_phon);
      if (delta >= 0.5) {
        const lBands: FilterBand[] = [
          { id: 'll', enabled: true, ftype: 'LSC', freq_hz: 85, gain_db: Math.min(12, delta * 0.28), q: 0.68 },
          { id: 'lh', enabled: true, ftype: 'HSC', freq_hz: 9200, gain_db: Math.min(5.5, delta * 0.11), q: 0.7 },
        ];
        loudDb = evalBandsMagnitudeDb(lBands, sampleFreqs, sr, 1.0);
      }
    }

    const totDb = new Float64Array(sampleFreqs.length);
    for (let i = 0; i < sampleFreqs.length; i++) {
      totDb[i] = aeqDb[i] + usrDb[i] + loudDb[i];
    }

    const selDb = selectedBand
      ? evalBandsMagnitudeDb([selectedBand], sampleFreqs, sr, 1.0)
      : null;

    return { aeqDb, usrDb, totDb, selDb };
  }, [
    activeAutoEq,
    dsp.autoeq_intensity_pct,
    dsp.user_eq_bands,
    dsp.loudness_enabled,
    dsp.loudness_phon,
    dsp.sample_rate,
    sampleFreqs,
    selectedBand,
  ]);

  const curvesRef = useRef(curves);
  curvesRef.current = curves;
  const dspRef = useRef(dsp);
  dspRef.current = dsp;
  const selIdRef = useRef(selectedBand?.id ?? null);
  selIdRef.current = selectedBand?.id ?? null;

  const commitHistoryTransition = useCallback((prevSnap: EqSnapshot, nextSnap: EqSnapshot) => {
    setHistory((h) => pushEqHistory(h, prevSnap, nextSnap));
  }, []);

  const applyEqSnapshot = useCallback(
    (snap: EqSnapshot) => {
      onPatchDsp(
        {
          user_eq_bands: snap.user_eq_bands.map((b) => ({ ...b })),
          autoeq_profile_id: snap.autoeq_profile_id,
          autoeq_intensity_pct: snap.autoeq_intensity_pct,
        },
        true
      );
      if (snap.user_eq_bands.length > 0) {
        setSelectedBandId((cur) =>
          snap.user_eq_bands.some((b) => b.id === cur) ? cur : snap.user_eq_bands[0].id
        );
      }
    },
    [onPatchDsp]
  );

  const handleUndo = useCallback(() => {
    const current = snapshotFromDsp(dspRef.current);
    setHistory((h) => {
      const res = undoEqHistory(h, current);
      if (!res) return h;
      applyEqSnapshot(res.target);
      return res.history;
    });
  }, [applyEqSnapshot]);

  const handleRedo = useCallback(() => {
    const current = snapshotFromDsp(dspRef.current);
    setHistory((h) => {
      const res = redoEqHistory(h, current);
      if (!res) return h;
      applyEqSnapshot(res.target);
      return res.history;
    });
  }, [applyEqSnapshot]);

  const handleSwitchMemSlot = (targetSlot: 'A' | 'B') => {
    if (targetSlot === activeMemSlot) return;
    const current = snapshotFromDsp(dsp);
    memSlotsRef.current[activeMemSlot] = current;

    const existing = memSlotsRef.current[targetSlot];
    if (existing) {
      commitHistoryTransition(current, existing);
      applyEqSnapshot(existing);
    } else {
      memSlotsRef.current[targetSlot] = cloneEqSnapshot(current);
      setMemPopulated((p) => ({ ...p, [targetSlot]: true }));
    }
    setActiveMemSlot(targetSlot);
  };

  const handleCopyMemToOther = () => {
    const other: 'A' | 'B' = activeMemSlot === 'A' ? 'B' : 'A';
    const current = snapshotFromDsp(dsp);
    memSlotsRef.current[activeMemSlot] = current;
    memSlotsRef.current[other] = cloneEqSnapshot(current);
    setMemPopulated({ A: true, B: true });
  };

  // Keyboard shortcuts: Arrow fine/coarse tuning + Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === 'z' && !e.shiftKey) {
          e.preventDefault();
          handleUndo();
          return;
        }
        if ((key === 'z' && e.shiftKey) || key === 'y') {
          e.preventDefault();
          handleRedo();
          return;
        }
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const curBand = dspRef.current.user_eq_bands.find((b) => b.id === selIdRef.current);
      if (!curBand) return;

      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const prevSnap = snapshotFromDsp(dspRef.current);
        const step = e.shiftKey ? 0.1 : 0.5;
        const delta = e.key === 'ArrowUp' ? step : -step;
        const nextGain = Math.min(18, Math.max(-18, Number((curBand.gain_db + delta).toFixed(1))));
        const nextBands = dspRef.current.user_eq_bands.map((b) =>
          b.id === curBand.id ? { ...b, gain_db: nextGain, enabled: true } : b
        );
        const nextSnap: EqSnapshot = { ...prevSnap, user_eq_bands: nextBands };
        commitHistoryTransition(prevSnap, nextSnap);
        onPatchDsp({ user_eq_bands: nextBands }, false);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const prevSnap = snapshotFromDsp(dspRef.current);
        const factor = e.shiftKey ? 1.015 : 1.05;
        const mult = e.key === 'ArrowRight' ? factor : 1 / factor;
        const nextFreq = Math.min(20000, Math.max(20, Math.round(curBand.freq_hz * mult)));
        const nextBands = dspRef.current.user_eq_bands.map((b) =>
          b.id === curBand.id ? { ...b, freq_hz: nextFreq, enabled: true } : b
        );
        const nextSnap: EqSnapshot = { ...prevSnap, user_eq_bands: nextBands };
        commitHistoryTransition(prevSnap, nextSnap);
        onPatchDsp({ user_eq_bands: nextBands }, false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onPatchDsp, handleUndo, handleRedo, commitHistoryTransition]);

  // 60fps Precision Acoustic Instrument Canvas (pauses cleanly when tab hidden)
  useEffect(() => {
    let rafId = 0;
    let running = true;
    let lastNow = performance.now();
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const render = (now: number) => {
      if (!running || document.hidden) return;
      const dtSec = Math.min(0.05, Math.max(0.004, (now - lastNow) / 1000));
      lastNow = now;

      const canvas = canvasRef.current;
      if (canvas) {
        const t = tokensRef.current;
        const rangeDb = dbRangeRef.current;
        const layers = layersRef.current;
        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        const w = Math.max(120, Math.floor(rect.width));
        const h = Math.max(100, Math.floor(rect.height));
        if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
          canvas.width = Math.floor(w * dpr);
          canvas.height = Math.floor(h * dpr);
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);

          // 1. Matte Instrument Field
          ctx.fillStyle = t.chartBg;
          ctx.fillRect(0, 0, w, h);

          // Subtle top register labels (Sub -> Air), keeping clear of top-right legend
          ctx.font = `500 9.5px ${t.monoFont}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillStyle = t.chartLabelMinor;
          for (const reg of REGISTER_BANDS) {
            const rx = freqToX(reg.freq, w);
            if (rx > 44 && rx < w - 470) {
              ctx.fillText(reg.label.toUpperCase(), rx, 10);
            }
          }

          // Logarithmic Frequency Grid
          const freqMarks = [20, 30, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
          ctx.font = `500 10.5px ${t.monoFont}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'alphabetic';
          for (const f of freqMarks) {
            const x = freqToX(f, w);
            const isDecade = f === 100 || f === 1000 || f === 10000;
            ctx.strokeStyle = isDecade ? t.chartGridMajor : t.chartGridMinor;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h);
            ctx.stroke();

            if (f !== 20 && f !== 20000) {
              ctx.fillStyle = isDecade ? t.chartLabelMajor : t.chartLabelMinor;
              const label = f >= 1000 ? `${f / 1000}k` : `${f}`;
              ctx.fillText(label, x, h - 9);
            }
          }

          // Dynamic Horizontal EQ dB Grid
          const dbMarks = getDbTicks(rangeDb);
          ctx.textAlign = 'left';
          for (const db of dbMarks) {
            const y = dbToY(db, h, rangeDb);
            ctx.strokeStyle = db === 0 ? t.chartAxisZero : t.chartGridMinor;
            ctx.lineWidth = db === 0 ? 1.25 : 1;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
            ctx.fillStyle = db === 0 ? t.chartLabelMajor : t.chartLabelMinor;
            ctx.fillText(`${db > 0 ? '+' : ''}${db}`, 12, y - 4);
          }

          // 2. Real-Time FFT Spectrum Analyzer
          const tel = telemetryRef.current;
          if (
            layers.showFft &&
            dspRef.current.telemetry_enabled &&
            tel &&
            tel.post_fft_db.length === 128
          ) {
            const sPre = smoothedPreFftRef.current;
            const sPost = smoothedPostFftRef.current;
            const pkHold = peakHoldFftRef.current;
            const pkTs = peakHoldTsRef.current;
            const useTilt = layers.fftTiltEnabled;
            const tiltArr = fftBinMeta.tilt45;
            const binFreqs = fftBinMeta.freqs;

            const attK = 1 - Math.exp(-dtSec / 0.032);
            const relK = 1 - Math.exp(-dtSec / 0.23);
            const peakDecayDb = 11.5 * dtSec;

            for (let i = 0; i < 128; i++) {
              const rawPre = tel.pre_fft_db[i] ?? -96;
              const rawPost = tel.post_fft_db[i] ?? -96;
              const tiltOffset = useTilt ? tiltArr[i] : 0;
              const tPre = rawPre > -90 ? rawPre + tiltOffset : -96;
              const tPost = rawPost > -90 ? rawPost + tiltOffset : -96;

              sPre[i] += (tPre - sPre[i]) * (tPre > sPre[i] ? attK : relK);
              sPost[i] += (tPost - sPost[i]) * (tPost > sPost[i] ? attK : relK);

              if (sPost[i] >= pkHold[i]) {
                pkHold[i] = sPost[i];
                pkTs[i] = now;
              } else if (now - pkTs[i] > 550) {
                pkHold[i] = Math.max(sPost[i], pkHold[i] - peakDecayDb);
              }
            }

            const spPre = spatialPreRef.current;
            const spPost = spatialPostRef.current;
            const spPeak = spatialPeakRef.current;
            smoothSpectrumSpatial(sPre, spPre, 128);
            smoothSpectrumSpatial(sPost, spPost, 128);
            smoothSpectrumSpatial(pkHold, spPeak, 128);

            const FFT_MIN = -82;
            const FFT_MAX = -6;
            const fftDbToY = (dbVal: number) => {
              const norm = Math.min(1, Math.max(0, (dbVal - FFT_MIN) / (FFT_MAX - FFT_MIN)));
              return h - norm * (h * 0.88);
            };

            const xs = fftXsRef.current;
            const ysPost = fftYsPostRef.current;
            const ysPre = fftYsPreRef.current;
            const ysPeak = fftYsPeakRef.current;

            for (let i = 0; i < 128; i++) {
              xs[i] = freqToX(binFreqs[i], w);
              ysPost[i] = fftDbToY(spPost[i]);
              ysPre[i] = fftDbToY(spPre[i]);
              ysPeak[i] = fftDbToY(spPeak[i]);
            }

            // Right-edge FFT dB scale ticks
            ctx.save();
            ctx.font = `500 9.5px ${t.monoFont}`;
            ctx.textAlign = 'right';
            ctx.fillStyle = t.chartLabelMinor;
            for (const fdb of [-18, -36, -54, -72]) {
              const fy = fftDbToY(fdb);
              if (fy > 42 && fy < h - 24) {
                ctx.fillText(`${fdb}`, w - 10, fy + 3);
              }
            }
            ctx.restore();

            // Pre-DSP Ghost Spline
            ctx.save();
            ctx.setLineDash([2.5, 3]);
            traceSmoothSpline(ctx, xs, ysPre, 128);
            ctx.strokeStyle = t.fftPreStroke;
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.restore();

            // Post-DSP Sculpted Gradient Fill
            traceSmoothSpline(ctx, xs, ysPost, 128, h);
            const grad = ctx.createLinearGradient(0, h * 0.1, 0, h);
            grad.addColorStop(0, t.fftPostFillTop);
            grad.addColorStop(0.65, t.fftPostFillMid);
            grad.addColorStop(1, t.fftPostFillBot);
            ctx.fillStyle = grad;
            ctx.fill();

            // Post-DSP Stroke
            traceSmoothSpline(ctx, xs, ysPost, 128);
            ctx.strokeStyle = t.fftPostStroke;
            ctx.lineWidth = 1.3;
            ctx.lineJoin = 'round';
            ctx.stroke();

            // Peak-Hold Envelope
            if (layers.fftPeakHoldEnabled) {
              traceSmoothSpline(ctx, xs, ysPeak, 128);
              ctx.strokeStyle = t.fftPeak;
              ctx.lineWidth = 1.1;
              ctx.stroke();
            }
          }

          // Smooth Curve Morphing
          const {
            aeqDb: targetAeq,
            usrDb: targetUsr,
            totDb: targetTot,
            selDb: targetSel,
          } = curvesRef.current;
          const nPts = sampleFreqs.length;
          const isDirectDrag = Boolean(draggingRef.current) || prefersReduced;
          const lerpAlpha = isDirectDrag ? 1.0 : 1 - Math.exp(-dtSec / 0.055);

          if (!animTotDbRef.current || animTotDbRef.current.length !== nPts) {
            animTotDbRef.current = new Float64Array(targetTot);
            animUsrDbRef.current = new Float64Array(targetUsr);
            animAeqDbRef.current = new Float64Array(targetAeq);
            animSelDbRef.current = targetSel ? new Float64Array(targetSel) : new Float64Array(nPts);
          } else {
            const curTot = animTotDbRef.current;
            const curUsr = animUsrDbRef.current!;
            const curAeq = animAeqDbRef.current!;
            const curSel = animSelDbRef.current!;
            for (let i = 0; i < nPts; i++) {
              curTot[i] += (targetTot[i] - curTot[i]) * lerpAlpha;
              curUsr[i] += (targetUsr[i] - curUsr[i]) * lerpAlpha;
              curAeq[i] += (targetAeq[i] - curAeq[i]) * lerpAlpha;
              const sTarget = targetSel ? targetSel[i] : 0;
              curSel[i] += (sTarget - curSel[i]) * lerpAlpha;
            }
          }

          const aeqDb = animAeqDbRef.current!;
          const usrDb = animUsrDbRef.current!;
          const totDb = animTotDbRef.current!;
          const selDb = targetSel ? animSelDbRef.current! : null;
          const yZero = dbToY(0, h, rangeDb);

          // 3. Selected Band Bell Fill
          if (layers.showBandCurve && selDb) {
            ctx.beginPath();
            ctx.moveTo(0, yZero);
            for (let i = 0; i < nPts; i++) {
              ctx.lineTo(freqToX(sampleFreqs[i], w), dbToY(selDb[i], h, rangeDb, false));
            }
            ctx.lineTo(w, yZero);
            ctx.closePath();
            ctx.fillStyle = t.curveSelectedFill;
            ctx.fill();
          }

          // 4. AutoEq Calibration Curve (Dashed)
          if (layers.showAutoEq && dspRef.current.autoeq_intensity_pct > 0) {
            ctx.save();
            ctx.setLineDash([6, 4]);
            ctx.beginPath();
            for (let i = 0; i < nPts; i++) {
              const x = freqToX(sampleFreqs[i], w);
              const y = dbToY(aeqDb[i], h, rangeDb, false);
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.strokeStyle = t.curveAutoeq;
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.restore();
          }

          // 5. Manual User EQ Curve (Dotted)
          if (layers.showManual) {
            ctx.save();
            ctx.setLineDash([2, 3]);
            ctx.beginPath();
            for (let i = 0; i < nPts; i++) {
              const x = freqToX(sampleFreqs[i], w);
              const y = dbToY(usrDb[i], h, rangeDb, false);
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.strokeStyle = t.curveManual;
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.restore();
          }

          // 6. Total Resultant Response Curve (Solid Copper / Bypass Muted)
          if (layers.showTotal) {
            const isDspActive = dspRef.current.bypass_mode === 'off';
            ctx.beginPath();
            ctx.moveTo(0, yZero);
            for (let i = 0; i < nPts; i++) {
              ctx.lineTo(freqToX(sampleFreqs[i], w), dbToY(totDb[i], h, rangeDb, false));
            }
            ctx.lineTo(w, yZero);
            ctx.closePath();
            ctx.fillStyle = isDspActive ? t.curveTotalFill : t.chartGridMinor;
            ctx.fill();

            ctx.beginPath();
            for (let i = 0; i < nPts; i++) {
              const x = freqToX(sampleFreqs[i], w);
              const y = dbToY(totDb[i], h, rangeDb, false);
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.strokeStyle = isDspActive ? t.curveTotal : t.curveBypass;
            ctx.lineWidth = 2.3;
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            ctx.stroke();
          }

          // 7. Hover Hairline Crosshair + Note Readout
          const ptr = pointerPosRef.current;
          if (ptr && !draggingRef.current) {
            ctx.save();
            ctx.strokeStyle = t.chartCrosshair;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(ptr.x, 0);
            ctx.lineTo(ptr.x, h);
            ctx.moveTo(0, ptr.y);
            ctx.lineTo(w, ptr.y);
            ctx.stroke();

            const hovFreq = xToFreq(ptr.x, w);
            const hovDb = yToDb(ptr.y, h, rangeDb);
            const note = freqToNote(hovFreq);
            const readout = `${formatFreq(hovFreq)}${note ? ` (${note})` : ''} · ${
              hovDb >= 0 ? '+' : ''
            }${hovDb.toFixed(1)} dB`;

            ctx.font = `500 10.5px ${t.monoFont}`;
            const rw = ctx.measureText(readout).width + 14;
            const rx = w - rw - 10;
            const ry = h - 29;
            ctx.fillStyle = t.chartTagBg;
            ctx.beginPath();
            ctx.roundRect(rx, ry, rw, 20, 5);
            ctx.fill();
            ctx.strokeStyle = t.chartTagBorder;
            ctx.stroke();

            ctx.fillStyle = t.textPrimary;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(readout, rx + rw / 2, ry + 10.5);
            ctx.restore();
          }

          // 8. Precision EQ Band Nodes (with off-scale edge clamping indicator)
          const animMap = nodeAnimRef.current;
          const liveIds = new Set(dspRef.current.user_eq_bands.map((b) => b.id));
          for (const key of animMap.keys()) {
            if (!liveIds.has(key)) animMap.delete(key);
          }

          dspRef.current.user_eq_bands.forEach((b, idx) => {
            const isSel = b.id === selIdRef.current;
            const isHov = b.id === hoveredBandRef.current;
            const isDragging = draggingRef.current?.bandId === b.id;

            let st = animMap.get(b.id);
            if (!st) {
              st = { freq: b.freq_hz, gain: b.gain_db, halo: isSel ? 1 : 0, radius: isSel ? 10 : 8.5 };
              animMap.set(b.id, st);
            } else {
              const posAlpha = isDragging || prefersReduced ? 1.0 : lerpAlpha;
              st.freq += (b.freq_hz - st.freq) * posAlpha;
              st.gain += (b.gain_db - st.gain) * posAlpha;
              const targetHalo = isDragging ? 1.25 : isSel || isHov ? 1.0 : 0.0;
              const targetRadius = isDragging ? 11 : isSel ? 10 : isHov ? 9.2 : 8.5;
              const uiAlpha = prefersReduced ? 1.0 : 1 - Math.exp(-dtSec / 0.045);
              st.halo += (targetHalo - st.halo) * uiAlpha;
              st.radius += (targetRadius - st.radius) * uiAlpha;
            }

            const x = freqToX(st.freq, w);
            const rawY = dbToY(st.gain, h, rangeDb, false);
            const outTop = rawY < 13;
            const outBot = rawY > h - 13;
            const y = Math.min(h - 13, Math.max(13, rawY));

            if (st.halo > 0.02) {
              ctx.save();
              ctx.beginPath();
              ctx.arc(x, y, 10 + st.halo * 6, 0, Math.PI * 2);
              ctx.fillStyle = isSel || isDragging ? t.accentCopper : t.bgInk;
              ctx.globalAlpha = Math.min(0.18, st.halo * 0.13);
              ctx.fill();
              ctx.restore();
            }

            ctx.save();
            ctx.shadowColor = 'rgba(0, 0, 0, 0.18)';
            ctx.shadowBlur = isSel || isDragging ? 6 : 3;
            ctx.shadowOffsetY = 1.5;

            ctx.beginPath();
            ctx.arc(x, y, st.radius, 0, Math.PI * 2);
            ctx.fillStyle = !b.enabled
              ? t.bgWell
              : isSel || isDragging
              ? t.accentCopper
              : t.bgElevated;
            ctx.fill();
            ctx.restore();

            ctx.lineWidth = isSel || isDragging ? 2 : 1.5;
            ctx.strokeStyle = !b.enabled
              ? t.borderStrong
              : isSel || isDragging
              ? t.bgElevated
              : t.bgInk;
            ctx.stroke();

            if (outTop || outBot) {
              ctx.beginPath();
              const dir = outTop ? -1 : 1;
              const ay = y + dir * (st.radius + 3);
              ctx.moveTo(x - 3.5, ay);
              ctx.lineTo(x + 3.5, ay);
              ctx.lineTo(x, ay + dir * 4);
              ctx.closePath();
              ctx.fillStyle = isSel ? t.accentCopper : t.textSecondary;
              ctx.fill();
            }

            ctx.fillStyle = !b.enabled
              ? t.textMuted
              : isSel || isDragging
              ? t.textOnCopper
              : t.textPrimary;
            ctx.font = `600 9.5px ${t.monoFont}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(idx + 1), x, y + 0.5);

            // Floating readout tag while dragging
            if (isDragging) {
              const note = freqToNote(b.freq_hz);
              const label = `${formatFreq(b.freq_hz)}${note ? ` ${note}` : ''} · ${
                b.gain_db > 0 ? '+' : ''
              }${b.gain_db.toFixed(1)} dB · Q ${b.q.toFixed(2)}`;
              ctx.font = `500 10.5px ${t.monoFont}`;
              const tw = ctx.measureText(label).width;
              const pw = tw + 16;
              const ph = 24;
              const px = Math.min(w - pw - 10, Math.max(10, x - pw / 2));
              const py = y < 44 ? y + 20 : y - ph - 16;

              ctx.save();
              ctx.shadowColor = 'rgba(0, 0, 0, 0.22)';
              ctx.shadowBlur = 10;
              ctx.shadowOffsetY = 2;
              ctx.fillStyle = t.bgInk;
              ctx.beginPath();
              ctx.roundRect(px, py, pw, ph, 6);
              ctx.fill();
              ctx.restore();

              ctx.fillStyle = t.textOnInk;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(label, px + pw / 2, py + ph / 2 + 0.5);
            }
          });

          ctx.restore();
        }
      }
      rafId = requestAnimationFrame(render);
    };

    const onVisibility = () => {
      if (!document.hidden && running) {
        lastNow = performance.now();
        cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(render);
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    rafId = requestAnimationFrame(render);
    return () => {
      running = false;
      document.removeEventListener('visibilitychange', onVisibility);
      cancelAnimationFrame(rafId);
    };
  }, [sampleFreqs, fftBinMeta, telemetryRef]);

  const updateBand = useCallback(
    (bandId: string, patch: Partial<FilterBand>, immediate = false, recordHistory = false) => {
      const prevSnap = recordHistory ? snapshotFromDsp(dspRef.current) : null;
      const nextBands = dspRef.current.user_eq_bands.map((b) =>
        b.id === bandId ? { ...b, ...patch } : b
      );
      if (prevSnap) {
        commitHistoryTransition(prevSnap, { ...prevSnap, user_eq_bands: nextBands });
      }
      onPatchDsp({ user_eq_bands: nextBands }, immediate);
    },
    [commitHistoryTransition, onPatchDsp]
  );

  const addBand = (freq = 1000, gain = 0) => {
    if (dsp.user_eq_bands.length >= 12) return;
    const prevSnap = snapshotFromDsp(dsp);
    const newId = `ueq_${Date.now()}`;
    const newBand: FilterBand = {
      id: newId,
      enabled: true,
      ftype: 'PK',
      freq_hz: Math.round(Math.min(20000, Math.max(20, freq))),
      gain_db: Number(Math.min(18, Math.max(-18, gain)).toFixed(1)),
      q: 1.4,
    };
    const nextBands = [...dsp.user_eq_bands, newBand];
    commitHistoryTransition(prevSnap, { ...prevSnap, user_eq_bands: nextBands });
    setSelectedBandId(newId);
    onPatchDsp({ user_eq_bands: nextBands }, true);
  };

  const removeBand = (bandId: string) => {
    if (dsp.user_eq_bands.length <= 1) return;
    const prevSnap = snapshotFromDsp(dsp);
    const next = dsp.user_eq_bands.filter((b) => b.id !== bandId);
    commitHistoryTransition(prevSnap, { ...prevSnap, user_eq_bands: next });
    setSelectedBandId(next[0]?.id ?? null);
    onPatchDsp({ user_eq_bands: next }, true);
  };

  const resetAllBandsToZero = () => {
    const prevSnap = snapshotFromDsp(dsp);
    const next = dsp.user_eq_bands.map((b) => ({ ...b, gain_db: 0.0 }));
    commitHistoryTransition(prevSnap, { ...prevSnap, user_eq_bands: next });
    onPatchDsp({ user_eq_bands: next }, true);
  };

  const hitTestBand = (px: number, py: number, w: number, h: number): string | null => {
    let hitId: string | null = null;
    let minDist = 20;
    const rDb = dbRangeRef.current;
    for (const b of dsp.user_eq_bands) {
      const bx = freqToX(b.freq_hz, w);
      const by = Math.min(h - 13, Math.max(13, dbToY(b.gain_db, h, rDb, false)));
      const dist = Math.hypot(px - bx, py - by);
      if (dist < minDist) {
        minDist = dist;
        hitId = b.id;
      }
    }
    return hitId;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;

    const hitId = hitTestBand(px, py, rect.width, rect.height);
    if (hitId) {
      if (e.altKey) {
        updateBand(hitId, { gain_db: 0.0 }, true, true);
        return;
      }
      setSelectedBandId(hitId);
      dragStartSnapRef.current = snapshotFromDsp(dsp);
      draggingRef.current = { bandId: hitId, mode: e.shiftKey ? 'q' : 'xy' };
      setIsDraggingNode(true);
      canvas.setPointerCapture(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    pointerPosRef.current = { x: px, y: py };

    const drag = draggingRef.current;
    if (!drag) {
      hoveredBandRef.current = hitTestBand(px, py, rect.width, rect.height);
      canvas.style.cursor = hoveredBandRef.current ? 'grab' : 'crosshair';
      return;
    }

    canvas.style.cursor = 'grabbing';
    if (drag.mode === 'q') {
      const q = Math.min(12, Math.max(0.2, 1.0 + ((rect.height / 2 - py) / rect.height) * 8));
      updateBand(drag.bandId, { q: Number(q.toFixed(2)) }, false, false);
    } else {
      const freq = Math.round(xToFreq(px, rect.width));
      const gain = Number(yToDb(py, rect.height, dbRangeRef.current).toFixed(1));
      updateBand(drag.bandId, { freq_hz: freq, gain_db: gain, enabled: true }, false, false);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (draggingRef.current && canvasRef.current) {
      draggingRef.current = null;
      setIsDraggingNode(false);
      if (canvasRef.current.hasPointerCapture(e.pointerId)) {
        canvasRef.current.releasePointerCapture(e.pointerId);
      }
      canvasRef.current.style.cursor = 'crosshair';

      const prevSnap = dragStartSnapRef.current;
      dragStartSnapRef.current = null;
      const nextSnap = snapshotFromDsp(dspRef.current);
      if (prevSnap) {
        commitHistoryTransition(prevSnap, nextSnap);
      }
      onPatchDsp({ user_eq_bands: dspRef.current.user_eq_bands }, true);
    }
  };

  // Non-passive native wheel listener for smooth Q adjustment
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      const curBand = dspRef.current.user_eq_bands.find((b) => b.id === selIdRef.current);
      if (!curBand) return;
      e.preventDefault();
      if (!wheelStartSnapRef.current) {
        wheelStartSnapRef.current = snapshotFromDsp(dspRef.current);
      }
      const delta = e.deltaY < 0 ? 1.12 : 0.89;
      const nextQ = Math.min(15, Math.max(0.2, curBand.q * delta));
      updateBand(curBand.id, { q: Number(nextQ.toFixed(2)) }, false, false);

      if (wheelCommitTimerRef.current !== null) {
        window.clearTimeout(wheelCommitTimerRef.current);
      }
      wheelCommitTimerRef.current = window.setTimeout(() => {
        const startSnap = wheelStartSnapRef.current;
        wheelStartSnapRef.current = null;
        wheelCommitTimerRef.current = null;
        if (startSnap) {
          commitHistoryTransition(startSnap, snapshotFromDsp(dspRef.current));
          onPatchDsp({ user_eq_bands: dspRef.current.user_eq_bands }, true);
        }
      }, 320);
    };

    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      canvas.removeEventListener('wheel', onWheel);
      if (wheelCommitTimerRef.current !== null) {
        window.clearTimeout(wheelCommitTimerRef.current);
      }
    };
  }, [updateBand, commitHistoryTransition, onPatchDsp]);

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;

    const hitId = hitTestBand(px, py, rect.width, rect.height);
    if (hitId) {
      updateBand(hitId, { gain_db: 0.0 }, true, true);
      return;
    }
    addBand(xToFreq(px, rect.width), yToDb(py, rect.height, dbRange));
  };

  // Contextual Floating Inspector coordinates (placed above or below node so sibling nodes on 0 dB stay clear)
  const inspectorPos = useMemo(() => {
    if (!selectedBand) return null;
    const w = canvasSize.w;
    const h = canvasSize.h;
    const cardW = 248;
    const cardH = 148;
    if (w < cardW + 40 || h < cardH + 64) return null;

    const nx = freqToX(selectedBand.freq_hz, w);
    const ny = Math.min(h - 14, Math.max(14, dbToY(selectedBand.gain_db, h, dbRange, false)));

    const left = Math.min(w - cardW - 10, Math.max(10, nx - cardW * 0.5));
    const aboveTop = ny - cardH - 22;
    const belowTop = ny + 22;
    const top =
      aboveTop >= 42
        ? aboveTop
        : Math.min(h - cardH - 28, Math.max(42, belowTop));
    return { left, top };
  }, [selectedBand, canvasSize, dbRange]);

  const selectedBandIndex = selectedBand
    ? dsp.user_eq_bands.findIndex((b) => b.id === selectedBand.id)
    : -1;
  const anyUserGainModified = dsp.user_eq_bands.some((b) => Math.abs(b.gain_db) >= 0.05);

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2.5">
      {/* Quick-Preset Strip (collapsed automatically in Focus Mode) */}
      {!focusMode && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          {presets.map((p) => {
            const isCur = p.id === dsp.preset_id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => void onPostAction('/api/preset/apply', { preset_id: p.id })}
                title={p.description}
                className={`btn-tactile rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer shrink-0 border ${
                  isCur
                    ? 'bg-[var(--bg-ink)] text-[var(--text-on-ink)] border-[var(--bg-ink)]'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                }`}
              >
                {p.builtin ? p.name : `★ ${p.name}`}
              </button>
            );
          })}
        </div>
      )}

      {/* Unified Architectural EQ Instrument Panel */}
      <section className="studio-card rounded-xl flex flex-col divide-y divide-[var(--border-subtle)] min-h-0 flex-1 overflow-hidden">
        {/* Top Calibration AutoEq + History + Local EQ A/B + Scale + Tools */}
        <div className="px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2.5 bg-[var(--bg-elevated)]">
          {/* Calibration AutoEq */}
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <div className="flex flex-col min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Calibration AutoEq
                </span>

                <div className="relative flex items-center">
                  <select
                    aria-label="Profil de calibration casque AutoEq"
                    title={activeAutoEq?.name}
                    value={dsp.autoeq_profile_id}
                    onChange={(e) => {
                      const prevSnap = snapshotFromDsp(dsp);
                      const nextId = e.target.value;
                      commitHistoryTransition(prevSnap, { ...prevSnap, autoeq_profile_id: nextId });
                      onPatchDsp({ autoeq_profile_id: nextId }, true);
                    }}
                    className="appearance-none rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] pl-2.5 pr-7 py-1 text-xs font-medium text-[var(--text-primary)] outline-none cursor-pointer max-w-[260px] sm:max-w-[320px] truncate transition-colors"
                  >
                    {autoeqProfiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-[var(--text-muted)]" />
                </div>

                <button
                  type="button"
                  onClick={onOpenImportAutoEq}
                  className="btn-tactile btn-icon-up inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-surface)] px-2 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  title="Importer un profil ParametricEQ.txt pour n’importe quel casque"
                >
                  <FileUp className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Importer .txt</span>
                </button>

                <button
                  type="button"
                  aria-label="Actualiser le profil AutoEq WH-1000XM2"
                  onClick={async () => {
                    setRefreshing(true);
                    try {
                      await onPostAction('/api/autoeq/refresh');
                    } finally {
                      setRefreshing(false);
                    }
                  }}
                  className="btn-tactile btn-icon-refresh inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  title="Actualiser le profil Rtings WH-1000XM2 depuis AutoEq GitHub"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${
                      refreshing ? 'animate-spin text-[var(--accent-copper)]' : ''
                    }`}
                  />
                </button>
              </div>

              {activeAutoEq && (
                <div className="text-[11px] text-[var(--text-muted)] mt-0.5 leading-tight">
                  <span className="text-[var(--text-secondary)] font-medium">
                    {activeAutoEq.name}
                  </span>{' '}
                  · Cible {activeAutoEq.target} · {activeAutoEq.bands.length} filtres
                </div>
              )}
            </div>
          </div>

          {/* Right Toolbar: AutoEq Intensity, Undo/Redo, EQ Mem A/B, Vertical Scale, Table, Focus */}
          <div className="flex items-center gap-2.5 flex-wrap">
            {/* AutoEq Intensity */}
            <div className="flex items-center gap-2 w-[176px]">
              <div className="flex-1">
                <SoftSlider
                  compact
                  tone="ink"
                  label="Intensité"
                  valueText={`${Math.round(dsp.autoeq_intensity_pct)}%`}
                  min={0}
                  max={100}
                  step={1}
                  defaultValue={100}
                  value={dsp.autoeq_intensity_pct}
                  onDragStart={() => {
                    sliderStartSnapRef.current = snapshotFromDsp(dsp);
                  }}
                  onChange={(v) => onPatchDsp({ autoeq_intensity_pct: v })}
                  onCommit={(v) => {
                    const start = sliderStartSnapRef.current ?? snapshotFromDsp(dsp);
                    sliderStartSnapRef.current = null;
                    commitHistoryTransition(start, { ...start, autoeq_intensity_pct: v });
                  }}
                />
              </div>
            </div>

            <div className="h-5 w-px bg-[var(--border-subtle)] hidden sm:block" />

            {/* Undo / Redo */}
            <div className="flex items-center gap-0.5" role="group" aria-label="Historique EQ">
              <button
                type="button"
                onClick={handleUndo}
                disabled={history.past.length === 0}
                aria-label="Annuler la dernière modification EQ (Ctrl+Z)"
                title="Annuler (Ctrl+Z)"
                className="btn-tactile flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-well)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={history.future.length === 0}
                aria-label="Rétablir la modification EQ (Ctrl+Shift+Z)"
                title="Rétablir (Ctrl+Shift+Z)"
                className="btn-tactile flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-well)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Local EQ Memory A/B */}
            <div
              className="flex items-center gap-1"
              title="Comparer deux réglages EQ/AutoEq locaux sans modifier le volume de référence ni les protections"
            >
              <SegmentedControl<'A' | 'B'>
                ariaLabel="Mémoires EQ locales A et B"
                size="xs"
                value={activeMemSlot}
                onChange={handleSwitchMemSlot}
                options={[
                  { value: 'A', label: 'Mém. A', activeTone: 'copper' },
                  {
                    value: 'B',
                    label: memPopulated.B ? 'Mém. B' : 'B (+)',
                    activeTone: 'copper',
                  },
                ]}
              />
              <button
                type="button"
                onClick={handleCopyMemToOther}
                aria-label={`Copier la mémoire EQ ${activeMemSlot} vers ${activeMemSlot === 'A' ? 'B' : 'A'}`}
                title={`Copier ${activeMemSlot} → ${activeMemSlot === 'A' ? 'B' : 'A'}`}
                className="btn-tactile flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <Copy className="h-3 w-3" />
              </button>
            </div>

            {/* Vertical Scale Selector */}
            <SegmentedControl<`${EqDbRange}`>
              ariaLabel="Échelle verticale en décibels"
              size="xs"
              value={`${dbRange}`}
              onChange={(v) => setDbRange(Number(v) as EqDbRange)}
              options={EQ_DB_RANGES.map((r) => ({
                value: `${r}` as `${EqDbRange}`,
                label: `±${r}`,
                title: `Échelle verticale ±${r} dB`,
              }))}
            />

            {/* Table & Focus Buttons */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-pressed={showBandTable}
                onClick={() => setShowBandTable((v) => !v)}
                className={`btn-tactile inline-flex h-7 items-center gap-1.5 rounded-lg border px-2 text-[11.5px] font-medium cursor-pointer ${
                  showBandTable
                    ? 'bg-[var(--bg-ink)] border-[var(--bg-ink)] text-[var(--text-on-ink)]'
                    : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
                title="Afficher / masquer le tableau complet des bandes EQ"
              >
                <Table2 className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Tableau</span>
              </button>

              {onToggleFocusMode && (
                <button
                  type="button"
                  aria-pressed={focusMode}
                  onClick={onToggleFocusMode}
                  className={`btn-tactile inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11.5px] font-medium cursor-pointer ${
                    focusMode
                      ? 'bg-[var(--accent-copper-soft)] border-[var(--accent-copper-border)] text-[var(--accent-copper-text)]'
                      : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                  title={focusMode ? 'Quitter le mode Focus (F)' : 'Maximiser l’égaliseur (F)'}
                >
                  {focusMode ? (
                    <Minimize2 className="h-3.5 w-3.5" />
                  ) : (
                    <Maximize2 className="h-3.5 w-3.5" />
                  )}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Full-Bleed Acoustic Display Canvas + Interactive Layers + Contextual Floating Inspector */}
        <div
          ref={canvasWrapRef}
          className="relative flex-1 min-h-[135px] sm:min-h-[180px] lg:min-h-[220px] bg-[var(--chart-bg)]"
        >
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onPointerLeave={() => {
              hoveredBandRef.current = null;
              pointerPosRef.current = null;
            }}
            onDoubleClick={handleDoubleClick}
            className="w-full h-full block cursor-crosshair"
          />

          {/* Interactive Top-Right Layer Toggles (Color + Line Style differentiation) */}
          <div className="absolute top-2.5 right-3 flex flex-wrap items-center justify-end gap-1.5">
            <div
              role="group"
              aria-label="Couches de courbes EQ"
              className="flex items-center gap-0.5 rounded-lg bg-[var(--chart-tag-bg)] px-1.5 py-0.5 text-[11px] border border-[var(--chart-tag-border)]"
            >
              <button
                type="button"
                aria-pressed={showTotal}
                onClick={() => setShowTotal((v) => !v)}
                className={`btn-tactile inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 font-medium cursor-pointer ${
                  showTotal
                    ? 'text-[var(--accent-copper-text)] bg-[var(--accent-copper-soft)]'
                    : 'text-[var(--text-muted)] line-through'
                }`}
                title="Courbe acoustique totale résultante (AutoEq + Manuel + ISO-226)"
              >
                <span className="w-3 border-t-2 border-[var(--curve-total)]" />
                <span>Totale</span>
              </button>

              <button
                type="button"
                aria-pressed={showAutoEq}
                onClick={() => setShowAutoEq((v) => !v)}
                className={`btn-tactile inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 font-medium cursor-pointer ${
                  showAutoEq
                    ? 'text-[var(--text-primary)] bg-[var(--bg-hover)]'
                    : 'text-[var(--text-muted)] line-through'
                }`}
                title="Courbe de calibration casque AutoEq"
              >
                <span className="w-3 border-t-[1.5px] border-dashed border-[var(--text-secondary)]" />
                <span>AutoEq</span>
              </button>

              <button
                type="button"
                aria-pressed={showManual}
                onClick={() => setShowManual((v) => !v)}
                className={`btn-tactile inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 font-medium cursor-pointer ${
                  showManual
                    ? 'text-[var(--text-primary)] bg-[var(--bg-hover)]'
                    : 'text-[var(--text-muted)] line-through'
                }`}
                title="Courbe de vos bandes manuelles uniquement"
              >
                <span
                  className="w-3 border-t-[1.8px] border-dotted"
                  style={{ borderColor: 'var(--curve-manual)' }}
                />
                <span>Manuel</span>
              </button>

              <button
                type="button"
                aria-pressed={showBandCurve}
                onClick={() => setShowBandCurve((v) => !v)}
                className={`btn-tactile hidden sm:inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium cursor-pointer ${
                  showBandCurve
                    ? 'text-[var(--text-primary)] bg-[var(--bg-hover)]'
                    : 'text-[var(--text-muted)] line-through'
                }`}
                title="Contribution de la bande sélectionnée"
              >
                <span
                  className="h-2.5 w-2.5 rounded-sm"
                  style={{ backgroundColor: 'var(--curve-selected-fill)', border: '1px solid var(--curve-total)' }}
                />
                <span>Bande</span>
              </button>
            </div>

            {/* FFT & Peak Hold Controls */}
            {dsp.telemetry_enabled ? (
              <div className="flex items-center gap-0.5 rounded-lg bg-[var(--chart-tag-bg)] p-0.5 border border-[var(--chart-tag-border)] text-[10.5px]">
                <button
                  type="button"
                  aria-pressed={showFft}
                  onClick={() => setShowFft((v) => !v)}
                  className={`btn-tactile font-technical rounded px-1.5 py-0.5 cursor-pointer ${
                    showFft
                      ? 'bg-[var(--bg-ink)] text-[var(--text-on-ink)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                  title="Afficher / masquer le spectre FFT temps réel"
                >
                  FFT
                </button>
                {showFft && (
                  <>
                    <button
                      type="button"
                      aria-pressed={fftTiltEnabled}
                      onClick={() => setFftTiltEnabled((v) => !v)}
                      title="Pente psychoacoustique +4.5 dB/oct vs FFT plate"
                      className={`btn-tactile font-technical rounded px-1.5 py-0.5 cursor-pointer ${
                        fftTiltEnabled
                          ? 'bg-[var(--bg-well)] text-[var(--text-primary)] font-semibold'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {fftTiltEnabled ? 'Tilt 4.5' : 'Plat'}
                    </button>
                    <button
                      type="button"
                      aria-pressed={fftPeakHoldEnabled}
                      onClick={() => {
                        setFftPeakHoldEnabled((v) => !v);
                        peakHoldFftRef.current.fill(-96);
                      }}
                      title="Afficher / masquer l’enveloppe Peak Hold"
                      className={`btn-tactile font-technical rounded px-1.5 py-0.5 cursor-pointer ${
                        fftPeakHoldEnabled
                          ? 'bg-[var(--accent-copper-soft)] text-[var(--accent-copper-text)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      Crêtes
                    </button>
                  </>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onPatchDsp({ telemetry_enabled: true }, true);
                  void onPostAction('/api/telemetry', { enabled: true });
                }}
                className="btn-tactile rounded-lg bg-[var(--chart-tag-bg)] border border-[var(--chart-tag-border)] px-2 py-1 text-[10.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                title="Analyseur FFT en pause (Mode Éco actif) — cliquer pour réactiver"
              >
                Analyseur en pause (Mode Éco)
              </button>
            )}
          </div>

          {/* Contextual Floating Band Inspector (near selected node, clamped inside canvas) */}
          {selectedBand && showInspector && !isDraggingNode && inspectorPos && (
            <div
              role="region"
              aria-label={`Inspecteur bande ${selectedBandIndex + 1}`}
              style={{ left: inspectorPos.left, top: inspectorPos.top }}
              onPointerDown={(e) => e.stopPropagation()}
              className="studio-popover absolute z-20 w-[248px] rounded-xl p-2.5 flex flex-col gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-technical inline-flex h-5 w-5 items-center justify-center rounded bg-[var(--accent-copper)] text-[10.5px] font-semibold text-[var(--text-on-copper)] shrink-0">
                    {selectedBandIndex + 1}
                  </span>
                  <span className="font-technical text-[11px] font-medium text-[var(--text-secondary)] truncate">
                    {formatFreq(selectedBand.freq_hz)} {freqToNote(selectedBand.freq_hz)}
                  </span>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <ToggleSwitch
                    size="sm"
                    tone="copper"
                    label={`Activer la bande ${selectedBandIndex + 1}`}
                    checked={selectedBand.enabled}
                    onChange={(enabled) => updateBand(selectedBand.id, { enabled }, true, true)}
                  />
                  <button
                    type="button"
                    aria-label="Masquer l’inspecteur flottant"
                    onClick={() => setShowInspector(false)}
                    className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                    title="Masquer l’inspecteur flottant"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <select
                  aria-label="Type de filtre de la bande sélectionnée"
                  value={selectedBand.ftype}
                  onChange={(e) =>
                    updateBand(selectedBand.id, { ftype: e.target.value as FilterType }, true, true)
                  }
                  className="col-span-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11.5px] font-medium text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)] cursor-pointer"
                >
                  {FILTER_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                <label className="flex items-center justify-between gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px]">
                  <span className="text-[var(--text-muted)]">Hz</span>
                  <input
                    type="number"
                    min={20}
                    max={20000}
                    step={5}
                    value={Math.round(selectedBand.freq_hz)}
                    onChange={(e) => {
                      const v = Math.min(20000, Math.max(20, Number(e.target.value) || 20));
                      updateBand(selectedBand.id, { freq_hz: v }, false, true);
                    }}
                    className="font-technical w-14 bg-transparent text-right font-medium text-[var(--text-primary)] outline-none"
                  />
                </label>

                <label
                  className={`flex items-center justify-between gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] ${
                    filterSupportsGain(selectedBand.ftype) ? '' : 'opacity-45'
                  }`}
                >
                  <span className="text-[var(--text-muted)]">dB</span>
                  <input
                    type="number"
                    min={-18}
                    max={18}
                    step={0.1}
                    disabled={!filterSupportsGain(selectedBand.ftype)}
                    value={filterSupportsGain(selectedBand.ftype) ? selectedBand.gain_db : 0}
                    onChange={(e) => {
                      const parsed = Number(e.target.value);
                      if (!Number.isFinite(parsed)) return;
                      const v = Math.min(18, Math.max(-18, parsed));
                      updateBand(selectedBand.id, { gain_db: Number(v.toFixed(1)) }, false, true);
                    }}
                    className="font-technical w-12 bg-transparent text-right font-medium text-[var(--accent-copper-text)] outline-none"
                  />
                </label>

                <div className="flex items-center justify-between gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px]">
                  <span className="inline-flex items-center gap-0.5 text-[var(--text-muted)]">
                    Q <InfoTip term="Q" align="right" />
                  </span>
                  <input
                    type="number"
                    aria-label="Facteur Q"
                    min={0.2}
                    max={15}
                    step={0.05}
                    value={selectedBand.q}
                    onChange={(e) => {
                      const parsed = Number(e.target.value);
                      if (!Number.isFinite(parsed)) return;
                      const v = Math.min(15, Math.max(0.2, parsed));
                      updateBand(selectedBand.id, { q: Number(v.toFixed(2)) }, false, true);
                    }}
                    className="font-technical w-12 bg-transparent text-right font-medium text-[var(--text-primary)] outline-none"
                  />
                </div>

                <div className="flex items-center justify-end gap-1">
                  <button
                    type="button"
                    onClick={() => updateBand(selectedBand.id, { gain_db: 0.0 }, true, true)}
                    disabled={!filterSupportsGain(selectedBand.ftype)}
                    className="btn-tactile flex-1 h-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                    title="Remettre cette bande à 0.0 dB (Alt+clic)"
                  >
                    0 dB
                  </button>
                  {dsp.user_eq_bands.length > 1 && (
                    <button
                      type="button"
                      aria-label="Supprimer cette bande"
                      onClick={() => removeBand(selectedBand.id)}
                      className="btn-icon-destructive flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--accent-crimson-soft)] hover:text-[var(--accent-crimson)] cursor-pointer"
                      title="Supprimer cette bande"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Band Bar (Always Accessible Fallback & Sync) */}
        <div className="px-3 sm:px-4 py-2 bg-[var(--bg-surface)] flex flex-wrap items-center justify-between gap-2.5">
          {/* Band Pills */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {dsp.user_eq_bands.map((b, idx) => {
              const isSel = b.id === selectedBand?.id;
              const isBoostOrCut = Math.abs(b.gain_db) >= 0.05;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setSelectedBandId(b.id)}
                  title={`Bande ${idx + 1} : ${formatFreq(b.freq_hz)}, ${b.gain_db > 0 ? '+' : ''}${b.gain_db.toFixed(1)} dB, Q ${b.q.toFixed(2)}`}
                  className={`btn-tactile font-technical inline-flex items-center gap-1 h-7 min-w-7 px-2 rounded-md text-[11px] font-medium cursor-pointer border ${
                    isSel
                      ? 'bg-[var(--accent-copper)] text-[var(--text-on-copper)] border-[var(--accent-copper)]'
                      : b.enabled
                      ? 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                      : 'bg-transparent border-transparent text-[var(--text-muted)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <span>{idx + 1}</span>
                  {isBoostOrCut && !isSel && (
                    <span className="text-[10px] text-[var(--accent-copper-text)]">
                      {b.gain_db > 0 ? '+' : ''}
                      {b.gain_db.toFixed(1)}
                    </span>
                  )}
                </button>
              );
            })}

            {dsp.user_eq_bands.length < 12 && (
              <button
                type="button"
                aria-label="Ajouter une bande EQ"
                onClick={() => addBand(1000, 0)}
                className="btn-tactile btn-icon-add inline-flex h-7 w-7 items-center justify-center rounded-md border border-dashed border-[var(--border-strong)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                title="Ajouter une bande EQ (ou double-clic sur le graphe)"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Selected Band Inline Controls + Reset All + Floating Inspector Toggle */}
          {selectedBand && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <ToggleSwitch
                  size="sm"
                  tone="copper"
                  label={`Activer bande ${selectedBandIndex + 1}`}
                  checked={selectedBand.enabled}
                  onChange={(enabled) => updateBand(selectedBand.id, { enabled }, true, true)}
                />
                <span className="text-[11.5px] text-[var(--text-secondary)]">
                  {selectedBand.enabled ? 'Active' : 'Off'}
                </span>
              </div>

              <div className="relative flex items-center">
                <select
                  aria-label="Type de filtre"
                  value={selectedBand.ftype}
                  onChange={(e) =>
                    updateBand(selectedBand.id, { ftype: e.target.value as FilterType }, true, true)
                  }
                  className="appearance-none rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] pl-2.5 pr-6 py-1 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)] cursor-pointer"
                >
                  {FILTER_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2 h-3 w-3 text-[var(--text-muted)]" />
              </div>

              <label className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-xs">
                <span className="text-[11px] text-[var(--text-muted)]">Hz</span>
                <input
                  type="number"
                  min={20}
                  max={20000}
                  step={5}
                  value={Math.round(selectedBand.freq_hz)}
                  onChange={(e) => {
                    const v = Math.min(20000, Math.max(20, Number(e.target.value) || 20));
                    updateBand(selectedBand.id, { freq_hz: v }, false, true);
                  }}
                  className="font-technical w-14 bg-transparent text-[11.5px] font-medium text-[var(--text-primary)] outline-none text-right"
                />
              </label>

              <label
                className={`flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-xs ${
                  filterSupportsGain(selectedBand.ftype) ? '' : 'opacity-45'
                }`}
              >
                <span className="text-[11px] text-[var(--text-muted)]">dB</span>
                <input
                  type="number"
                  min={-18}
                  max={18}
                  step={0.1}
                  disabled={!filterSupportsGain(selectedBand.ftype)}
                  value={filterSupportsGain(selectedBand.ftype) ? selectedBand.gain_db : 0}
                  onChange={(e) => {
                    const parsed = Number(e.target.value);
                    if (!Number.isFinite(parsed)) return;
                    const v = Math.min(18, Math.max(-18, parsed));
                    updateBand(selectedBand.id, { gain_db: Number(v.toFixed(1)) }, false, true);
                  }}
                  className="font-technical w-12 bg-transparent text-[11.5px] font-medium text-[var(--accent-copper-text)] outline-none text-right"
                />
              </label>

              <label className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-xs">
                <span className="text-[11px] text-[var(--text-muted)]">Q</span>
                <input
                  type="number"
                  min={0.2}
                  max={15}
                  step={0.05}
                  value={selectedBand.q}
                  onChange={(e) => {
                    const parsed = Number(e.target.value);
                    if (!Number.isFinite(parsed)) return;
                    const v = Math.min(15, Math.max(0.2, parsed));
                    updateBand(selectedBand.id, { q: Number(v.toFixed(2)) }, false, true);
                  }}
                  className="font-technical w-12 bg-transparent text-[11.5px] font-medium text-[var(--text-primary)] outline-none text-right"
                />
              </label>

              {!showInspector && (
                <button
                  type="button"
                  onClick={() => setShowInspector(true)}
                  className="btn-tactile inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  title="Réafficher l’inspecteur flottant"
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  <span className="hidden lg:inline">Inspecteur</span>
                </button>
              )}

              {anyUserGainModified && (
                <button
                  type="button"
                  onClick={resetAllBandsToZero}
                  className="btn-tactile inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  title="Remettre toutes les bandes manuelles à 0.0 dB"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span className="hidden xl:inline">Plat</span>
                </button>
              )}

              {dsp.user_eq_bands.length > 1 && (
                <button
                  type="button"
                  aria-label="Supprimer la bande sélectionnée"
                  onClick={() => removeBand(selectedBand.id)}
                  className="btn-icon-destructive flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--accent-crimson-soft)] hover:text-[var(--accent-crimson)] cursor-pointer"
                  title="Supprimer cette bande"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Collapsible Full Band Table */}
        <SmoothCollapse open={showBandTable}>
          <EqBandTable
            bands={dsp.user_eq_bands}
            selectedBandId={selectedBand?.id ?? null}
            onSelectBand={(id) => setSelectedBandId(id)}
            onUpdateBand={updateBand}
            onAddBand={() => addBand(1000, 0)}
            onRemoveBand={removeBand}
          />
        </SmoothCollapse>
      </section>
    </div>
  );
};
