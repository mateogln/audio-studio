import React, { useEffect, useRef } from 'react';
import { Leaf } from 'lucide-react';
import type { AutoEqProfile, DspState, TelemetryFrame } from '../types';

interface Props {
  dsp: DspState;
  autoeqProfiles: AutoEqProfile[];
  telemetryRef: React.MutableRefObject<TelemetryFrame | null>;
  onToggleEco: () => void;
}

export const StatusFooter: React.FC<Props> = ({
  dsp,
  autoeqProfiles,
  telemetryRef,
  onToggleEco,
}) => {
  const miniMeterRef = useRef<HTMLCanvasElement | null>(null);
  const smoothRef = useRef({ l: 0, r: 0 });
  const telEnabledRef = useRef(dsp.telemetry_enabled);
  telEnabledRef.current = dsp.telemetry_enabled;

  useEffect(() => {
    let rafId = 0;
    const toNorm = (db: number) => Math.min(1, Math.max(0, (db + 58) / 58));

    const draw = () => {
      const canvas = miniMeterRef.current;
      if (canvas) {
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

          const tel = telEnabledRef.current ? telemetryRef.current : null;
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
          grad.addColorStop(0, '#3F444D');
          grad.addColorStop(0.7, '#2B7A52');
          grad.addColorStop(0.92, '#C2591A');
          grad.addColorStop(1, '#B83232');

          ctx.fillStyle = '#E4E2DA';
          ctx.beginPath();
          ctx.roundRect(0, 1, w, 3, 1.5);
          ctx.fill();
          if (smoothRef.current.l > 0.01) {
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.roundRect(0, 1, Math.max(3, smoothRef.current.l * w), 3, 1.5);
            ctx.fill();
          }

          ctx.fillStyle = '#E4E2DA';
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
  }, [telemetryRef]);

  const activeAutoEq = autoeqProfiles.find((p) => p.id === dsp.autoeq_profile_id);

  const statusInfo =
    dsp.bypass_mode === 'off'
      ? { dot: 'bg-[#2B7A52]', text: 'DSP actif' }
      : dsp.bypass_mode === 'loudness_match'
      ? {
          dot: 'bg-[#C2591A]',
          text: `A/B (${dsp.ab_match_offset_db > 0 ? '+' : ''}${dsp.ab_match_offset_db.toFixed(1)} dB)`,
        }
      : { dot: 'bg-[#B83232]', text: 'Bypass brut' };

  return (
    <footer className="shrink-0 h-[34px] px-5 bg-[#FAF9F6] border-t border-black/8 flex items-center justify-between gap-4 text-[11px] text-[#7B7F88]">
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-1.5 shrink-0">
          <span className={`h-[6px] w-[6px] rounded-full transition-colors duration-250 ${statusInfo.dot}`} />
          <span className="font-medium text-[#3D4047]">{statusInfo.text}</span>
        </div>

        <span className="text-black/15">·</span>

        <div className="flex items-center gap-2 shrink-0" title="Niveau de sortie stéréo L / R">
          <span className="font-technical text-[10px] text-[#8E929B]">OUT</span>
          <canvas ref={miniMeterRef} className="w-[92px] h-[10px] block" />
        </div>

        {activeAutoEq && (
          <>
            <span className="text-black/15 hidden sm:inline">·</span>
            <span className="truncate hidden sm:inline text-[#8E929B]">
              {activeAutoEq.name}{' '}
              <span className="font-technical text-[10.5px]">
                ({Math.round(dsp.autoeq_intensity_pct)}%)
              </span>
            </span>
          </>
        )}
      </div>

      <div className="flex items-center gap-3 shrink-0">
        <span className="font-technical text-[10px] text-[#A2A6AF] hidden xl:inline">
          1–3 vues · B A/B
        </span>
        <span className="text-black/15 hidden xl:inline">·</span>
        <span className="font-technical text-[10.5px] text-[#8E929B] hidden md:inline">
          Préamp {dsp.applied_preamp_db > 0 ? '+' : ''}
          {dsp.applied_preamp_db.toFixed(1)} dB
        </span>

        <button
          type="button"
          onClick={onToggleEco}
          className={`btn-tactile btn-icon-leaf inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium cursor-pointer border ${
            !dsp.telemetry_enabled
              ? 'bg-[#EEF7F2] border-[#2B7A52]/25 text-[#236744]'
              : 'bg-white border-black/8 text-[#5C6069] hover:text-[#15171A]'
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
