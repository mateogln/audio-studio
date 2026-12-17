import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, FileUp, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type { AutoEqProfile, DspState, FilterBand, FilterType, PresetItem, TelemetryFrame } from '../types';
import { evalBandsMagnitudeDb } from '../utils/biquadPlot';
import { SoftSlider, ToggleSwitch } from './ui/Controls';

interface Props {
  dsp: DspState;
  presets: PresetItem[];
  autoeqProfiles: AutoEqProfile[];
  telemetryRef: React.MutableRefObject<TelemetryFrame | null>;
  onPatchDsp: (patch: Partial<DspState>, immediate?: boolean) => void;
  onPostAction: (url: string, body?: unknown) => Promise<unknown>;
  onOpenImportAutoEq: () => void;
}

const MIN_F = 20;
const MAX_F = 20000;
const MIN_DB = -18;
const MAX_DB = 18;
const LOG_MIN = Math.log10(MIN_F);
const LOG_MAX = Math.log10(MAX_F);

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function freqToNote(hz: number): string {
  if (hz < 16 || hz > 22000) return '';
  const midi = Math.round(69 + 12 * Math.log2(hz / 440));
  const note = NOTE_NAMES[((midi % 12) + 12) % 12];
  const octave = Math.floor(midi / 12) - 1;
  return `${note}${octave}`;
}

function freqToX(f: number, w: number): number {
  const norm = (Math.log10(Math.min(MAX_F, Math.max(MIN_F, f))) - LOG_MIN) / (LOG_MAX - LOG_MIN);
  return norm * w;
}

function xToFreq(x: number, w: number): number {
  const norm = Math.min(1, Math.max(0, x / w));
  return Math.pow(10, LOG_MIN + norm * (LOG_MAX - LOG_MIN));
}

function dbToY(db: number, h: number): number {
  const norm = (MAX_DB - Math.min(MAX_DB, Math.max(MIN_DB, db))) / (MAX_DB - MIN_DB);
  return norm * h;
}

function yToDb(y: number, h: number): number {
  const norm = Math.min(1, Math.max(0, y / h));
  return MAX_DB - norm * (MAX_DB - MIN_DB);
}

function formatFreq(hz: number): string {
  if (hz >= 1000) return `${(hz / 1000).toFixed(hz >= 10000 ? 1 : 2).replace(/\.?0+$/, '')} kHz`;
  return `${Math.round(hz)} Hz`;
}

/**
 * Draw a smooth organic quadratic-spline path through (xs, ys) points.
 * Eliminates jagged polygonal sawtooth peaks for a FabFilter Pro-Q style spectrum.
 */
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

/**
 * Adaptive spatial smoothing across log-spaced bins:
 * smooths away 2048-pt FFT low-frequency bin repetition (20–280 Hz staircase)
 * while preserving crisp surgical detail in mids & highs.
 */
function smoothSpectrumSpatial(src: Float32Array, dst: Float32Array, n: number) {
  for (let i = 0; i < n; i++) {
    // Low bins (0..42 => 20..260 Hz) get a 3-bin radius Gaussian kernel;
    // mid bins (43..78 => 260..1.8 kHz) get a 2-bin kernel; highs get a gentle 1-bin polish.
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
  onPatchDsp,
  onPostAction,
  onOpenImportAutoEq,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [selectedBandId, setSelectedBandId] = useState<string | null>(
    dsp.user_eq_bands[0]?.id ?? null
  );
  const [refreshing, setRefreshing] = useState(false);
  const [fftTiltEnabled, setFftTiltEnabled] = useState(true);
  const [fftPeakHoldEnabled, setFftPeakHoldEnabled] = useState(true);

  const fftTiltRef = useRef(fftTiltEnabled);
  fftTiltRef.current = fftTiltEnabled;
  const fftPeakHoldRef = useRef(fftPeakHoldEnabled);
  fftPeakHoldRef.current = fftPeakHoldEnabled;

  const draggingRef = useRef<{ bandId: string; mode: 'xy' | 'q' } | null>(null);
  const hoveredBandRef = useRef<string | null>(null);
  const pointerPosRef = useRef<{ x: number; y: number } | null>(null);

  // High-precision FFT buffers (raw ballistic, spatial-smoothed, peak-hold + timestamps)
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
      arr.push(Math.pow(10, LOG_MIN + (i / (n - 1)) * (LOG_MAX - LOG_MIN)));
    }
    return arr;
  }, []);

  // Precompute 128 log FFT frequencies & +4.5 dB/oct psychoacoustic tilt table around 1 kHz
  const fftBinMeta = useMemo(() => {
    const freqs = new Float32Array(128);
    const tilt45 = new Float32Array(128);
    for (let i = 0; i < 128; i++) {
      const f = Math.pow(10, LOG_MIN + (i / 127) * (LOG_MAX - LOG_MIN));
      freqs[i] = f;
      // FabFilter Pro-Q standard +4.5 dB/oct tilt pivoted around 1 kHz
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

  // Fine-tune selected EQ band with Arrow keys (pro-audio keyboard craft)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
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
        const step = e.shiftKey ? 0.1 : 0.5;
        const delta = e.key === 'ArrowUp' ? step : -step;
        const nextGain = Math.min(18, Math.max(-18, Number((curBand.gain_db + delta).toFixed(1))));
        const nextBands = dspRef.current.user_eq_bands.map((b) =>
          b.id === curBand.id ? { ...b, gain_db: nextGain, enabled: true } : b
        );
        onPatchDsp({ user_eq_bands: nextBands }, false);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const factor = e.shiftKey ? 1.015 : 1.05;
        const mult = e.key === 'ArrowRight' ? factor : 1 / factor;
        const nextFreq = Math.min(20000, Math.max(20, Math.round(curBand.freq_hz * mult)));
        const nextBands = dspRef.current.user_eq_bands.map((b) =>
          b.id === curBand.id ? { ...b, freq_hz: nextFreq, enabled: true } : b
        );
        onPatchDsp({ user_eq_bands: nextBands }, false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onPatchDsp]);

  // 60fps Precision Acoustic Instrument Canvas with Mastering-Grade FFT
  useEffect(() => {
    let rafId = 0;
    let lastNow = performance.now();
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const render = (now: number) => {
      const dtSec = Math.min(0.05, Math.max(0.004, (now - lastNow) / 1000));
      lastNow = now;

      const canvas = canvasRef.current;
      if (canvas) {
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

          // 1. Matte Warm Paper Instrument Field
          ctx.fillStyle = '#FAF9F6';
          ctx.fillRect(0, 0, w, h);

          // Logarithmic Frequency Grid
          const freqMarks = [20, 30, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
          ctx.font = '500 10px "IBM Plex Mono", ui-monospace, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'alphabetic';
          for (const f of freqMarks) {
            const x = freqToX(f, w);
            const isDecade = f === 100 || f === 1000 || f === 10000;
            ctx.strokeStyle = isDecade ? 'rgba(21, 23, 26, 0.085)' : 'rgba(21, 23, 26, 0.036)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h);
            ctx.stroke();

            if (f !== 20 && f !== 20000) {
              ctx.fillStyle = isDecade ? 'rgba(92, 96, 105, 0.85)' : 'rgba(142, 146, 155, 0.72)';
              const label = f >= 1000 ? `${f / 1000}k` : `${f}`;
              ctx.fillText(label, x, h - 9);
            }
          }

          // Horizontal EQ dB Grid (Left scale)
          const dbMarks = [-12, -6, 0, 6, 12];
          ctx.textAlign = 'left';
          for (const db of dbMarks) {
            const y = dbToY(db, h);
            ctx.strokeStyle = db === 0 ? 'rgba(21, 23, 26, 0.16)' : 'rgba(21, 23, 26, 0.045)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
            ctx.fillStyle = db === 0 ? 'rgba(55, 59, 66, 0.82)' : 'rgba(142, 146, 155, 0.72)';
            ctx.fillText(`${db > 0 ? '+' : ''}${db}`, 12, y - 4);
          }

          // 2. Mastering-Grade Real-Time FFT Spectrum Analyzer (Non-Eco Mode)
          const tel = telemetryRef.current;
          if (dspRef.current.telemetry_enabled && tel && tel.post_fft_db.length === 128) {
            const sPre = smoothedPreFftRef.current;
            const sPost = smoothedPostFftRef.current;
            const pkHold = peakHoldFftRef.current;
            const pkTs = peakHoldTsRef.current;
            const useTilt = fftTiltRef.current;
            const tiltArr = fftBinMeta.tilt45;
            const binFreqs = fftBinMeta.freqs;

            // Frame-rate independent audio ballistics (32ms attack, 230ms musical release)
            const attK = 1 - Math.exp(-dtSec / 0.032);
            const relK = 1 - Math.exp(-dtSec / 0.23);
            const peakDecayDb = 11.5 * dtSec;

            for (let i = 0; i < 128; i++) {
              const rawPre = tel.pre_fft_db[i] ?? -96;
              const rawPost = tel.post_fft_db[i] ?? -96;
              // Apply optional +4.5 dB/oct psychoacoustic tilt only above noise floor
              const tiltOffset = useTilt ? tiltArr[i] : 0;
              const tPre = rawPre > -90 ? rawPre + tiltOffset : -96;
              const tPost = rawPost > -90 ? rawPost + tiltOffset : -96;

              sPre[i] += (tPre - sPre[i]) * (tPre > sPre[i] ? attK : relK);
              sPost[i] += (tPost - sPost[i]) * (tPost > sPost[i] ? attK : relK);

              // True peak-hold envelope (550ms hold then smooth logarithmic decay)
              if (sPost[i] >= pkHold[i]) {
                pkHold[i] = sPost[i];
                pkTs[i] = now;
              } else if (now - pkTs[i] > 550) {
                pkHold[i] = Math.max(sPost[i], pkHold[i] - peakDecayDb);
              }
            }

            // Adaptive spatial de-staircasing (smooths low-end 2048pt bin repetition)
            const spPre = spatialPreRef.current;
            const spPost = spatialPostRef.current;
            const spPeak = spatialPeakRef.current;
            smoothSpectrumSpatial(sPre, spPre, 128);
            smoothSpectrumSpatial(sPost, spPost, 128);
            smoothSpectrumSpatial(pkHold, spPeak, 128);

            // Calibrated mastering spectrum window (-82 dB floor to -6 dB ceiling)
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

            // Quiet right-edge FFT dB scale ticks
            ctx.save();
            ctx.font = '500 9px "IBM Plex Mono", ui-monospace, monospace';
            ctx.textAlign = 'right';
            ctx.fillStyle = 'rgba(142, 146, 155, 0.58)';
            for (const fdb of [-18, -36, -54, -72]) {
              const fy = fftDbToY(fdb);
              if (fy > 34 && fy < h - 24) {
                ctx.fillText(`${fdb}`, w - 10, fy + 3);
              }
            }
            ctx.restore();

            // Pre-DSP Ghost Spline (subtle dashed contour)
            ctx.save();
            ctx.setLineDash([2.5, 3]);
            traceSmoothSpline(ctx, xs, ysPre, 128);
            ctx.strokeStyle = 'rgba(21, 23, 26, 0.2)';
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.restore();

            // Post-DSP Sculpted Gradient Fill (Smooth Organic Spline)
            traceSmoothSpline(ctx, xs, ysPost, 128, h);
            const grad = ctx.createLinearGradient(0, h * 0.1, 0, h);
            grad.addColorStop(0, 'rgba(24, 26, 31, 0.14)');
            grad.addColorStop(0.65, 'rgba(24, 26, 31, 0.055)');
            grad.addColorStop(1, 'rgba(24, 26, 31, 0.012)');
            ctx.fillStyle = grad;
            ctx.fill();

            // Post-DSP Crisp Spline Stroke
            traceSmoothSpline(ctx, xs, ysPost, 128);
            ctx.strokeStyle = 'rgba(24, 26, 31, 0.44)';
            ctx.lineWidth = 1.3;
            ctx.lineJoin = 'round';
            ctx.stroke();

            // Peak-Hold Envelope Spline (Fine Matte Copper Trace)
            if (fftPeakHoldRef.current) {
              traceSmoothSpline(ctx, xs, ysPeak, 128);
              ctx.strokeStyle = 'rgba(194, 89, 26, 0.34)';
              ctx.lineWidth = 1;
              ctx.stroke();
            }
          }

          // Smooth Curve Morphing (1:1 immediate during drag, crisp fluid lerp on preset/button changes)
          const { aeqDb: targetAeq, totDb: targetTot, selDb: targetSel } = curvesRef.current;
          const nPts = sampleFreqs.length;
          const isDirectDrag = Boolean(draggingRef.current) || prefersReduced;
          const lerpAlpha = isDirectDrag ? 1.0 : 1 - Math.exp(-dtSec / 0.055);

          if (!animTotDbRef.current || animTotDbRef.current.length !== nPts) {
            animTotDbRef.current = new Float64Array(targetTot);
            animAeqDbRef.current = new Float64Array(targetAeq);
            animSelDbRef.current = targetSel ? new Float64Array(targetSel) : new Float64Array(nPts);
          } else {
            const curTot = animTotDbRef.current;
            const curAeq = animAeqDbRef.current!;
            const curSel = animSelDbRef.current!;
            for (let i = 0; i < nPts; i++) {
              curTot[i] += (targetTot[i] - curTot[i]) * lerpAlpha;
              curAeq[i] += (targetAeq[i] - curAeq[i]) * lerpAlpha;
              const sTarget = targetSel ? targetSel[i] : 0;
              curSel[i] += (sTarget - curSel[i]) * lerpAlpha;
            }
          }

          const aeqDb = animAeqDbRef.current!;
          const totDb = animTotDbRef.current!;
          const selDb = targetSel ? animSelDbRef.current! : null;
          const yZero = dbToY(0, h);

          // 3. Selected Band Bell Fill (Subtle Matte Copper Wash)
          if (selDb) {
            ctx.beginPath();
            ctx.moveTo(0, yZero);
            for (let i = 0; i < nPts; i++) {
              ctx.lineTo(freqToX(sampleFreqs[i], w), dbToY(selDb[i], h));
            }
            ctx.lineTo(w, yZero);
            ctx.closePath();
            ctx.fillStyle = 'rgba(194, 89, 26, 0.08)';
            ctx.fill();
          }

          // 4. AutoEq Reference Curve (Restrained Dashed Graphite)
          if (dspRef.current.autoeq_intensity_pct > 0) {
            ctx.save();
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            for (let i = 0; i < nPts; i++) {
              const x = freqToX(sampleFreqs[i], w);
              const y = dbToY(aeqDb[i], h);
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.strokeStyle = 'rgba(21, 23, 26, 0.36)';
            ctx.lineWidth = 1.4;
            ctx.stroke();
            ctx.restore();
          }

          // 5. Total Resultant Response Curve (Signature Matte Copper)
          const isDspActive = dspRef.current.bypass_mode === 'off';
          ctx.beginPath();
          ctx.moveTo(0, yZero);
          for (let i = 0; i < nPts; i++) {
            ctx.lineTo(freqToX(sampleFreqs[i], w), dbToY(totDb[i], h));
          }
          ctx.lineTo(w, yZero);
          ctx.closePath();
          ctx.fillStyle = isDspActive ? 'rgba(194, 89, 26, 0.045)' : 'rgba(21, 23, 26, 0.03)';
          ctx.fill();

          ctx.beginPath();
          for (let i = 0; i < nPts; i++) {
            const x = freqToX(sampleFreqs[i], w);
            const y = dbToY(totDb[i], h);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = isDspActive ? '#C2591A' : '#A2A6AF';
          ctx.lineWidth = 2.2;
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.stroke();

          // 6. Subtle FabFilter-Style Hover Hairline Crosshair + Musical Note Readout
          const ptr = pointerPosRef.current;
          if (ptr && !draggingRef.current) {
            ctx.save();
            ctx.strokeStyle = 'rgba(21, 23, 26, 0.075)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(ptr.x, 0);
            ctx.lineTo(ptr.x, h);
            ctx.moveTo(0, ptr.y);
            ctx.lineTo(w, ptr.y);
            ctx.stroke();

            const hovFreq = xToFreq(ptr.x, w);
            const hovDb = yToDb(ptr.y, h);
            const note = freqToNote(hovFreq);
            const readout = `${formatFreq(hovFreq)}${note ? ` (${note})` : ''} · ${
              hovDb >= 0 ? '+' : ''
            }${hovDb.toFixed(1)} dB`;

            ctx.font = '500 10px "IBM Plex Mono", ui-monospace, monospace';
            const rw = ctx.measureText(readout).width + 14;
            const rx = w - rw - 10;
            const ry = h - 29;
            ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
            ctx.beginPath();
            ctx.roundRect(rx, ry, rw, 20, 5);
            ctx.fill();
            ctx.strokeStyle = 'rgba(21, 23, 26, 0.09)';
            ctx.stroke();

            ctx.fillStyle = '#3D4047';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(readout, rx + rw / 2, ry + 10.5);
            ctx.restore();
          }

          // 7. Precision Hardware EQ Band Nodes (White/Ink + Active Copper)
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
              st = { freq: b.freq_hz, gain: b.gain_db, halo: isSel ? 1 : 0, radius: isSel ? 9.5 : 8 };
              animMap.set(b.id, st);
            } else {
              const posAlpha = isDragging || prefersReduced ? 1.0 : lerpAlpha;
              st.freq += (b.freq_hz - st.freq) * posAlpha;
              st.gain += (b.gain_db - st.gain) * posAlpha;
              const targetHalo = isDragging ? 1.25 : isSel || isHov ? 1.0 : 0.0;
              const targetRadius = isDragging ? 10.5 : isSel ? 9.5 : isHov ? 8.8 : 8;
              const uiAlpha = prefersReduced ? 1.0 : 1 - Math.exp(-dtSec / 0.045);
              st.halo += (targetHalo - st.halo) * uiAlpha;
              st.radius += (targetRadius - st.radius) * uiAlpha;
            }

            const x = freqToX(st.freq, w);
            const y = dbToY(st.gain, h);

            if (st.halo > 0.02) {
              ctx.save();
              ctx.beginPath();
              ctx.arc(x, y, 9.5 + st.halo * 6, 0, Math.PI * 2);
              ctx.fillStyle = isSel || isDragging ? '#C2591A' : '#181A1F';
              ctx.globalAlpha = Math.min(0.15, st.halo * 0.11);
              ctx.fill();
              ctx.restore();
            }

            ctx.save();
            ctx.shadowColor = 'rgba(21, 23, 26, 0.14)';
            ctx.shadowBlur = isSel || isDragging ? 6 : 3;
            ctx.shadowOffsetY = 1.5;

            ctx.beginPath();
            ctx.arc(x, y, st.radius, 0, Math.PI * 2);
            ctx.fillStyle = !b.enabled
              ? '#E4E1D8'
              : isSel || isDragging
              ? '#C2591A'
              : '#FFFFFF';
            ctx.fill();
            ctx.restore();

            ctx.lineWidth = isSel || isDragging ? 2 : 1.5;
            ctx.strokeStyle = !b.enabled
              ? '#C8C4BC'
              : isSel || isDragging
              ? '#FFFFFF'
              : '#181A1F';
            ctx.stroke();

            ctx.fillStyle = !b.enabled
              ? '#8E929B'
              : isSel || isDragging
              ? '#FFFFFF'
              : '#15171A';
            ctx.font = '600 9.5px "IBM Plex Mono", ui-monospace, monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(idx + 1), x, y + 0.5);

            // Floating readout tag while dragging (with musical note)
            if (isDragging) {
              const note = freqToNote(b.freq_hz);
              const label = `${formatFreq(b.freq_hz)}${note ? ` ${note}` : ''} · ${
                b.gain_db > 0 ? '+' : ''
              }${b.gain_db.toFixed(1)} dB · Q ${b.q.toFixed(2)}`;
              ctx.font = '500 10.5px "IBM Plex Mono", ui-monospace, monospace';
              const tw = ctx.measureText(label).width;
              const pw = tw + 16;
              const ph = 24;
              const px = Math.min(w - pw - 10, Math.max(10, x - pw / 2));
              const py = y < 44 ? y + 20 : y - ph - 16;

              ctx.save();
              ctx.shadowColor = 'rgba(21, 23, 26, 0.14)';
              ctx.shadowBlur = 10;
              ctx.shadowOffsetY = 2;
              ctx.fillStyle = '#181A1F';
              ctx.beginPath();
              ctx.roundRect(px, py, pw, ph, 6);
              ctx.fill();
              ctx.restore();

              ctx.fillStyle = '#FFFFFF';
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

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [sampleFreqs, fftBinMeta, telemetryRef]);

  const updateBand = (bandId: string, patch: Partial<FilterBand>, immediate = false) => {
    const nextBands = dsp.user_eq_bands.map((b) => (b.id === bandId ? { ...b, ...patch } : b));
    onPatchDsp({ user_eq_bands: nextBands }, immediate);
  };

  const addBand = (freq = 1000, gain = 0) => {
    if (dsp.user_eq_bands.length >= 12) return;
    const newId = `ueq_${Date.now()}`;
    const newBand: FilterBand = {
      id: newId,
      enabled: true,
      ftype: 'PK',
      freq_hz: Math.round(freq),
      gain_db: Number(gain.toFixed(1)),
      q: 1.4,
    };
    setSelectedBandId(newId);
    onPatchDsp({ user_eq_bands: [...dsp.user_eq_bands, newBand] }, true);
  };

  const removeBand = (bandId: string) => {
    if (dsp.user_eq_bands.length <= 1) return;
    const next = dsp.user_eq_bands.filter((b) => b.id !== bandId);
    setSelectedBandId(next[0]?.id ?? null);
    onPatchDsp({ user_eq_bands: next }, true);
  };

  const hitTestBand = (px: number, py: number, w: number, h: number): string | null => {
    let hitId: string | null = null;
    let minDist = 20;
    for (const b of dsp.user_eq_bands) {
      const bx = freqToX(b.freq_hz, w);
      const by = dbToY(b.gain_db, h);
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
        // Alt+Click on any node resets gain to 0.0 dB (pro-audio shortcut)
        updateBand(hitId, { gain_db: 0.0 }, true);
        return;
      }
      setSelectedBandId(hitId);
      draggingRef.current = { bandId: hitId, mode: e.shiftKey ? 'q' : 'xy' };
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
      updateBand(drag.bandId, { q: Number(q.toFixed(2)) }, false);
    } else {
      const freq = Math.round(xToFreq(px, rect.width));
      const gain = Number(yToDb(py, rect.height).toFixed(1));
      updateBand(drag.bandId, { freq_hz: freq, gain_db: gain, enabled: true }, false);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (draggingRef.current && canvasRef.current) {
      draggingRef.current = null;
      canvasRef.current.releasePointerCapture(e.pointerId);
      canvasRef.current.style.cursor = 'crosshair';
      onPatchDsp({ user_eq_bands: dsp.user_eq_bands }, true);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (!selectedBand) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 1.12 : 0.89;
    const nextQ = Math.min(15, Math.max(0.2, selectedBand.q * delta));
    updateBand(selectedBand.id, { q: Number(nextQ.toFixed(2)) }, false);
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;

    const hitId = hitTestBand(px, py, rect.width, rect.height);
    if (hitId) {
      updateBand(hitId, { gain_db: 0.0 }, true);
      return;
    }
    addBand(xToFreq(px, rect.width), yToDb(py, rect.height));
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-3">
      {/* Quiet Quick-Preset Strip (Zero-Latency Optimistic Switching) */}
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
                  ? 'bg-[#181A1F] text-white border-[#181A1F]'
                  : 'bg-white/75 text-[#5C6069] border-black/8 hover:bg-white hover:text-[#15171A]'
              }`}
            >
              {p.builtin ? p.name : `★ ${p.name}`}
            </button>
          );
        })}
      </div>

      {/* Unified Architectural EQ Instrument Panel */}
      <section className="studio-card rounded-xl flex flex-col divide-y divide-black/7 min-h-0 flex-1 overflow-hidden">
        {/* Top AutoEq Toolbar */}
        <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 bg-white">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="text-xs font-semibold text-[#15171A]">AutoEq</span>

            <div className="relative flex items-center">
              <select
                value={dsp.autoeq_profile_id}
                onChange={(e) => onPatchDsp({ autoeq_profile_id: e.target.value }, true)}
                className="appearance-none rounded-lg border border-black/9 bg-[#FAF9F6] hover:border-black/18 pl-2.5 pr-7 py-1 text-xs font-medium text-[#15171A] outline-none focus:border-black/30 cursor-pointer max-w-[300px] truncate transition-colors"
              >
                {autoeqProfiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-[#8E929B]" />
            </div>

            <button
              type="button"
              onClick={onOpenImportAutoEq}
              className="btn-tactile btn-icon-up inline-flex items-center gap-1.5 rounded-lg border border-black/9 bg-white hover:bg-[#FAF9F6] px-2.5 py-1 text-xs font-medium text-[#3D4047] hover:text-[#15171A] cursor-pointer"
              title="Importer un profil ParametricEQ.txt pour n'importe quel casque"
            >
              <FileUp className="h-3.5 w-3.5 text-[#5C6069]" />
              <span>Importer .txt</span>
            </button>

            <button
              type="button"
              onClick={async () => {
                setRefreshing(true);
                try {
                  await onPostAction('/api/autoeq/refresh');
                } finally {
                  setRefreshing(false);
                }
              }}
              className="btn-tactile btn-icon-refresh inline-flex h-7 w-7 items-center justify-center rounded-lg border border-black/9 bg-white hover:bg-[#FAF9F6] text-[#5C6069] hover:text-[#15171A] cursor-pointer"
              title="Actualiser le profil Rtings WH-1000XM2 depuis AutoEq GitHub"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin text-[#C2591A]' : ''}`} />
            </button>
          </div>

          {/* AutoEq Intensity Slider (Double-click resets to 100%) */}
          <div className="flex items-center gap-3 w-[210px]">
            <span className="text-xs text-[#5C6069] shrink-0">Intensité</span>
            <div className="flex-1">
              <SoftSlider
                tone="ink"
                min={0}
                max={100}
                step={1}
                defaultValue={100}
                value={dsp.autoeq_intensity_pct}
                onChange={(v) => onPatchDsp({ autoeq_intensity_pct: v })}
              />
            </div>
            <span className="font-technical text-[11px] font-medium text-[#15171A] w-9 text-right">
              {Math.round(dsp.autoeq_intensity_pct)}%
            </span>
          </div>
        </div>

        {/* Full-Bleed Acoustic Display Canvas */}
        <div className="relative flex-1 min-h-[260px] bg-[#FAF9F6]">
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={() => {
              hoveredBandRef.current = null;
              pointerPosRef.current = null;
            }}
            onWheel={handleWheel}
            onDoubleClick={handleDoubleClick}
            className="w-full h-full block cursor-crosshair"
          />

          {/* Quiet Top-Right Legend & Mastering FFT Micro-Controls */}
          <div className="absolute top-2.5 right-3 flex items-center gap-2">
            <div className="pointer-events-none flex items-center gap-2.5 rounded-md bg-white/90 px-2.5 py-1 text-[10.5px] border border-black/7">
              <span className="flex items-center gap-1.5 text-[#5C6069] font-medium">
                <span className="w-2.5 border-t border-dashed border-[#15171A]/45" />
                AutoEq
              </span>
              <span className="flex items-center gap-1.5 text-[#A84A12] font-medium">
                <span className="w-2.5 border-t-[1.8px] border-[#C2591A]" />
                Totale
              </span>
            </div>

            {dsp.telemetry_enabled && (
              <div className="flex items-center gap-1 rounded-md bg-white/90 p-0.5 border border-black/7 text-[10px]">
                <button
                  type="button"
                  onClick={() => setFftTiltEnabled((v) => !v)}
                  title="Pente psychoacoustique +4.5 dB/oct (standard studio FabFilter) vs FFT plate"
                  className={`btn-tactile font-technical rounded px-1.5 py-0.5 cursor-pointer transition-colors ${
                    fftTiltEnabled
                      ? 'bg-[#181A1F] text-white'
                      : 'text-[#666A73] hover:text-[#15171A]'
                  }`}
                >
                  {fftTiltEnabled ? 'Tilt 4.5' : 'Plat'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFftPeakHoldEnabled((v) => !v);
                    peakHoldFftRef.current.fill(-96);
                  }}
                  title="Afficher / masquer l'enveloppe de crêtes spectrales (Peak Hold)"
                  className={`btn-tactile font-technical rounded px-1.5 py-0.5 cursor-pointer transition-colors ${
                    fftPeakHoldEnabled
                      ? 'bg-[#FBF2EC] text-[#A84A12]'
                      : 'text-[#666A73] hover:text-[#15171A]'
                  }`}
                >
                  Crêtes
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Integrated Bottom Band Inspector Strip */}
        <div className="px-4 py-2.5 bg-[#FAF9F6] flex flex-wrap items-center justify-between gap-3">
          {/* Band Number Selector */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {dsp.user_eq_bands.map((b, idx) => {
              const isSel = b.id === selectedBand?.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setSelectedBandId(b.id)}
                  className={`btn-tactile font-technical inline-flex items-center justify-center h-7 min-w-7 px-2 rounded-md text-[11px] font-medium cursor-pointer border ${
                    isSel
                      ? 'bg-[#C2591A] text-white border-[#C2591A]'
                      : b.enabled
                      ? 'bg-white border-black/8 text-[#3D4047] hover:border-black/18'
                      : 'bg-transparent border-transparent text-[#A2A6AF] hover:bg-black/4'
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}

            {dsp.user_eq_bands.length < 12 && (
              <button
                type="button"
                onClick={() => addBand(1000, 0)}
                className="btn-tactile btn-icon-add inline-flex h-7 w-7 items-center justify-center rounded-md border border-dashed border-black/18 text-[#7B7F88] hover:border-black/35 hover:text-[#15171A] hover:bg-white cursor-pointer"
                title="Ajouter une bande EQ (ou double-clic sur le graphe)"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Selected Band Controls */}
          {selectedBand && (
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-2 pr-1">
                <ToggleSwitch
                  size="sm"
                  tone="copper"
                  checked={selectedBand.enabled}
                  onChange={(enabled) => updateBand(selectedBand.id, { enabled }, true)}
                  title="Activer ou désactiver cette bande"
                />
                <span className="text-xs text-[#5C6069] w-11">
                  {selectedBand.enabled ? 'Active' : 'Off'}
                </span>
              </div>

              <div className="relative flex items-center">
                <select
                  value={selectedBand.ftype}
                  onChange={(e) => updateBand(selectedBand.id, { ftype: e.target.value as FilterType }, true)}
                  className="appearance-none rounded-lg border border-black/9 bg-white pl-2.5 pr-7 py-1 text-xs font-medium text-[#15171A] outline-none focus:border-black/30 cursor-pointer transition-colors"
                >
                  <option value="PK">Cloche (Bell)</option>
                  <option value="LSC">Low-Shelf</option>
                  <option value="HSC">High-Shelf</option>
                  <option value="HP">Passe-Haut</option>
                  <option value="LP">Passe-Bas</option>
                  <option value="NO">Notch</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-2 h-3 w-3 text-[#8E929B]" />
              </div>

              <label className="flex items-center gap-1.5 rounded-lg border border-black/9 bg-white px-2.5 py-1 text-xs focus-within:border-black/30 transition-colors">
                <span className="text-[11px] text-[#8E929B]">Hz</span>
                <input
                  type="number"
                  min={20}
                  max={20000}
                  step={5}
                  value={Math.round(selectedBand.freq_hz)}
                  onChange={(e) => updateBand(selectedBand.id, { freq_hz: Number(e.target.value) || 20 })}
                  className="font-technical w-14 bg-transparent text-[11.5px] font-medium text-[#15171A] outline-none text-right"
                />
              </label>

              <label className="flex items-center gap-1.5 rounded-lg border border-black/9 bg-white px-2.5 py-1 text-xs focus-within:border-black/30 transition-colors">
                <span className="text-[11px] text-[#8E929B]">dB</span>
                <input
                  type="number"
                  min={-18}
                  max={18}
                  step={0.1}
                  value={selectedBand.gain_db}
                  onChange={(e) => updateBand(selectedBand.id, { gain_db: Number(e.target.value) })}
                  className="font-technical w-12 bg-transparent text-[11.5px] font-medium text-[#A84A12] outline-none text-right"
                />
              </label>

              <label className="flex items-center gap-1.5 rounded-lg border border-black/9 bg-white px-2.5 py-1 text-xs focus-within:border-black/30 transition-colors">
                <span className="text-[11px] text-[#8E929B]">Q</span>
                <input
                  type="number"
                  min={0.2}
                  max={15}
                  step={0.05}
                  value={selectedBand.q}
                  onChange={(e) => updateBand(selectedBand.id, { q: Number(e.target.value) || 0.7 })}
                  className="font-technical w-12 bg-transparent text-[11.5px] font-medium text-[#15171A] outline-none text-right"
                />
              </label>

              {dsp.user_eq_bands.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeBand(selectedBand.id)}
                  className="btn-icon-destructive flex h-7 w-7 items-center justify-center rounded-lg text-[#8E929B] hover:bg-[#FDF2F2] hover:text-[#B83232] cursor-pointer"
                  title="Supprimer cette bande"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
