import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Play, RotateCcw, RotateCw, Square } from 'lucide-react';
import type { ChannelName, DspState, HrirProfile, TelemetryFrame } from '../types';
import { readCanvasThemeTokens, type ResolvedTheme } from '../utils/theme';
import { SegmentedControl, SmoothCollapse } from './ui/Controls';

interface Props {
  dsp: DspState;
  hrirProfiles?: HrirProfile[];
  telemetryRef: React.MutableRefObject<TelemetryFrame | null>;
  resolvedTheme: ResolvedTheme;
  onPatchDsp: (patch: Partial<DspState>, immediate?: boolean) => void;
}

const SPEAKER_LAYOUT: { ch: ChannelName; label: string; baseAzDeg: number; radiusFrac: number }[] = [
  { ch: 'FL', label: 'FL', baseAzDeg: -30, radiusFrac: 0.76 },
  { ch: 'FC', label: 'FC', baseAzDeg: 0, radiusFrac: 0.79 },
  { ch: 'FR', label: 'FR', baseAzDeg: 30, radiusFrac: 0.76 },
  { ch: 'SL', label: 'SL', baseAzDeg: -100, radiusFrac: 0.78 },
  { ch: 'SR', label: 'SR', baseAzDeg: 100, radiusFrac: 0.78 },
  { ch: 'RL', label: 'RL', baseAzDeg: -145, radiusFrac: 0.78 },
  { ch: 'RR', label: 'RR', baseAzDeg: 145, radiusFrac: 0.78 },
  { ch: 'LFE', label: 'LFE', baseAzDeg: 18, radiusFrac: 0.5 },
];

const SWEEP_ORDER: ChannelName[] = ['FL', 'FC', 'FR', 'SR', 'RR', 'RL', 'SL', 'LFE'];
const MIXER_ORDER: ChannelName[] = ['FL', 'FR', 'FC', 'LFE', 'SL', 'SR', 'RL', 'RR'];

const ENGINE_LABELS: Record<DspState['spatial_engine'], string> = {
  direct: 'Direct 2.0',
  bs2b: 'BS2B',
  parametric: 'Param 3D',
  hrir: 'SOFA / HRIR',
};

const ANGULAR_TICKS = [
  { deg: 0, label: '0°' },
  { deg: 30, label: '+30°' },
  { deg: -30, label: '-30°' },
  { deg: 90, label: '+90°' },
  { deg: -90, label: '-90°' },
  { deg: 145, label: '+145°' },
  { deg: -145, label: '-145°' },
  { deg: 180, label: '180°' },
];

export const SpatialStageRadar: React.FC<Props> = ({
  dsp,
  hrirProfiles = [],
  telemetryRef,
  resolvedTheme,
  onPatchDsp,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hoveredSpeakerRef = useRef<ChannelName | null>(null);
  const meterBarRefs = useRef<Partial<Record<ChannelName, HTMLDivElement | null>>>({});

  const [sweeping, setSweeping] = useState(false);
  const [sweepIndex, setSweepIndex] = useState(0);
  const [testModeType, setTestModeType] = useState<'pink' | 'tone'>('pink');
  const userToggledMixerRef = useRef(false);
  const [showMixer, setShowMixer] = useState(() =>
    typeof window !== 'undefined' ? window.innerHeight >= 680 : true
  );

  useEffect(() => {
    if (typeof window === 'undefined' || userToggledMixerRef.current) return;
    setShowMixer(window.innerHeight >= 680);
  }, []);

  const dspRef = useRef(dsp);
  dspRef.current = dsp;
  const sweepingRef = useRef(sweeping);
  sweepingRef.current = sweeping;
  const tokensRef = useRef(readCanvasThemeTokens());

  useEffect(() => {
    tokensRef.current = readCanvasThemeTokens();
  }, [resolvedTheme]);

  const animStageRef = useRef({
    width: dsp.stereo_width,
    distance: dsp.distance_m,
    sweepAngleDeg: -30,
    hoverAlpha: {} as Record<string, number>,
  });

  useEffect(() => {
    if (!sweeping) return;
    let idx = 0;
    setSweepIndex(0);
    onPatchDsp({ test_signal_mode: testModeType, test_target_channel: SWEEP_ORDER[0] }, true);
    const id = window.setInterval(() => {
      idx += 1;
      if (idx >= SWEEP_ORDER.length) {
        setSweeping(false);
        onPatchDsp({ test_signal_mode: 'off' }, true);
      } else {
        setSweepIndex(idx);
        onPatchDsp({ test_signal_mode: testModeType, test_target_channel: SWEEP_ORDER[idx] }, true);
      }
    }, 1150);
    return () => window.clearInterval(id);
  }, [sweeping, testModeType, onPatchDsp]);

  // 60fps Architectural Acoustic Radar + Direct DOM Per-Channel Meter Updates
  useEffect(() => {
    let rafId = 0;
    let running = true;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const draw = (now: number) => {
      if (!running || document.hidden) return;
      const curDsp = dspRef.current;
      const tel = telemetryRef.current;
      const t = tokensRef.current;

      // Update vertical channel strip meters directly without React re-renders
      for (const ch of MIXER_ORDER) {
        const bar = meterBarRefs.current[ch];
        if (!bar) continue;
        if (!curDsp.telemetry_enabled || !tel) {
          bar.style.height = '0%';
          continue;
        }
        const rms = tel.in_ch_rms_db?.[ch] ?? -96;
        const norm = Math.min(1, Math.max(0, (rms + 60) / 60));
        bar.style.height = `${Math.round(norm * 100)}%`;
        bar.style.backgroundColor =
          rms > -1.5 ? t.meterRed : rms > -8 ? t.meterAmber : t.meterGreen;
      }

      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        const w = Math.max(160, Math.floor(rect.width));
        const h = Math.max(160, Math.floor(rect.height));
        if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
          canvas.width = Math.floor(w * dpr);
          canvas.height = Math.floor(h * dpr);
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);

          ctx.fillStyle = t.chartBg;
          ctx.fillRect(0, 0, w, h);

          const cx = w / 2;
          const cy = h / 2 + 2;
          const maxR = Math.min(w - 64, h - 82) * 0.41;

          const st = animStageRef.current;
          const alpha = prefersReduced ? 1.0 : 0.2;
          st.width += (curDsp.stereo_width - st.width) * alpha;
          st.distance += (curDsp.distance_m - st.distance) * alpha;

          const engine = curDsp.spatial_engine;
          const is2ChEngine = engine === 'direct' || engine === 'bs2b';

          // Schematic Early Reflections Room Boundary
          if (curDsp.room_enabled && curDsp.room_mix > 0.005) {
            const roomSizeNorm = (curDsp.room_size_ms - 8) / 37; // 0..1
            const boxHalf = maxR * (0.91 + roomSizeNorm * 0.08);
            const roomAlpha = Math.min(0.45, 0.14 + curDsp.room_mix * 0.75);
            ctx.save();
            ctx.strokeStyle = t.accentCopper;
            ctx.globalAlpha = roomAlpha;
            ctx.lineWidth = 1.4;
            if (curDsp.room_damping > 0.55) {
              ctx.setLineDash([5, 4]);
            }
            ctx.beginPath();
            ctx.roundRect(cx - boxHalf * 1.08, cy - boxHalf * 0.96, boxHalf * 2.16, boxHalf * 1.92, 16);
            ctx.stroke();

            // Subtle reflection wavelets along side walls
            const innerHalf = boxHalf * 0.99;
            ctx.globalAlpha = roomAlpha * 0.55;
            ctx.setLineDash([2, 4]);
            ctx.beginPath();
            ctx.roundRect(cx - innerHalf * 1.05, cy - innerHalf * 0.93, innerHalf * 2.1, innerHalf * 1.86, 13);
            ctx.stroke();
            ctx.restore();
          }

          // Concentric Distance Rings + Calibrated Distance Labels
          const distRings = [0.34, 0.64, 0.92];
          distRings.forEach((rf, ringIdx) => {
            ctx.beginPath();
            ctx.arc(cx, cy, maxR * rf, 0, Math.PI * 2);
            ctx.strokeStyle = ringIdx === 2 ? t.chartGridMajor : t.chartGridMinor;
            ctx.lineWidth = 1;
            ctx.stroke();
          });

          ctx.font = `500 9px ${t.monoFont}`;
          ctx.fillStyle = t.chartLabelMinor;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          const distAng = (48 * Math.PI) / 180;
          ctx.fillText(
            `${(curDsp.distance_m * 0.5).toFixed(1)}m`,
            cx + Math.sin(distAng) * maxR * 0.64 + 4,
            cy - Math.cos(distAng) * maxR * 0.64
          );
          ctx.fillText(
            `${curDsp.distance_m.toFixed(1)}m`,
            cx + Math.sin(distAng) * maxR * 0.92 + 4,
            cy - Math.cos(distAng) * maxR * 0.92
          );

          // Cardinal & Angular Guide Rays
          ctx.strokeStyle = t.chartGridMinor;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(cx - maxR * 0.96, cy);
          ctx.lineTo(cx + maxR * 0.96, cy);
          ctx.moveTo(cx, cy - maxR * 0.96);
          ctx.lineTo(cx, cy + maxR * 0.96);
          ctx.stroke();

          ctx.font = `500 9.5px ${t.monoFont}`;
          ctx.fillStyle = t.chartLabelMinor;
          ctx.textBaseline = 'middle';
          for (const tick of ANGULAR_TICKS) {
            const rad = (tick.deg * Math.PI) / 180;
            const rIn = maxR * 0.91;
            const rOut = maxR * 0.96;
            ctx.beginPath();
            ctx.moveTo(cx + Math.sin(rad) * rIn, cy - Math.cos(rad) * rIn);
            ctx.lineTo(cx + Math.sin(rad) * rOut, cy - Math.cos(rad) * rOut);
            ctx.strokeStyle = t.chartGridMajor;
            ctx.stroke();

            const rTxt = maxR * 1.07;
            const tx = cx + Math.sin(rad) * rTxt;
            const ty = cy - Math.cos(rad) * rTxt;
            ctx.textAlign = Math.abs(tick.deg) < 15 || Math.abs(tick.deg) > 165 ? 'center' : tick.deg > 0 ? 'left' : 'right';
            ctx.fillText(tick.label, tx, ty);
          }

          // Engine-Specific Schematic Acoustic Guides
          if (engine === 'direct') {
            // Clean stereo width arc between FL and FR
            const halfSpreadRad = ((30 * Math.min(1.5, Math.max(0.1, st.width))) * Math.PI) / 180;
            const arcR = maxR * 0.76 * Math.min(1.12, Math.max(0.75, 0.78 + 0.14 * st.distance));
            ctx.save();
            ctx.beginPath();
            ctx.arc(cx, cy, arcR, -Math.PI / 2 - halfSpreadRad, -Math.PI / 2 + halfSpreadRad);
            ctx.strokeStyle = t.accentCopper;
            ctx.globalAlpha = 0.55;
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.restore();
          } else if (engine === 'bs2b') {
            // Schematic crossfeed paths L->Right ear, R->Left ear
            const feedNorm = Math.min(1, Math.max(0.15, curDsp.bs2b_feed_db / 12));
            const flRad = (-30 * Math.min(1.5, Math.max(0.25, st.width)) * Math.PI) / 180;
            const frRad = (30 * Math.min(1.5, Math.max(0.25, st.width)) * Math.PI) / 180;
            const rSpk = maxR * 0.76 * Math.min(1.12, Math.max(0.75, 0.78 + 0.14 * st.distance));
            const flX = cx + Math.sin(flRad) * rSpk;
            const flY = cy - Math.cos(flRad) * rSpk;
            const frX = cx + Math.sin(frRad) * rSpk;
            const frY = cy - Math.cos(frRad) * rSpk;

            ctx.save();
            ctx.setLineDash([4, 4]);
            ctx.strokeStyle = t.accentCopper;
            ctx.globalAlpha = 0.28 + feedNorm * 0.45;
            ctx.lineWidth = 1.4 + feedNorm * 1.1;

            // FL -> right ear
            ctx.beginPath();
            ctx.moveTo(flX, flY);
            ctx.quadraticCurveTo(cx + 12, cy - rSpk * 0.35, cx + 16, cy);
            ctx.stroke();

            // FR -> left ear
            ctx.beginPath();
            ctx.moveTo(frX, frY);
            ctx.quadraticCurveTo(cx - 12, cy - rSpk * 0.35, cx - 16, cy);
            ctx.stroke();
            ctx.restore();
          } else if (engine === 'parametric') {
            // Schematic head-shadow & ITD acoustic halo around head
            const itdScale = Math.min(1.5, Math.max(0.5, curDsp.itd_scale));
            const shadowNorm = Math.min(1, Math.max(0, curDsp.head_shadow_db / 12));
            ctx.save();
            ctx.beginPath();
            ctx.arc(cx, cy, 24 * (0.85 + 0.2 * itdScale), 0, Math.PI * 2);
            ctx.strokeStyle = t.accentCopper;
            ctx.globalAlpha = 0.18 + shadowNorm * 0.35;
            ctx.lineWidth = 1.2 + shadowNorm * 1.4;
            ctx.setLineDash([3, 3]);
            ctx.stroke();
            ctx.restore();
          }

          // Active 360° Sweep Radar Beam
          if (sweepingRef.current && !prefersReduced) {
            const targetCh = curDsp.test_target_channel;
            const targetSpk = SPEAKER_LAYOUT.find((s) => s.ch === targetCh);
            let targetDeg = targetSpk ? targetSpk.baseAzDeg : 0;
            if (targetCh === 'FL' || targetCh === 'FR') {
              targetDeg *= Math.min(1.5, Math.max(0.25, st.width));
            }
            const curRad = ((targetDeg - 90) * Math.PI) / 180;
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.arc(cx, cy, maxR * 0.9, curRad - 0.18, curRad + 0.18);
            ctx.closePath();
            ctx.fillStyle = t.accentCopper;
            ctx.globalAlpha = 0.1;
            ctx.fill();
            ctx.restore();
          }

          // Listener Silhouette + Headphones (scaled softly with ITD when in Param 3D)
          const headScale =
            engine === 'parametric' ? 0.88 + 0.16 * curDsp.itd_scale : 1.0;
          const headR = 14 * headScale;
          ctx.fillStyle = t.bgInk;
          ctx.beginPath();
          ctx.roundRect(cx - headR - 5.5, cy - 7, 4.5, 14, 2);
          ctx.roundRect(cx + headR + 1, cy - 7, 4.5, 14, 2);
          ctx.fill();

          ctx.save();
          ctx.shadowColor = 'rgba(0, 0, 0, 0.18)';
          ctx.shadowBlur = 6;
          ctx.shadowOffsetY = 1.5;
          ctx.beginPath();
          ctx.arc(cx, cy, headR, 0, Math.PI * 2);
          ctx.fillStyle = t.bgElevated;
          ctx.fill();
          ctx.restore();
          ctx.strokeStyle = t.borderStrong;
          ctx.lineWidth = 1.4;
          ctx.stroke();

          // Forward gaze marker
          ctx.beginPath();
          ctx.moveTo(cx - 4, cy - headR + 0.5);
          ctx.lineTo(cx, cy - headR - 6);
          ctx.lineTo(cx + 4, cy - headR + 0.5);
          ctx.closePath();
          ctx.fillStyle = t.accentCopper;
          ctx.fill();

          // 8 Virtual Speakers
          const wScale = st.width;
          const distScale = 0.78 + 0.14 * st.distance;
          const ripplePhase = (now % 1200) / 1200;

          for (const spk of SPEAKER_LAYOUT) {
            let az = spk.baseAzDeg;
            if (spk.ch === 'FL' || spk.ch === 'FR') {
              az = spk.baseAzDeg * Math.min(1.5, Math.max(0.25, wScale));
            } else if (spk.ch === 'SL' || spk.ch === 'SR') {
              az =
                Math.sign(spk.baseAzDeg) *
                Math.min(130, Math.abs(spk.baseAzDeg) * (0.88 + 0.12 * wScale));
            }
            const rad = (az * Math.PI) / 180;
            const r = Math.min(
              maxR * 0.92,
              maxR * spk.radiusFrac * Math.min(1.12, Math.max(0.75, distScale))
            );
            const sx = cx + Math.sin(rad) * r;
            const sy = cy - Math.cos(rad) * r;

            const chCfg = curDsp.channels[spk.ch];
            const isDimmedBy2Ch = is2ChEngine && spk.ch !== 'FL' && spk.ch !== 'FR';
            const rmsDb = curDsp.telemetry_enabled ? tel?.in_ch_rms_db?.[spk.ch] ?? -96 : -96;
            const energy = Math.min(1, Math.max(0, (rmsDb + 60) / 55));
            const isTesting =
              curDsp.test_signal_mode !== 'off' && curDsp.test_target_channel === spk.ch;

            const prevHover = st.hoverAlpha[spk.ch] ?? 0;
            const targetHover = hoveredSpeakerRef.current === spk.ch ? 1 : 0;
            const hov = prevHover + (targetHover - prevHover) * (prefersReduced ? 1 : 0.28);
            st.hoverAlpha[spk.ch] = hov;

            // Acoustic beam toward listener (only from real telemetry or active test)
            if (energy > 0.04 || isTesting) {
              ctx.save();
              ctx.beginPath();
              ctx.moveTo(sx, sy);
              ctx.lineTo(cx, cy);
              ctx.strokeStyle = isTesting ? t.accentCopper : t.textPrimary;
              ctx.globalAlpha = isTesting ? 0.65 : energy * 0.32;
              ctx.lineWidth = isTesting ? 1.9 : 1.15;
              ctx.stroke();
              ctx.restore();
            }

            // Concentric sonar wave during active test
            if (isTesting && !prefersReduced) {
              const waveR = 16 + ripplePhase * 28;
              ctx.save();
              ctx.beginPath();
              ctx.arc(sx, sy, waveR, 0, Math.PI * 2);
              ctx.strokeStyle = t.accentCopper;
              ctx.globalAlpha = (1 - ripplePhase) * 0.48;
              ctx.lineWidth = 1.6;
              ctx.stroke();
              ctx.restore();
            }

            // Energy + hover halo
            if (energy > 0.02 || isTesting || hov > 0.02) {
              const haloRadius = Math.max(16 + hov * 6, 17 + energy * 11);
              ctx.save();
              ctx.beginPath();
              ctx.arc(sx, sy, haloRadius, 0, Math.PI * 2);
              ctx.fillStyle = isTesting ? t.accentCopper : t.bgInk;
              ctx.globalAlpha = isTesting ? 0.22 : Math.max(hov * 0.1, energy * 0.14);
              ctx.fill();
              ctx.restore();
            }

            // Speaker node
            const pillR = 15 + hov * 1;
            ctx.save();
            if (isDimmedBy2Ch && !isTesting && !chCfg?.solo) {
              ctx.globalAlpha = 0.45;
            }
            ctx.shadowColor = 'rgba(0, 0, 0, 0.18)';
            ctx.shadowBlur = 5 + hov * 3;
            ctx.shadowOffsetY = 1.5;
            ctx.beginPath();
            ctx.arc(sx, sy, pillR, 0, Math.PI * 2);
            ctx.fillStyle = isTesting
              ? t.accentCopper
              : chCfg?.mute
              ? t.bgWell
              : t.bgElevated;
            ctx.fill();
            ctx.restore();

            ctx.save();
            if (isDimmedBy2Ch && !isTesting && !chCfg?.solo) {
              ctx.globalAlpha = 0.48;
            }
            if ((spk.ch === 'LFE' || isDimmedBy2Ch) && !isTesting && !chCfg?.mute) {
              ctx.setLineDash([3, 2.5]);
            }
            ctx.beginPath();
            ctx.arc(sx, sy, pillR, 0, Math.PI * 2);
            ctx.lineWidth = isTesting || chCfg?.solo ? 2 : 1.4;
            ctx.strokeStyle = isTesting
              ? t.bgElevated
              : chCfg?.mute
              ? t.accentCrimson
              : chCfg?.solo
              ? t.accentCopper
              : t.borderStrong;
            ctx.stroke();

            ctx.fillStyle = isTesting
              ? t.textOnCopper
              : chCfg?.mute
              ? t.textMuted
              : t.textPrimary;
            ctx.font = `600 9.5px ${t.monoFont}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(spk.label, sx, sy + 0.5);
            ctx.restore();
          }

          ctx.restore();
        }
      }
      rafId = requestAnimationFrame(draw);
    };

    const onVisibility = () => {
      if (!document.hidden && running) {
        cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(draw);
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    rafId = requestAnimationFrame(draw);
    return () => {
      running = false;
      document.removeEventListener('visibilitychange', onVisibility);
      cancelAnimationFrame(rafId);
    };
  }, [telemetryRef]);

  const hitTestSpeaker = (px: number, py: number, w: number, h: number): ChannelName | null => {
    const cx = w / 2;
    const cy = h / 2 + 2;
    const maxR = Math.min(w - 64, h - 82) * 0.41;
    const distScale = 0.78 + 0.14 * dsp.distance_m;

    for (const spk of SPEAKER_LAYOUT) {
      let az = spk.baseAzDeg;
      if (spk.ch === 'FL' || spk.ch === 'FR') {
        az = spk.baseAzDeg * Math.min(1.5, Math.max(0.25, dsp.stereo_width));
      } else if (spk.ch === 'SL' || spk.ch === 'SR') {
        az =
          Math.sign(spk.baseAzDeg) *
          Math.min(130, Math.abs(spk.baseAzDeg) * (0.88 + 0.12 * dsp.stereo_width));
      }
      const rad = (az * Math.PI) / 180;
      const r = Math.min(
        maxR * 0.92,
        maxR * spk.radiusFrac * Math.min(1.12, Math.max(0.75, distScale))
      );
      const sx = cx + Math.sin(rad) * r;
      const sy = cy - Math.cos(rad) * r;
      if (Math.hypot(px - sx, py - sy) <= 22) {
        return spk.ch;
      }
    }
    return null;
  };

  const handleRadarMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const hit = hitTestSpeaker(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
    hoveredSpeakerRef.current = hit;
    canvas.style.cursor = hit ? 'pointer' : 'default';
  };

  const handleRadarClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const hit = hitTestSpeaker(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
    if (hit) triggerSpeakerTest(hit);
  };

  const triggerSpeakerTest = (ch: ChannelName) => {
    setSweeping(false);
    const sameActive = dsp.test_signal_mode !== 'off' && dsp.test_target_channel === ch;
    if (sameActive) {
      onPatchDsp({ test_signal_mode: 'off' }, true);
    } else {
      onPatchDsp({ test_signal_mode: testModeType, test_target_channel: ch }, true);
    }
  };

  const resetAllChannels = () => {
    const nextChannels = { ...dsp.channels };
    for (const ch of MIXER_ORDER) {
      nextChannels[ch] = { gain_db: 0, mute: false, solo: false };
    }
    onPatchDsp({ channels: nextChannels }, true);
  };

  const modifiedChannelsCount = MIXER_ORDER.filter((ch) => {
    const c = dsp.channels[ch];
    return Math.abs(c.gain_db) >= 0.05 || c.mute || c.solo;
  }).length;

  const isTestActive = sweeping || dsp.test_signal_mode !== 'off';
  const activeHrir = hrirProfiles.find((h) => h.id === dsp.hrir_profile_id);

  const stageSummary =
    dsp.spatial_engine === 'bs2b'
      ? `${Math.round(dsp.bs2b_fcut_hz)} Hz · ${dsp.bs2b_feed_db.toFixed(1)} dB`
      : dsp.spatial_engine === 'direct'
      ? `Largeur ${Math.round(dsp.stereo_width * 100)}%`
      : `${Math.round(dsp.stereo_width * 100)}% · ${dsp.distance_m.toFixed(1)} m`;

  return (
    <section className="studio-card rounded-xl flex flex-col divide-y divide-[var(--border-subtle)] min-h-0 flex-1 overflow-hidden">
      {/* Header */}
      <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-elevated)]">
        <div className="flex items-center gap-2 flex-wrap">
          <h2 className="font-display text-[13.5px] font-semibold text-[var(--text-primary)]">
            Spatial Field
          </h2>
          <span className="rounded-md bg-[var(--bg-well)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-primary)]">
            {ENGINE_LABELS[dsp.spatial_engine]}
          </span>
          <span
            className="rounded-md border border-[var(--border-subtle)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-muted)]"
            title="Représentation géométrique schématique des paramètres DSP (hors mesure acoustique de pièce)"
          >
            Vue schématique
          </span>
          <span className="font-technical text-[11px] text-[var(--text-secondary)]">
            {stageSummary}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <SegmentedControl<'pink' | 'tone'>
            ariaLabel="Type de signal de test enceinte"
            size="xs"
            value={testModeType}
            onChange={setTestModeType}
            options={[
              { value: 'pink', label: 'Bruit rose' },
              { value: 'tone', label: '440 Hz' },
            ]}
          />

          <button
            type="button"
            onClick={() => {
              if (isTestActive) {
                setSweeping(false);
                onPatchDsp({ test_signal_mode: 'off' }, true);
              } else {
                setSweeping(true);
              }
            }}
            className={`btn-primary-motion inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
              isTestActive
                ? 'btn-active-pulse bg-[var(--accent-copper)] text-[var(--text-on-copper)] hover:bg-[var(--accent-copper-hover)]'
                : 'btn-icon-sweep bg-[var(--bg-ink)] text-[var(--text-on-ink)] hover:bg-[var(--bg-ink-hover)]'
            }`}
          >
            {isTestActive ? (
              <>
                <Square className="h-3 w-3 fill-current" />
                <span>
                  {sweeping
                    ? `${sweepIndex + 1}/8 · ${SWEEP_ORDER[sweepIndex]}`
                    : `Stop (${dsp.test_target_channel})`}
                </span>
              </>
            ) : (
              <>
                <RotateCw className="h-3.5 w-3.5" />
                <span>Test 360°</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Full-Bleed Acoustic Radar Canvas */}
      <div className="relative flex-1 min-h-[210px] bg-[var(--chart-bg)]">
        <canvas
          ref={canvasRef}
          onClick={handleRadarClick}
          onMouseMove={handleRadarMove}
          onMouseLeave={() => {
            hoveredSpeakerRef.current = null;
          }}
          className="w-full h-full block"
        />

        {/* Engine-Specific Overlay Context Tags */}
        <div className="pointer-events-none absolute top-2.5 left-3 flex items-center gap-1.5 flex-wrap">
          {dsp.spatial_engine === 'hrir' && activeHrir && (
            <span className="rounded-md bg-[var(--chart-tag-bg)] border border-[var(--chart-tag-border)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-primary)]">
              HRIR : {activeHrir.name}
            </span>
          )}
          {dsp.spatial_engine === 'bs2b' && (
            <span className="rounded-md bg-[var(--chart-tag-bg)] border border-[var(--chart-tag-border)] px-2 py-0.5 text-[10.5px] text-[var(--text-secondary)]">
              Crossfeed schématique {Math.round(dsp.bs2b_fcut_hz)} Hz · {dsp.bs2b_feed_db.toFixed(1)} dB
            </span>
          )}
          {dsp.spatial_engine === 'direct' && (
            <span className="rounded-md bg-[var(--chart-tag-bg)] border border-[var(--chart-tag-border)] px-2 py-0.5 text-[10.5px] text-[var(--text-secondary)]">
              Écoute 2.0 pure · canaux surround downmixés
            </span>
          )}
        </div>

        <div className="pointer-events-none absolute bottom-2.5 left-3.5 right-3.5 flex items-center justify-between text-[10.5px] text-[var(--text-muted)]">
          <span>Cliquer sur une enceinte (ou dans la console) pour tester</span>
          {!dsp.telemetry_enabled && (
            <span className="font-technical">Énergie canaux en pause (Mode Éco)</span>
          )}
        </div>
      </div>

      {/* Integrated 8-Channel Console Mixer */}
      <div className="px-3 sm:px-4 py-2 bg-[var(--bg-surface)] flex flex-col">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-expanded={showMixer}
              onClick={() => {
                userToggledMixerRef.current = true;
                setShowMixer((s) => !s);
              }}
              className="btn-tactile flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] hover:text-[var(--accent-copper-text)] cursor-pointer py-0.5 shrink-0"
            >
              <span>Console 8 canaux</span>
              {modifiedChannelsCount > 0 && (
                <span className="font-technical rounded bg-[var(--accent-copper-soft)] px-1.5 py-[1px] text-[10.5px] font-medium text-[var(--accent-copper-text)]">
                  {modifiedChannelsCount} mod.
                </span>
              )}
              <ChevronDown
                className={`h-3.5 w-3.5 text-[var(--text-muted)] transition-transform duration-150 ${
                  showMixer ? 'rotate-180' : ''
                }`}
              />
            </button>

            {modifiedChannelsCount > 0 && (
              <button
                type="button"
                onClick={resetAllChannels}
                className="btn-tactile inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                title="Réinitialiser tous les gains, mutes et solos à zéro"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Tout à 0 dB</span>
              </button>
            )}
          </div>

          {/* Compact channel quick-test pills when collapsed */}
          {!showMixer && (
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0 flex-1 justify-start">
              {MIXER_ORDER.map((ch) => {
                const c = dsp.channels[ch];
                const isTesting = dsp.test_signal_mode !== 'off' && dsp.test_target_channel === ch;
                const isMod = Math.abs(c.gain_db) >= 0.05;
                return (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => triggerSpeakerTest(ch)}
                    title={`Tester ${ch} (${c.gain_db > 0 ? '+' : ''}${c.gain_db.toFixed(1)} dB)`}
                    className={`btn-tactile font-technical rounded-md px-2 py-0.5 text-[10.5px] font-medium cursor-pointer border ${
                      isTesting
                        ? 'bg-[var(--accent-copper)] text-[var(--text-on-copper)] border-[var(--accent-copper)]'
                        : c.mute
                        ? 'bg-[var(--accent-crimson-soft)] text-[var(--accent-crimson)] border-[var(--accent-crimson-border)] line-through'
                        : c.solo
                        ? 'bg-[var(--accent-copper-soft)] text-[var(--accent-copper-text)] border-[var(--accent-copper-border)]'
                        : isMod
                        ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border-[var(--border-strong)]'
                        : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {ch}
                    {isMod && !c.mute ? ` ${c.gain_db > 0 ? '+' : ''}${c.gain_db.toFixed(1)}` : ''}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <SmoothCollapse open={showMixer}>
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5 pt-2.5 pb-1">
            {MIXER_ORDER.map((ch) => {
              const c = dsp.channels[ch];
              const isTesting = dsp.test_signal_mode !== 'off' && dsp.test_target_channel === ch;
              const isModified = Math.abs(c.gain_db) >= 0.05;
              return (
                <div
                  key={ch}
                  className={`rounded-lg border px-1.5 py-2 flex flex-col items-center gap-1.5 transition-colors ${
                    isTesting
                      ? 'bg-[var(--accent-copper-soft)] border-[var(--accent-copper-border)]'
                      : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)]'
                  }`}
                >
                  {/* Channel Header / Test Trigger */}
                  <button
                    type="button"
                    aria-pressed={isTesting}
                    aria-label={`Tester le canal ${ch}`}
                    onClick={() => triggerSpeakerTest(ch)}
                    className={`btn-tactile font-technical w-full inline-flex items-center justify-center gap-1 rounded py-0.5 text-[11px] font-semibold cursor-pointer ${
                      isTesting
                        ? 'text-[var(--accent-copper-text)]'
                        : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                    }`}
                    title={`Tester ${ch} (${testModeType === 'pink' ? 'Bruit rose' : '440 Hz'})`}
                  >
                    {isTesting ? (
                      <Square className="h-2.5 w-2.5 fill-current" />
                    ) : (
                      <Play className="h-2.5 w-2.5 fill-current opacity-65" />
                    )}
                    <span>{ch}</span>
                  </button>

                  {/* Vertical Meter + Vertical Fader Side-by-Side */}
                  <div className="relative h-[88px] w-full flex items-center justify-center gap-1">
                    {/* Real Input Channel Telemetry Bar (paused cleanly in Eco mode) */}
                    <div
                      className="h-full w-1.5 rounded-full bg-[var(--meter-track)] overflow-hidden flex flex-col justify-end"
                      title={
                        dsp.telemetry_enabled
                          ? `Niveau d'entrée ${ch}`
                          : 'Télémétrie en pause (Mode Éco)'
                      }
                    >
                      <div
                        ref={(el) => {
                          meterBarRefs.current[ch] = el;
                        }}
                        style={{ height: '0%' }}
                        className="w-full rounded-full transition-[height] duration-75"
                      />
                    </div>

                    {/* 0 dB center reference tick + Vertical Fader */}
                    <div className="relative h-full flex items-center justify-center">
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute left-0 right-0 top-1/2 h-px bg-[var(--border-strong)]"
                      />
                      <input
                        type="range"
                        aria-label={`Gain du canal ${ch}`}
                        aria-valuetext={`${c.gain_db > 0 ? '+' : ''}${c.gain_db.toFixed(1)} dB`}
                        min={-12}
                        max={12}
                        step={0.5}
                        value={c.gain_db}
                        onDoubleClick={() =>
                          onPatchDsp(
                            {
                              channels: {
                                ...dsp.channels,
                                [ch]: { ...c, gain_db: 0 },
                              },
                            },
                            true
                          )
                        }
                        onChange={(e) =>
                          onPatchDsp({
                            channels: {
                              ...dsp.channels,
                              [ch]: { ...c, gain_db: Number(e.target.value) },
                            },
                          })
                        }
                        style={
                          {
                            '--thumb-color': isModified
                              ? 'var(--accent-copper)'
                              : 'var(--bg-ink)',
                          } as React.CSSProperties
                        }
                        className="vertical-fader relative z-10"
                        title={`Gain ${ch} (double-clic pour 0.0 dB)`}
                      />
                    </div>
                  </div>

                  {/* Numeric dB Readout */}
                  <button
                    type="button"
                    onClick={() =>
                      isModified &&
                      onPatchDsp(
                        {
                          channels: {
                            ...dsp.channels,
                            [ch]: { ...c, gain_db: 0 },
                          },
                        },
                        true
                      )
                    }
                    className={`font-technical text-[10.5px] leading-none tabular-nums ${
                      isModified
                        ? 'font-semibold text-[var(--accent-copper-text)] cursor-pointer hover:underline'
                        : 'text-[var(--text-secondary)]'
                    }`}
                    title={isModified ? 'Cliquer pour remettre à 0.0 dB' : 'Gain neutre'}
                  >
                    {c.gain_db > 0 ? '+' : ''}
                    {c.gain_db.toFixed(1)}
                  </button>

                  {/* Mute & Solo Buttons */}
                  <div className="flex items-center gap-1 w-full">
                    <button
                      type="button"
                      aria-pressed={c.mute}
                      aria-label={`Couper ${ch} (Mute)`}
                      onClick={() =>
                        onPatchDsp(
                          {
                            channels: {
                              ...dsp.channels,
                              [ch]: { ...c, mute: !c.mute },
                            },
                          },
                          true
                        )
                      }
                      className={`btn-icon-destructive flex-1 rounded py-0.5 text-[10.5px] font-semibold cursor-pointer ${
                        c.mute
                          ? 'bg-[var(--accent-crimson-soft)] text-[var(--accent-crimson)] border border-[var(--accent-crimson-border)]'
                          : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                      title={`Couper ${ch} (Mute)`}
                    >
                      M
                    </button>
                    <button
                      type="button"
                      aria-pressed={c.solo}
                      aria-label={`Solo ${ch}`}
                      onClick={() =>
                        onPatchDsp(
                          {
                            channels: {
                              ...dsp.channels,
                              [ch]: { ...c, solo: !c.solo },
                            },
                          },
                          true
                        )
                      }
                      className={`btn-tactile flex-1 rounded py-0.5 text-[10.5px] font-semibold cursor-pointer ${
                        c.solo
                          ? 'bg-[var(--accent-copper-soft)] text-[var(--accent-copper-text)] border border-[var(--accent-copper-border)]'
                          : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                      title={`Solo ${ch}`}
                    >
                      S
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </SmoothCollapse>
      </div>
    </section>
  );
};
