import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Play, RotateCw, Square, Volume2, VolumeX } from 'lucide-react';
import type { ChannelName, DspState, TelemetryFrame } from '../types';
import { SegmentedControl, SmoothCollapse, SoftSlider } from './ui/Controls';

interface Props {
  dsp: DspState;
  telemetryRef: React.MutableRefObject<TelemetryFrame | null>;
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
  { ch: 'LFE', label: 'LFE', baseAzDeg: 18, radiusFrac: 0.50 },
];

const SWEEP_ORDER: ChannelName[] = ['FL', 'FC', 'FR', 'SR', 'RR', 'RL', 'SL', 'LFE'];
const MIXER_ORDER: ChannelName[] = ['FL', 'FR', 'FC', 'LFE', 'SL', 'SR', 'RL', 'RR'];

export const SpatialStageRadar: React.FC<Props> = ({ dsp, telemetryRef, onPatchDsp }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hoveredSpeakerRef = useRef<ChannelName | null>(null);
  const [sweeping, setSweeping] = useState(false);
  const [testModeType, setTestModeType] = useState<'pink' | 'tone'>('pink');
  const [showMixer, setShowMixer] = useState(false);
  const dspRef = useRef(dsp);
  dspRef.current = dsp;

  const animStageRef = useRef({
    width: dsp.stereo_width,
    distance: dsp.distance_m,
    hoverAlpha: {} as Record<string, number>,
  });

  useEffect(() => {
    if (!sweeping) return;
    let idx = 0;
    onPatchDsp({ test_signal_mode: testModeType, test_target_channel: SWEEP_ORDER[0] }, true);
    const id = window.setInterval(() => {
      idx += 1;
      if (idx >= SWEEP_ORDER.length) {
        setSweeping(false);
        onPatchDsp({ test_signal_mode: 'off' }, true);
      } else {
        onPatchDsp({ test_signal_mode: testModeType, test_target_channel: SWEEP_ORDER[idx] }, true);
      }
    }, 1150);
    return () => window.clearInterval(id);
  }, [sweeping, testModeType, onPatchDsp]);

  // 60fps Architectural Acoustic Radar (Warm Paper + Graphite + Matte Copper)
  useEffect(() => {
    let rafId = 0;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const draw = (now: number) => {
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        const w = Math.max(140, Math.floor(rect.width));
        const h = Math.max(140, Math.floor(rect.height));
        if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
          canvas.width = Math.floor(w * dpr);
          canvas.height = Math.floor(h * dpr);
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);

          ctx.fillStyle = '#FAF9F6';
          ctx.fillRect(0, 0, w, h);

          const cx = w / 2;
          const cy = h / 2 + 4;
          const maxR = Math.min(w, h) * 0.43;
          const curDsp = dspRef.current;
          const tel = telemetryRef.current;

          const st = animStageRef.current;
          const alpha = prefersReduced ? 1.0 : 0.2;
          st.width += (curDsp.stereo_width - st.width) * alpha;
          st.distance += (curDsp.distance_m - st.distance) * alpha;

          // Precision concentric distance rings
          for (const rf of [0.34, 0.64, 0.92]) {
            ctx.beginPath();
            ctx.arc(cx, cy, maxR * rf, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(21, 23, 26, 0.08)';
            ctx.lineWidth = 1;
            ctx.stroke();
          }

          // Subtle cardinal axes
          ctx.strokeStyle = 'rgba(21, 23, 26, 0.045)';
          ctx.beginPath();
          ctx.moveTo(cx - maxR * 0.96, cy);
          ctx.lineTo(cx + maxR * 0.96, cy);
          ctx.moveTo(cx, cy - maxR * 0.96);
          ctx.lineTo(cx, cy + maxR * 0.96);
          ctx.stroke();

          // Minimalist Listener Silhouette + Headphones
          ctx.fillStyle = '#181A1F';
          ctx.beginPath();
          ctx.roundRect(cx - 20, cy - 7, 4.5, 14, 2);
          ctx.roundRect(cx + 15.5, cy - 7, 4.5, 14, 2);
          ctx.fill();

          ctx.save();
          ctx.shadowColor = 'rgba(21, 23, 26, 0.08)';
          ctx.shadowBlur = 6;
          ctx.shadowOffsetY = 1.5;
          ctx.beginPath();
          ctx.arc(cx, cy, 14.5, 0, Math.PI * 2);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
          ctx.restore();
          ctx.strokeStyle = 'rgba(21, 23, 26, 0.22)';
          ctx.lineWidth = 1.4;
          ctx.stroke();

          // Forward gaze marker (Matte Copper)
          ctx.beginPath();
          ctx.moveTo(cx - 4, cy - 14);
          ctx.lineTo(cx, cy - 20);
          ctx.lineTo(cx + 4, cy - 14);
          ctx.closePath();
          ctx.fillStyle = '#C2591A';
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
              maxR * 0.94,
              maxR * spk.radiusFrac * Math.min(1.12, Math.max(0.75, distScale))
            );
            const sx = cx + Math.sin(rad) * r;
            const sy = cy - Math.cos(rad) * r;

            const chCfg = curDsp.channels[spk.ch];
            const rmsDb = tel?.in_ch_rms_db?.[spk.ch] ?? -96;
            const energy = Math.min(1, Math.max(0, (rmsDb + 60) / 55));
            const isTesting =
              curDsp.test_signal_mode !== 'off' && curDsp.test_target_channel === spk.ch;

            const prevHover = st.hoverAlpha[spk.ch] ?? 0;
            const targetHover = hoveredSpeakerRef.current === spk.ch ? 1 : 0;
            const hov = prevHover + (targetHover - prevHover) * (prefersReduced ? 1 : 0.28);
            st.hoverAlpha[spk.ch] = hov;

            // Acoustic beam toward listener
            if (energy > 0.04 || isTesting) {
              ctx.beginPath();
              ctx.moveTo(sx, sy);
              ctx.lineTo(cx, cy);
              ctx.strokeStyle = isTesting
                ? 'rgba(194, 89, 26, 0.55)'
                : `rgba(21, 23, 26, ${(energy * 0.26).toFixed(2)})`;
              ctx.lineWidth = isTesting ? 1.8 : 1.1;
              ctx.stroke();
            }

            // Concentric sonar wave during active speaker test
            if (isTesting && !prefersReduced) {
              const waveR = 16 + ripplePhase * 28;
              const waveAlpha = (1 - ripplePhase) * 0.44;
              ctx.beginPath();
              ctx.arc(sx, sy, waveR, 0, Math.PI * 2);
              ctx.strokeStyle = `rgba(194, 89, 26, ${waveAlpha.toFixed(3)})`;
              ctx.lineWidth = 1.5;
              ctx.stroke();
            }

            // Energy + hover halo
            if (energy > 0.02 || isTesting || hov > 0.02) {
              const haloRadius = Math.max(16 + hov * 6, 17 + energy * 11);
              ctx.beginPath();
              ctx.arc(sx, sy, haloRadius, 0, Math.PI * 2);
              ctx.fillStyle = isTesting
                ? 'rgba(194, 89, 26, 0.18)'
                : `rgba(21, 23, 26, ${Math.max(hov * 0.08, energy * 0.12).toFixed(3)})`;
              ctx.fill();
            }

            // Speaker node
            const pillR = 15 + hov * 1;
            ctx.save();
            ctx.shadowColor = 'rgba(21, 23, 26, 0.09)';
            ctx.shadowBlur = 6 + hov * 3;
            ctx.shadowOffsetY = 1.5;
            ctx.beginPath();
            ctx.arc(sx, sy, pillR, 0, Math.PI * 2);
            ctx.fillStyle = isTesting
              ? '#C2591A'
              : chCfg?.mute
              ? '#ECEAE3'
              : '#FFFFFF';
            ctx.fill();
            ctx.restore();

            ctx.save();
            if (spk.ch === 'LFE' && !isTesting && !chCfg?.mute) {
              ctx.setLineDash([3, 2]);
            }
            ctx.beginPath();
            ctx.arc(sx, sy, pillR, 0, Math.PI * 2);
            ctx.lineWidth = isTesting ? 2 : 1.4;
            ctx.strokeStyle = isTesting
              ? '#FFFFFF'
              : chCfg?.mute
              ? '#C8C4BC'
              : chCfg?.solo
              ? '#C2591A'
              : '#181A1F';
            ctx.stroke();
            ctx.restore();

            ctx.fillStyle = isTesting
              ? '#FFFFFF'
              : chCfg?.mute
              ? '#9A9EA7'
              : '#15171A';
            ctx.font = '600 9.5px "IBM Plex Mono", ui-monospace, monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(spk.label, sx, sy + 0.5);
          }

          ctx.restore();
        }
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [telemetryRef]);

  const hitTestSpeaker = (px: number, py: number, w: number, h: number): ChannelName | null => {
    const cx = w / 2;
    const cy = h / 2 + 4;
    const maxR = Math.min(w, h) * 0.43;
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
        maxR * 0.94,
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

  const modifiedChannelsCount = MIXER_ORDER.filter((ch) => {
    const c = dsp.channels[ch];
    return Math.abs(c.gain_db) >= 0.05 || c.mute || c.solo;
  }).length;

  const isTestActive = sweeping || dsp.test_signal_mode !== 'off';

  return (
    <section className="studio-card rounded-xl flex flex-col divide-y divide-black/7 min-h-0 flex-1 overflow-hidden">
      {/* Header */}
      <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-white">
        <div className="flex items-baseline gap-2.5">
          <h2 className="font-display text-[13px] font-semibold text-[#15171A]">
            Scène 7.1
          </h2>
          <span className="font-technical text-[11px] text-[#8E929B]">
            {Math.round(dsp.stereo_width * 100)}% · {dsp.distance_m.toFixed(1)} m
          </span>
        </div>

        <div className="flex items-center gap-2">
          <SegmentedControl<'pink' | 'tone'>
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
                ? 'btn-active-pulse bg-[#C2591A] text-white hover:bg-[#A84A12]'
                : 'btn-icon-sweep bg-[#181A1F] text-white hover:bg-[#2C2F36]'
            }`}
          >
            {isTestActive ? (
              <>
                <Square className="h-3 w-3 fill-current" />
                <span>Arrêter</span>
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
      <div className="relative flex-1 min-h-[220px] bg-[#FAF9F6]">
        <canvas
          ref={canvasRef}
          onClick={handleRadarClick}
          onMouseMove={handleRadarMove}
          onMouseLeave={() => {
            hoveredSpeakerRef.current = null;
          }}
          className="w-full h-full block"
        />
        <span className="pointer-events-none absolute bottom-3 left-3.5 text-[10.5px] text-[#8E929B]">
          Cliquer sur une enceinte pour la tester
        </span>
      </div>

      {/* Integrated 8-Channel Mixer Disclosure Strip */}
      <div className="px-4 py-2.5 bg-[#FAF9F6] flex flex-col">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowMixer((s) => !s)}
            className="btn-tactile flex items-center gap-2 text-xs font-semibold text-[#15171A] hover:text-[#C2591A] cursor-pointer py-0.5"
          >
            <span>Mixeur 8 canaux</span>
            {modifiedChannelsCount > 0 && (
              <span className="font-technical text-[10.5px] font-medium text-[#A84A12]">
                ({modifiedChannelsCount})
              </span>
            )}
            <ChevronDown
              className={`h-3.5 w-3.5 text-[#8E929B] transition-transform duration-200 ease-[var(--ease-out-expo)] ${
                showMixer ? 'rotate-180' : ''
              }`}
            />
          </button>

          {/* Compact channel quick-test tags when collapsed */}
          <div
            className={`flex items-center gap-1 overflow-x-auto no-scrollbar transition-opacity duration-200 ${
              showMixer ? 'opacity-0 pointer-events-none' : 'opacity-100'
            }`}
          >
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
                      ? 'bg-[#C2591A] text-white border-[#C2591A]'
                      : c.mute
                      ? 'bg-[#FDF2F2] text-[#B83232] border-[#B83232]/25 line-through'
                      : c.solo
                      ? 'bg-[#FBF2EC] text-[#A84A12] border-[#C2591A]/25'
                      : isMod
                      ? 'bg-white text-[#15171A] border-black/16'
                      : 'bg-white text-[#666A73] border-black/7 hover:text-[#15171A]'
                  }`}
                >
                  {ch}
                  {isMod && !c.mute ? ` ${c.gain_db > 0 ? '+' : ''}${c.gain_db.toFixed(1)}` : ''}
                </button>
              );
            })}
          </div>
        </div>

        <SmoothCollapse open={showMixer}>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3">
            {MIXER_ORDER.map((ch) => {
              const c = dsp.channels[ch];
              const isTesting = dsp.test_signal_mode !== 'off' && dsp.test_target_channel === ch;
              return (
                <div
                  key={ch}
                  className="rounded-lg bg-white border border-black/8 px-2.5 py-2 flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => triggerSpeakerTest(ch)}
                      className={`btn-tactile font-technical inline-flex items-center gap-1 text-[11.5px] font-semibold cursor-pointer ${
                        isTesting ? 'text-[#C2591A]' : 'text-[#15171A] hover:text-[#C2591A]'
                      }`}
                      title={`Tester le canal ${ch}`}
                    >
                      <Play className="h-2.5 w-2.5 fill-current" />
                      <span>{ch}</span>
                    </button>
                    <span className="font-technical text-[10.5px] text-[#5C6069]">
                      {c.gain_db > 0 ? '+' : ''}
                      {c.gain_db.toFixed(1)}
                    </span>
                  </div>

                  <SoftSlider
                    compact
                    bipolar
                    min={-12}
                    max={12}
                    step={0.5}
                    defaultValue={0}
                    value={c.gain_db}
                    onChange={(val) =>
                      onPatchDsp({
                        channels: {
                          ...dsp.channels,
                          [ch]: { ...c, gain_db: val },
                        },
                      })
                    }
                  />

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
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
                      className={`btn-icon-destructive flex-1 flex items-center justify-center rounded py-1 text-[10px] font-medium cursor-pointer ${
                        c.mute
                          ? 'bg-[#FDF2F2] text-[#B83232]'
                          : 'bg-[#F5F4F0] text-[#7B7F88] hover:text-[#15171A]'
                      }`}
                      title={`Couper ${ch}`}
                    >
                      {c.mute ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                    </button>
                    <button
                      type="button"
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
                      className={`btn-tactile flex-1 rounded py-1 text-[10px] font-semibold cursor-pointer ${
                        c.solo
                          ? 'bg-[#FBF2EC] text-[#A84A12]'
                          : 'bg-[#F5F4F0] text-[#7B7F88] hover:text-[#15171A]'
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
