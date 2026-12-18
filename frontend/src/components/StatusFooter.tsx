import React, { useEffect, useRef } from 'react';
import { Leaf } from 'lucide-react';
import type { AutoEqProfile, DspState, HardwareSnapshot, TelemetryFrame } from '../types';
import { readCanvasThemeTokens, type ResolvedTheme } from '../utils/theme';

interface Props {
  dsp: DspState;
  hardware: HardwareSnapshot;
  connected: boolean;
  autoeqProfiles: AutoEqProfile[];
  telemetryRef: React.MutableRefObject<TelemetryFrame | null>;
  resolvedTheme: ResolvedTheme;
  onToggleEco: () => void;
}

export const StatusFooter: React.FC<Props> = ({
  dsp,
  hardware,
  connected,
  autoeqProfiles,
  telemetryRef,
  resolvedTheme,
  onToggleEco,
}) => {
  const miniMeterRef = useRef<HTMLCanvasElement | null>(null);
  const signalTextRef = useRef<HTMLSpanElement | null>(null);
  const smoothRef = useRef({ l: 0, r: 0 });
  const telEnabledRef = useRef(dsp.telemetry_enabled);
  telEnabledRef.current = dsp.telemetry_enabled;
  const tokensRef = useRef(readCanvasThemeTokens());

  useEffect(() => {
    tokensRef.current = readCanvasThemeTokens();
  }, [resolvedTheme]);

  useEffect(() => {
    if (!dsp.telemetry_enabled) {
      smoothRef.current = { l: 0, r: 0 };
      return;
    }

    let rafId = 0;
    let lastLabelTs = 0;
    const toNorm = (db: number) => Math.min(1, Math.max(0, (db + 58) / 58));

    const draw = (now: number) => {
      if (document.hidden) {
        rafId = requestAnimationFrame(draw);
        return;
      }

      const canvas = miniMeterRef.current;
      const tel = telEnabledRef.current ? telemetryRef.current : null;

      if (signalTextRef.current && now - lastLabelTs > 150) {
        lastLabelTs = now;
        if (!tel) {
          signalTextRef.current.textContent = 'En attente';
        } else {
          const pk = Math.max(tel.out_peak_l_db, tel.out_peak_r_db);
          signalTextRef.current.textContent = pk > -75 ? 'Signal' : 'Silence';
        }
      }

      if (canvas) {
        const t = tokensRef.current;
        const dpr = window.devicePixelRatio || 1;
        const w = 92;
        const h = 10;
        if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
          canvas.width = Math.floor(w * dpr);
          canvas.height = Math.floor(h * dpr);
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);
          ctx.clearRect(0, 0, w, h);

          const targetL = tel ? toNorm(tel.out_rms_l_db) : 0;
          const targetR = tel ? toNorm(tel.out_rms_r_db) : 0;

          smoothRef.current.l =
            targetL > smoothRef.current.l
              ? smoothRef.current.l * 0.4 + targetL * 0.6
              : smoothRef.current.l * 0.85 + targetL * 0.15;
          smoothRef.current.r =
            targetR > smoothRef.current.r
              ? smoothRef.current.r * 0.4 + targetR * 0.6
              : smoothRef.current.r * 0.85 + targetR * 0.15;

          const grad = ctx.createLinearGradient(0, 0, w, 0);
          grad.addColorStop(0, t.meterBase);
          grad.addColorStop(0.68, t.meterGreen);
          grad.addColorStop(0.9, t.meterAmber);
          grad.addColorStop(1, t.meterRed);

          ctx.fillStyle = t.meterTrack;
          ctx.beginPath();
          ctx.roundRect(0, 1, w, 3, 1.5);
          ctx.fill();
          if (smoothRef.current.l > 0.01) {
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.roundRect(0, 1, Math.max(3, smoothRef.current.l * w), 3, 1.5);
            ctx.fill();
          }

          ctx.fillStyle = t.meterTrack;
          ctx.beginPath();
          ctx.roundRect(0, 6, w, 3, 1.5);
          ctx.fill();
          if (smoothRef.current.r > 0.01) {
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.roundRect(0, 6, Math.max(3, smoothRef.current.r * w), 3, 1.5);
            ctx.fill();
          }

          ctx.restore();
        }
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [telemetryRef, dsp.telemetry_enabled]);

  const activeAutoEq = autoeqProfiles.find((p) => p.id === dsp.autoeq_profile_id);

  // Explicit, non-contradictory system status hierarchy
  const statusInfo = !connected
    ? { dot: 'bg-[var(--accent-crimson)]', text: 'Interface hors ligne' }
    : !hardware.engine_running
    ? { dot: 'bg-[var(--accent-amber)]', text: 'Moteur DSP arrêté' }
    : dsp.bypass_mode === 'off'
    ? { dot: 'bg-[var(--accent-sage)]', text: 'DSP actif' }
    : dsp.bypass_mode === 'loudness_match'
    ? {
        dot: 'bg-[var(--accent-copper)]',
        text: `A/B (${dsp.ab_match_offset_db > 0 ? '+' : ''}${dsp.ab_match_offset_db.toFixed(1)} dB)`,
      }
    : { dot: 'bg-[var(--accent-crimson)]', text: 'Bypass brut' };

  return (
    <footer className="shrink-0 h-[34px] px-4 lg:px-5 bg-[var(--bg-surface)] border-t border-[var(--border-subtle)] flex items-center justify-between gap-4 text-[11.5px] text-[var(--text-secondary)]">
      <div className="flex items-center gap-2.5 lg:gap-3 min-w-0">
        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`h-[6px] w-[6px] rounded-full transition-colors duration-200 ${statusInfo.dot}`}
          />
          <span className="font-medium text-[var(--text-primary)]">{statusInfo.text}</span>
        </div>

        <span className="text-[var(--border-strong)]" aria-hidden="true">
          ·
        </span>

        {dsp.telemetry_enabled ? (
          <div className="flex items-center gap-2 shrink-0" title="Niveau de sortie stéréo L / R">
            <span className="font-technical text-[10.5px] text-[var(--text-muted)]">OUT</span>
            <canvas ref={miniMeterRef} className="w-[92px] h-[10px] block" />
            <span
              ref={signalTextRef}
              className="font-technical text-[10.5px] text-[var(--text-muted)] hidden md:inline"
            >
              En attente
            </span>
          </div>
        ) : (
          <span className="font-technical text-[11px] text-[var(--text-muted)] shrink-0">
            Analyseur en pause
          </span>
        )}

        {activeAutoEq && (
          <>
            <span className="text-[var(--border-strong)] hidden sm:inline" aria-hidden="true">
              ·
            </span>
            <span
              className="truncate hidden sm:inline text-[var(--text-muted)]"
              title={`Calibration AutoEq : ${activeAutoEq.name} (${Math.round(dsp.autoeq_intensity_pct)}%)`}
            >
              {activeAutoEq.name}{' '}
              <span className="font-technical text-[11px]">
                ({Math.round(dsp.autoeq_intensity_pct)}%)
              </span>
            </span>
          </>
        )}
      </div>

      <div className="flex items-center gap-2.5 lg:gap-3 shrink-0">
        <span className="font-technical text-[10.5px] text-[var(--text-muted)] hidden xl:inline">
          Ctrl+K · 1–3 · B · F · M
        </span>
        <span className="text-[var(--border-strong)] hidden xl:inline" aria-hidden="true">
          ·
        </span>
        <span className="font-technical text-[11px] text-[var(--text-secondary)] hidden md:inline">
          {(dsp.sample_rate / 1000).toFixed(1)} kHz · Q:{hardware.quantum}
        </span>
        <span className="text-[var(--border-strong)] hidden md:inline" aria-hidden="true">
          ·
        </span>
        <span className="font-technical text-[11px] text-[var(--text-secondary)] hidden sm:inline">
          Préamp {dsp.applied_preamp_db > 0 ? '+' : ''}
          {dsp.applied_preamp_db.toFixed(1)} dB
        </span>

        <button
          type="button"
          onClick={onToggleEco}
          aria-pressed={!dsp.telemetry_enabled}
          className={`btn-tactile btn-icon-leaf inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium cursor-pointer border ${
            !dsp.telemetry_enabled
              ? 'bg-[var(--accent-sage-soft)] border-[var(--accent-sage-border)] text-[var(--accent-sage)]'
              : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
          title="Couper ou réactiver les analyseurs FFT & VU-mètres (~0 % CPU en mode Éco)"
        >
          <Leaf className="h-3 w-3" />
          <span>{dsp.telemetry_enabled ? 'Mode Éco' : 'Éco (0%)'}</span>
        </button>
      </div>
    </footer>
  );
};
