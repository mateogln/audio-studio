import React, { useEffect, useRef } from 'react';
import { Activity, RotateCcw } from 'lucide-react';
import type { DspState, TelemetryFrame } from '../types';
import { readCanvasThemeTokens, type ResolvedTheme } from '../utils/theme';
import { SignalChainStrip } from './SignalChainStrip';
import type { StudioTab } from './TopTransportBar';
import { InfoTip, SoftSlider, ToggleSwitch } from './ui/Controls';

interface Props {
  dsp: DspState;
  telemetryRef: React.MutableRefObject<TelemetryFrame | null>;
  resolvedTheme: ResolvedTheme;
  onPatchDsp: (patch: Partial<DspState>, immediate?: boolean) => void;
  onPostAction?: (url: string, body?: unknown) => Promise<unknown>;
  onNavigateTab?: (tab: StudioTab) => void;
}

function fmtDb(val: number): string {
  if (!Number.isFinite(val) || val <= -80) return '-∞';
  return `${val > 0 ? '+' : ''}${val.toFixed(1)}`;
}

export const MasteringMeterDock: React.FC<Props> = ({
  dsp,
  telemetryRef,
  resolvedTheme,
  onPatchDsp,
  onPostAction,
  onNavigateTab,
}) => {
  const meterCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const peakHoldRef = useRef({ l: -96, r: -96, tpL: -96, tpR: -96, maxTp: -96, gr: 0 });
  const dspRef = useRef(dsp);
  dspRef.current = dsp;
  const tokensRef = useRef(readCanvasThemeTokens());

  // Direct DOM refs for 15Hz acoustic readouts (zero React re-renders)
  const rmsReadoutRef = useRef<HTMLDivElement | null>(null);
  const peakReadoutRef = useRef<HTMLDivElement | null>(null);
  const tpReadoutRef = useRef<HTMLDivElement | null>(null);
  const holdReadoutRef = useRef<HTMLDivElement | null>(null);
  const grReadoutRef = useRef<HTMLDivElement | null>(null);
  const clipReadoutRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    tokensRef.current = readCanvasThemeTokens();
  }, [resolvedTheme]);

  useEffect(() => {
    let rafId = 0;
    let running = true;
    let lastDomUpdate = 0;
    const dbToNorm = (db: number) => Math.min(1, Math.max(0, (db + 60) / 60));

    const draw = (now: number) => {
      if (!running || document.hidden) return;
      const t = tokensRef.current;
      const tel = telemetryRef.current;
      const ph = peakHoldRef.current;
      const telEnabled = dspRef.current.telemetry_enabled;
      const active = telEnabled && tel;

      const rmsL = active ? tel.out_rms_l_db : -96;
      const rmsR = active ? tel.out_rms_r_db : -96;
      const pkL = active ? tel.out_peak_l_db : -96;
      const pkR = active ? tel.out_peak_r_db : -96;
      const tpL = active ? tel.out_true_peak_l_db : -96;
      const tpR = active ? tel.out_true_peak_r_db : -96;
      const gr = active ? tel.limiter_gr_db : 0;

      if (active) {
        ph.l = pkL > ph.l ? pkL : ph.l - 0.16;
        ph.r = pkR > ph.r ? pkR : ph.r - 0.16;
        ph.tpL = tpL > ph.tpL ? tpL : ph.tpL - 0.08;
        ph.tpR = tpR > ph.tpR ? tpR : ph.tpR - 0.08;
        ph.maxTp = Math.max(ph.maxTp, tpL, tpR);
        ph.gr = gr < ph.gr ? gr : ph.gr * 0.9;
      }

      if (now - lastDomUpdate > 66) {
        lastDomUpdate = now;
        if (!active) {
          if (rmsReadoutRef.current) rmsReadoutRef.current.textContent = '— / —';
          if (peakReadoutRef.current) peakReadoutRef.current.textContent = '— / —';
          if (tpReadoutRef.current) tpReadoutRef.current.textContent = '— / —';
          if (holdReadoutRef.current) holdReadoutRef.current.textContent = '—';
          if (grReadoutRef.current) grReadoutRef.current.textContent = '—';
          if (clipReadoutRef.current) clipReadoutRef.current.textContent = '—';
        } else {
          if (rmsReadoutRef.current) {
            rmsReadoutRef.current.textContent = `${fmtDb(rmsL)} / ${fmtDb(rmsR)} dBFS`;
          }
          if (peakReadoutRef.current) {
            peakReadoutRef.current.textContent = `${fmtDb(pkL)} / ${fmtDb(pkR)} dBFS`;
          }
          if (tpReadoutRef.current) {
            tpReadoutRef.current.textContent = `${fmtDb(tpL)} / ${fmtDb(tpR)} dBTP`;
          }
          if (holdReadoutRef.current) {
            holdReadoutRef.current.textContent = `${fmtDb(ph.maxTp)} dBTP`;
          }
          if (grReadoutRef.current) {
            grReadoutRef.current.textContent = `${gr.toFixed(1)} dB`;
          }
          if (clipReadoutRef.current) {
            clipReadoutRef.current.textContent = String(tel.clip_count ?? 0);
            clipReadoutRef.current.style.color =
              (tel.clip_count ?? 0) > 0 ? t.accentCrimson : t.textPrimary;
          }
        }
      }

      const canvas = meterCanvasRef.current;
      if (canvas) {
        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        const w = Math.max(120, Math.floor(rect.width));
        const h = Math.max(140, Math.floor(rect.height));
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

          const padT = 26;
          const padB = 26;
          const barH = h - padT - padB;
          const colW = Math.max(18, Math.min(26, (w - 68) / 3));
          const totalW = colW * 2.85 + 38;
          const startX = Math.max(10, (w - totalW) / 2);
          const xL = startX;
          const xR = xL + colW + 10;
          const xGR = xR + colW + 26;

          ctx.font = `500 9.5px ${t.monoFont}`;
          ctx.textAlign = 'center';
          for (const tick of [0, -3, -6, -12, -18, -24, -36, -48]) {
            const y = padT + (1 - dbToNorm(tick)) * barH;
            ctx.strokeStyle = tick === -6 ? t.chartGridMajor : t.chartGridMinor;
            ctx.beginPath();
            ctx.moveTo(xL, y);
            ctx.lineTo(xR + colW, y);
            ctx.stroke();
            ctx.fillStyle = tick >= -3 ? t.accentCrimson : t.chartLabelMinor;
            ctx.fillText(`${tick}`, xR + colW + 13, y + 3);
          }

          const drawChannel = (x: number, rms: number, pk: number, hold: number, lbl: string) => {
            ctx.fillStyle = t.meterTrack;
            ctx.beginPath();
            ctx.roundRect(x, padT, colW, barH, 4);
            ctx.fill();

            // Semantic Pro-Audio Meter Scale: Green (normal) -> Amber (-6..-1 dB) -> Red (> -1 dB)
            const grad = ctx.createLinearGradient(0, padT + barH, 0, padT);
            grad.addColorStop(0, t.meterBase);
            grad.addColorStop(0.55, t.meterGreen);
            grad.addColorStop(0.89, t.meterAmber);
            grad.addColorStop(0.97, t.meterRed);
            grad.addColorStop(1, t.meterRed);

            const rmsY = padT + (1 - dbToNorm(rms)) * barH;
            const pkY = padT + (1 - dbToNorm(pk)) * barH;
            const holdY = padT + (1 - dbToNorm(hold)) * barH;

            ctx.save();
            ctx.beginPath();
            ctx.roundRect(x, padT, colW, barH, 4);
            ctx.clip();

            ctx.fillStyle = grad;
            ctx.globalAlpha = 0.9;
            ctx.fillRect(x, rmsY, colW, padT + barH - rmsY);
            ctx.globalAlpha = 0.3;
            ctx.fillRect(x, pkY, colW, Math.max(0, rmsY - pkY));
            ctx.globalAlpha = 1;

            if (hold > -59.5) {
              ctx.fillStyle =
                hold > -1.0 ? t.meterRed : hold > -6.0 ? t.meterAmber : t.textPrimary;
              ctx.fillRect(x + 1.5, holdY, colW - 3, 2);
            }
            ctx.restore();

            ctx.fillStyle = t.textSecondary;
            ctx.textAlign = 'center';
            ctx.font = `600 10.5px ${t.monoFont}`;
            ctx.fillText(lbl, x + colW / 2, padT - 9);

            ctx.fillStyle = hold > -1.0 ? t.meterRed : t.textPrimary;
            ctx.font = `500 9.5px ${t.monoFont}`;
            ctx.fillText(hold <= -60 ? '-∞' : hold.toFixed(1), x + colW / 2, h - 9);
          };

          drawChannel(xL, rmsL, pkL, ph.tpL, 'L');
          drawChannel(xR, rmsR, pkR, ph.tpR, 'R');

          // Limiter Gain Reduction Bar
          const grW = colW * 0.84;
          ctx.fillStyle = t.meterTrack;
          ctx.beginPath();
          ctx.roundRect(xGR, padT, grW, barH, 4);
          ctx.fill();

          const grFrac = Math.min(1, Math.max(0, -ph.gr / 12));
          if (grFrac > 0.005) {
            ctx.save();
            ctx.beginPath();
            ctx.roundRect(xGR, padT, grW, barH, 4);
            ctx.clip();
            ctx.fillStyle = t.meterGr;
            ctx.fillRect(xGR, padT, grW, grFrac * barH);
            ctx.restore();
          }

          ctx.fillStyle = t.accentCopper;
          ctx.textAlign = 'center';
          ctx.font = `600 10.5px ${t.monoFont}`;
          ctx.fillText('GR', xGR + grW / 2, padT - 9);
          ctx.font = `500 9.5px ${t.monoFont}`;
          ctx.fillText(`${ph.gr.toFixed(1)}`, xGR + grW / 2, h - 9);

          if (!telEnabled) {
            ctx.fillStyle = t.chartBg;
            ctx.globalAlpha = 0.88;
            ctx.fillRect(0, 0, w, h);
            ctx.globalAlpha = 1;
            ctx.fillStyle = t.textPrimary;
            ctx.font = `600 11px ${t.sansFont}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('Analyseur en pause', w / 2, h / 2 - 8);
            ctx.fillStyle = t.textMuted;
            ctx.font = `500 10px ${t.monoFont}`;
            ctx.fillText('Mode Éco actif', w / 2, h / 2 + 10);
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

  const resetPeaks = () => {
    peakHoldRef.current = { l: -96, r: -96, tpL: -96, tpR: -96, maxTp: -96, gr: 0 };
    if (holdReadoutRef.current && dsp.telemetry_enabled) {
      holdReadoutRef.current.textContent = '-∞ dBTP';
    }
  };

  return (
    <section className="studio-card rounded-xl flex flex-col divide-y divide-[var(--border-subtle)] min-h-0 flex-1 overflow-hidden">
      {/* Header */}
      <div className="px-4 py-2.5 flex items-center justify-between gap-2 bg-[var(--bg-elevated)]">
        <div className="flex items-center gap-2">
          <h2 className="font-display text-[13.5px] font-semibold text-[var(--text-primary)]">
            Observer & Protéger
          </h2>
          <span className="text-[11px] text-[var(--text-muted)] hidden sm:inline">
            Monitoring True-Peak & Dynamique
          </span>
        </div>
        <span className="font-technical text-[11px] font-medium text-[var(--text-secondary)]">
          Préamp appliqué : {dsp.applied_preamp_db > 0 ? '+' : ''}
          {dsp.applied_preamp_db.toFixed(1)} dB
        </span>
      </div>

      {/* Read-only C11 Signal Chain Strip */}
      <SignalChainStrip dsp={dsp} onNavigateTab={onNavigateTab} />

      {/* Split Content: Left Calibrated VU Meters & Live Readouts | Right Protection Controls */}
      <div className="flex flex-1 min-h-0 flex-col sm:flex-row divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-subtle)]">
        {/* Left: Observer Column */}
        <div className="sm:w-[196px] lg:w-[218px] bg-[var(--chart-bg)] shrink-0 flex flex-col divide-y divide-[var(--border-subtle)]">
          <div
            className="relative flex-1 min-h-[165px] cursor-pointer"
            title="Cliquer pour réinitialiser les crêtes mémorisées (Peak Hold)"
            onClick={resetPeaks}
          >
            <canvas ref={meterCanvasRef} className="w-full h-full block" />
            {!dsp.telemetry_enabled && onPostAction && (
              <div className="absolute inset-x-3 bottom-3 flex justify-center">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPatchDsp({ telemetry_enabled: true }, true);
                    void onPostAction('/api/telemetry', { enabled: true });
                  }}
                  className="btn-tactile inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent-copper)] cursor-pointer shadow-sm"
                >
                  <Activity className="h-3 w-3 text-[var(--accent-copper)]" />
                  <span>Activer les mesures</span>
                </button>
              </div>
            )}
          </div>

          {/* Numeric Observed Telemetry Table */}
          <div className="p-2.5 bg-[var(--bg-surface)] flex flex-col gap-1.5 text-[11px]">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[var(--text-secondary)]">Mesures observées</span>
              <button
                type="button"
                onClick={resetPeaks}
                disabled={!dsp.telemetry_enabled}
                className="inline-flex items-center gap-1 text-[10.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                title="Réinitialiser Peak Hold"
              >
                <RotateCcw className="h-2.5 w-2.5" />
                <span>Reset</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-x-2 gap-y-1 font-technical text-[10.5px]">
              <span className="text-[var(--text-muted)]">RMS G / D</span>
              <div ref={rmsReadoutRef} className="text-right text-[var(--text-primary)]">
                — / —
              </div>

              <span className="text-[var(--text-muted)]">Peak G / D</span>
              <div ref={peakReadoutRef} className="text-right text-[var(--text-primary)]">
                — / —
              </div>

              <span className="text-[var(--text-muted)]">True Peak</span>
              <div ref={tpReadoutRef} className="text-right text-[var(--text-primary)]">
                — / —
              </div>

              <span className="text-[var(--text-muted)]">Peak Hold</span>
              <div ref={holdReadoutRef} className="text-right text-[var(--accent-copper-text)]">
                —
              </div>

              <span className="text-[var(--text-muted)]">Réduction GR</span>
              <div ref={grReadoutRef} className="text-right text-[var(--accent-copper-text)]">
                —
              </div>

              <span className="text-[var(--text-muted)]">Écrêtages</span>
              <div ref={clipReadoutRef} className="text-right text-[var(--text-primary)]">
                —
              </div>
            </div>
          </div>
        </div>

        {/* Right: Protection & Gain Staging Controls */}
        <div className="flex-1 flex flex-col divide-y divide-[var(--border-subtle)] min-w-0 overflow-y-auto bg-[var(--bg-elevated)]">
          {/* Applied Values Budget Summary */}
          <div className="px-4 py-2.5 bg-[var(--bg-surface)] flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
              Valeurs appliquées
            </span>
            <div className="flex items-center gap-3 flex-wrap font-technical text-[11px]">
              <span title="Headroom calculé depuis la crête EQ combinée">
                <span className="text-[var(--text-muted)]">Headroom </span>
                <strong className="text-[var(--text-primary)]">
                  {dsp.auto_headroom ? `${dsp.computed_headroom_db.toFixed(1)} dB` : 'Manuel'}
                </strong>
              </span>
              <span title="Rattrapage 0 LU réellement appliqué">
                <span className="text-[var(--text-muted)]">Makeup 0 LU </span>
                <strong className="text-[var(--accent-sage)]">
                  +{(dsp.auto_makeup_db ?? 0).toFixed(1)} dB
                </strong>
              </span>
              <span title="Écart appliqué au signal brut lors de la comparaison A/B Match">
                <span className="text-[var(--text-muted)]">Écart A/B </span>
                <strong className="text-[var(--accent-copper-text)]">
                  {dsp.ab_match_offset_db > 0 ? '+' : ''}
                  {dsp.ab_match_offset_db.toFixed(1)} dB
                </strong>
              </span>
            </div>
          </div>

          {/* 1. Headroom & 0 LU Compensation */}
          <div className="p-4 flex flex-col gap-3">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              Headroom & compensation de niveau
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1 text-xs font-medium text-[var(--text-primary)]">
                    <span>Auto-Headroom</span>
                    <InfoTip term="headroom" />
                  </div>
                  <div className="font-technical text-[10.5px] text-[var(--text-muted)]">
                    {dsp.auto_headroom ? `${dsp.computed_headroom_db.toFixed(1)} dB` : 'Désactivé'}
                  </div>
                </div>
                <ToggleSwitch
                  size="sm"
                  label="Activer l’Auto-Headroom"
                  checked={dsp.auto_headroom}
                  onChange={(auto_headroom) => onPatchDsp({ auto_headroom }, true)}
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1 text-xs font-medium text-[var(--text-primary)]">
                    <span>Niveau 0 LU</span>
                    <InfoTip term="zero_lu" align="right" />
                  </div>
                  <div className="font-technical text-[10.5px] text-[var(--text-muted)]">
                    {!dsp.limiter_enabled
                      ? 'Requiert limiteur'
                      : dsp.loudness_compensate
                      ? `+${(dsp.auto_makeup_db ?? 0).toFixed(1)} dB`
                      : 'Off'}
                  </div>
                </div>
                <ToggleSwitch
                  size="sm"
                  label="Activer la compensation 0 LU"
                  checked={dsp.loudness_compensate}
                  onChange={(loudness_compensate) => onPatchDsp({ loudness_compensate }, true)}
                />
              </div>
            </div>

            <SoftSlider
              bipolar
              label="Ajustement préamp manuel"
              valueText={`${dsp.manual_preamp_db > 0 ? '+' : ''}${dsp.manual_preamp_db.toFixed(1)} dB`}
              min={-12}
              max={6}
              step={0.2}
              defaultValue={0}
              value={dsp.manual_preamp_db}
              onChange={(v) => onPatchDsp({ manual_preamp_db: v })}
            />
          </div>

          {/* 2. True-Peak Brickwall Limiter */}
          <div className="p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Limiteur True-Peak (4×)
                </span>
                <InfoTip term="true_peak" />
                <span className="font-technical text-[11px] text-[var(--text-muted)]">
                  {dsp.limiter_enabled ? `${dsp.limiter_ceiling_db.toFixed(1)} dBTP` : 'Off'}
                </span>
              </div>
              <ToggleSwitch
                size="sm"
                label="Activer le limiteur True-Peak"
                checked={dsp.limiter_enabled}
                onChange={(limiter_enabled) => onPatchDsp({ limiter_enabled }, true)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <SoftSlider
                disabled={!dsp.limiter_enabled}
                label="Plafond numérique"
                valueText={`${dsp.limiter_ceiling_db.toFixed(1)} dBTP`}
                min={-3.0}
                max={-0.1}
                step={0.1}
                defaultValue={-0.3}
                value={dsp.limiter_ceiling_db}
                onChange={(v) => onPatchDsp({ limiter_ceiling_db: v })}
              />
              <SoftSlider
                disabled={!dsp.limiter_enabled}
                label="Relâchement"
                valueText={`${Math.round(dsp.limiter_release_ms)} ms`}
                min={20}
                max={250}
                step={5}
                defaultValue={80}
                value={dsp.limiter_release_ms}
                onChange={(v) => onPatchDsp({ limiter_release_ms: v })}
              />
            </div>

            <p className="text-[11px] text-[var(--text-muted)] leading-snug">
              Empêche l’écrêtage numérique inter-échantillons avant le DAC ; ne garantit pas un
              niveau de pression acoustique (SPL) sans risque auditif.
            </p>
          </div>

          {/* 3. Fletcher-Munson ISO-226 Dynamic Loudness */}
          <div className="p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Isotonie ISO-226
                </span>
                <InfoTip term="iso_226" />
                <span className="font-technical text-[11px] text-[var(--text-muted)]">
                  {dsp.loudness_enabled ? `${Math.round(dsp.loudness_phon)} Phon` : 'Off'}
                </span>
              </div>
              <ToggleSwitch
                size="sm"
                tone="copper"
                label="Activer l’isotonie ISO-226"
                checked={dsp.loudness_enabled}
                onChange={(loudness_enabled) => onPatchDsp({ loudness_enabled }, true)}
              />
            </div>

            <SoftSlider
              tone="copper"
              label="Niveau d’écoute cible"
              valueText={`${Math.round(dsp.loudness_phon)} Phon`}
              min={45}
              max={83}
              step={1}
              defaultValue={65}
              value={dsp.loudness_phon}
              onChange={(v) => onPatchDsp({ loudness_phon: v, loudness_enabled: true })}
              leftHint="Nuit / Calme"
              rightHint="Référence 83"
            />
          </div>
        </div>
      </div>
    </section>
  );
};
