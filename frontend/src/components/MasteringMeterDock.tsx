import React, { useEffect, useRef } from 'react';
import type { DspState, TelemetryFrame } from '../types';
import { SoftSlider, ToggleSwitch } from './ui/Controls';

interface Props {
  dsp: DspState;
  telemetryRef: React.MutableRefObject<TelemetryFrame | null>;
  onPatchDsp: (patch: Partial<DspState>, immediate?: boolean) => void;
}

export const MasteringMeterDock: React.FC<Props> = ({ dsp, telemetryRef, onPatchDsp }) => {
  const meterCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const peakHoldRef = useRef({ l: -96, r: -96, tpL: -96, tpR: -96, gr: 0 });
  const dspRef = useRef(dsp);
  dspRef.current = dsp;

  useEffect(() => {
    let rafId = 0;
    const dbToNorm = (db: number) => Math.min(1, Math.max(0, (db + 60) / 60));

    const draw = () => {
      const canvas = meterCanvasRef.current;
      if (canvas) {
        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        const w = Math.max(120, Math.floor(rect.width));
        const h = Math.max(120, Math.floor(rect.height));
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

          const tel = telemetryRef.current;
          const ph = peakHoldRef.current;
          const active = dspRef.current.telemetry_enabled && tel;

          const rmsL = active ? tel.out_rms_l_db : -96;
          const rmsR = active ? tel.out_rms_r_db : -96;
          const pkL = active ? tel.out_peak_l_db : -96;
          const pkR = active ? tel.out_peak_r_db : -96;
          const tpL = active ? tel.out_true_peak_l_db : -96;
          const tpR = active ? tel.out_true_peak_r_db : -96;
          const gr = active ? tel.limiter_gr_db : 0;

          ph.l = pkL > ph.l ? pkL : ph.l - 0.18;
          ph.r = pkR > ph.r ? pkR : ph.r - 0.18;
          ph.tpL = tpL > ph.tpL ? tpL : ph.tpL - 0.08;
          ph.tpR = tpR > ph.tpR ? tpR : ph.tpR - 0.08;
          ph.gr = gr < ph.gr ? gr : ph.gr * 0.9;

          const padT = 26;
          const padB = 26;
          const barH = h - padT - padB;
          const colW = Math.max(18, Math.min(26, (w - 64) / 3));
          const totalW = colW * 2.85 + 34;
          const startX = Math.max(10, (w - totalW) / 2);
          const xL = startX;
          const xR = xL + colW + 10;
          const xGR = xR + colW + 24;

          ctx.font = '500 9.5px "IBM Plex Mono", ui-monospace, monospace';
          ctx.fillStyle = '#8E929B';
          ctx.textAlign = 'center';
          for (const tick of [0, -6, -12, -24, -48]) {
            const y = padT + (1 - dbToNorm(tick)) * barH;
            ctx.strokeStyle = 'rgba(21, 23, 26, 0.06)';
            ctx.beginPath();
            ctx.moveTo(xL, y);
            ctx.lineTo(xR + colW, y);
            ctx.stroke();
            ctx.fillText(`${tick}`, xR + colW + 12, y + 3);
          }

          const drawChannel = (x: number, rms: number, pk: number, hold: number, lbl: string) => {
            ctx.fillStyle = '#EAE8E1';
            ctx.beginPath();
            ctx.roundRect(x, padT, colW, barH, 4);
            ctx.fill();

            // Restrained hardware studio meter gradient (Ink/Sage -> Copper -> Crimson)
            const grad = ctx.createLinearGradient(0, padT + barH, 0, padT);
            grad.addColorStop(0, '#3F444D');
            grad.addColorStop(0.68, '#2B7A52');
            grad.addColorStop(0.89, '#C2591A');
            grad.addColorStop(1, '#B83232');

            const rmsY = padT + (1 - dbToNorm(rms)) * barH;
            const pkY = padT + (1 - dbToNorm(pk)) * barH;
            const holdY = padT + (1 - dbToNorm(hold)) * barH;

            ctx.save();
            ctx.beginPath();
            ctx.roundRect(x, padT, colW, barH, 4);
            ctx.clip();

            ctx.fillStyle = grad;
            ctx.globalAlpha = 0.88;
            ctx.fillRect(x, rmsY, colW, padT + barH - rmsY);
            ctx.globalAlpha = 0.28;
            ctx.fillRect(x, pkY, colW, Math.max(0, rmsY - pkY));
            ctx.globalAlpha = 1;

            if (hold > -59.5) {
              ctx.fillStyle = hold > -0.4 ? '#B83232' : '#15171A';
              ctx.fillRect(x + 1.5, holdY, colW - 3, 2);
            }
            ctx.restore();

            ctx.fillStyle = '#5C6069';
            ctx.textAlign = 'center';
            ctx.font = '600 10px "IBM Plex Mono", ui-monospace, monospace';
            ctx.fillText(lbl, x + colW / 2, padT - 9);

            ctx.fillStyle = hold > -0.5 ? '#B83232' : '#3D4047';
            ctx.font = '500 9.5px "IBM Plex Mono", ui-monospace, monospace';
            ctx.fillText(hold <= -60 ? '-∞' : hold.toFixed(1), x + colW / 2, h - 9);
          };

          drawChannel(xL, rmsL, pkL, ph.tpL, 'L');
          drawChannel(xR, rmsR, pkR, ph.tpR, 'R');

          // Limiter Gain Reduction Bar (Matte Copper)
          const grW = colW * 0.82;
          ctx.fillStyle = '#EAE8E1';
          ctx.beginPath();
          ctx.roundRect(xGR, padT, grW, barH, 4);
          ctx.fill();

          const grFrac = Math.min(1, Math.max(0, -ph.gr / 12));
          if (grFrac > 0.005) {
            ctx.save();
            ctx.beginPath();
            ctx.roundRect(xGR, padT, grW, barH, 4);
            ctx.clip();
            ctx.fillStyle = '#C2591A';
            ctx.fillRect(xGR, padT, grW, grFrac * barH);
            ctx.restore();
          }

          ctx.fillStyle = '#A84A12';
          ctx.textAlign = 'center';
          ctx.font = '600 10px "IBM Plex Mono", ui-monospace, monospace';
          ctx.fillText('GR', xGR + grW / 2, padT - 9);
          ctx.font = '500 9.5px "IBM Plex Mono", ui-monospace, monospace';
          ctx.fillText(`${ph.gr.toFixed(1)}`, xGR + grW / 2, h - 9);

          if (!dspRef.current.telemetry_enabled) {
            ctx.fillStyle = 'rgba(250, 249, 246, 0.82)';
            ctx.fillRect(0, 0, w, h);
            ctx.fillStyle = '#5C6069';
            ctx.font = '600 10.5px "Instrument Sans", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('Mode Éco', w / 2, h / 2 - 7);
            ctx.fillStyle = '#8E929B';
            ctx.font = '500 9.5px "IBM Plex Mono", monospace';
            ctx.fillText('VU en pause', w / 2, h / 2 + 9);
          }

          ctx.restore();
        }
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [telemetryRef]);

  return (
    <section className="studio-card rounded-xl flex flex-col divide-y divide-black/7 min-h-0 flex-1 overflow-hidden">
      {/* Header */}
      <div className="px-4 py-2.5 flex items-center justify-between gap-2 bg-white">
        <h2 className="font-display text-[13px] font-semibold text-[#15171A]">
          Mastering & dynamique
        </h2>
        <span className="font-technical text-[11px] font-medium text-[#5C6069]">
          Préamp {dsp.applied_preamp_db > 0 ? '+' : ''}
          {dsp.applied_preamp_db.toFixed(1)} dB
        </span>
      </div>

      {/* Split Content: Integrated Full-Height Meters | Clean Hairline-Divided Controls */}
      <div className="flex flex-1 min-h-0 divide-x divide-black/7">
        {/* Left: Full-bleed VU + GR Meter Strip (Click to reset peak hold) */}
        <div
          className="w-[156px] bg-[#FAF9F6] shrink-0 flex flex-col cursor-pointer"
          title="Cliquer pour réinitialiser les crêtes mémorisées"
          onClick={() => {
            peakHoldRef.current = { l: -96, r: -96, tpL: -96, tpR: -96, gr: 0 };
          }}
        >
          <canvas ref={meterCanvasRef} className="w-full h-full block flex-1" />
        </div>

        {/* Right: 3 Clean Hairline-Separated Sections (Zero Nested Boxes) */}
        <div className="flex-1 flex flex-col divide-y divide-black/7 min-w-0 overflow-y-auto bg-white">
          {/* 1. Headroom & 0 LU Compensation */}
          <div className="p-4 flex flex-col gap-3">
            <span className="text-xs font-semibold text-[#15171A]">Headroom & niveau</span>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#3D4047]">Auto-Headroom</div>
                  <div className="font-technical text-[10.5px] text-[#8E929B]">
                    {dsp.auto_headroom ? `${dsp.computed_headroom_db.toFixed(1)} dB` : 'Manuel'}
                  </div>
                </div>
                <ToggleSwitch
                  size="sm"
                  checked={dsp.auto_headroom}
                  onChange={(auto_headroom) => onPatchDsp({ auto_headroom }, true)}
                />
              </div>

              <div
                className="flex items-center justify-between gap-2"
                title="Compensation auto du niveau perçu (0 LU vs son brut) protégée par le limiteur True-Peak"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#3D4047]">Niveau 0 LU</div>
                  <div className="font-technical text-[10.5px] text-[#8E929B]">
                    {dsp.loudness_compensate ? `+${(dsp.auto_makeup_db ?? 0).toFixed(1)} dB` : 'Off'}
                  </div>
                </div>
                <ToggleSwitch
                  size="sm"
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
              <div className="flex items-baseline gap-2.5">
                <span className="text-xs font-semibold text-[#15171A]">Limiteur True-Peak</span>
                <span className="font-technical text-[10.5px] text-[#8E929B]">
                  {dsp.limiter_enabled ? `${dsp.limiter_ceiling_db.toFixed(1)} dBTP` : 'Off'}
                </span>
              </div>
              <ToggleSwitch
                size="sm"
                checked={dsp.limiter_enabled}
                onChange={(limiter_enabled) => onPatchDsp({ limiter_enabled }, true)}
              />
            </div>

            <SoftSlider
              disabled={!dsp.limiter_enabled}
              label="Plafond"
              valueText={`${dsp.limiter_ceiling_db.toFixed(1)} dBTP`}
              min={-3.0}
              max={-0.1}
              step={0.1}
              defaultValue={-0.3}
              value={dsp.limiter_ceiling_db}
              onChange={(v) => onPatchDsp({ limiter_ceiling_db: v })}
            />
          </div>

          {/* 3. Fletcher-Munson ISO-226 Dynamic Loudness */}
          <div className="p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-baseline gap-2.5">
                <span className="text-xs font-semibold text-[#15171A]">Isotonie ISO-226</span>
                <span className="font-technical text-[10.5px] text-[#8E929B]">
                  {dsp.loudness_enabled ? `${Math.round(dsp.loudness_phon)} Phon` : 'Off'}
                </span>
              </div>
              <ToggleSwitch
                size="sm"
                tone="copper"
                checked={dsp.loudness_enabled}
                onChange={(loudness_enabled) => onPatchDsp({ loudness_enabled }, true)}
              />
            </div>

            <SoftSlider
              tone="copper"
              label="Niveau d'écoute cible"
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
