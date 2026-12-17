import React from 'react';
import { BluetoothConnected, Cable, Speaker } from 'lucide-react';
import type { ActiveStream, DspState, HardwareSnapshot } from '../types';
import { SegmentedControl, ToggleSwitch } from './ui/Controls';

interface Props {
  streams: ActiveStream[];
  dsp: DspState;
  hardware: HardwareSnapshot;
  onPatchDsp: (patch: Partial<DspState>, immediate?: boolean) => void;
  onPostAction: (url: string, body?: unknown) => Promise<unknown>;
}

export const ActiveStreamsPanel: React.FC<Props> = ({
  streams,
  dsp,
  hardware,
  onPatchDsp,
  onPostAction,
}) => {
  const activeSink = hardware.active_sink;
  const isWiredHeadphones =
    activeSink?.kind === 'wired_analog' &&
    activeSink.active_port.toLowerCase().includes('headphones');

  return (
    <section className="studio-card rounded-xl flex flex-col divide-y divide-black/7 flex-1 min-h-0 overflow-hidden">
      {/* Header */}
      <div className="px-4 py-2.5 flex items-center justify-between gap-2 bg-white">
        <h2 className="font-display text-[13px] font-semibold text-[#15171A]">
          Applications actives
        </h2>
        <span className="font-technical text-[11px] text-[#8E929B]">
          {streams.length} flux
        </span>
      </div>

      {/* Flat Hairline-Divided Stream List (Zero Nested Grey Boxes) */}
      <div className="flex-1 overflow-y-auto bg-white">
        {streams.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center p-8 text-center gap-1.5">
            <div className="text-xs font-medium text-[#5C6069]">Aucun flux audio en cours</div>
            <p className="text-[11.5px] text-[#8E929B] max-w-[240px] leading-relaxed">
              Les applications en lecture apparaissent ici pour choisir leur routage DSP ou Direct.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-black/6">
            {streams.map((st) => (
              <div
                key={st.index}
                className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#FAF9F6]/70 transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`h-[6px] w-[6px] rounded-full shrink-0 ${
                        st.corked ? 'bg-[#C8C4BC]' : 'bg-[#2B7A52]'
                      }`}
                      title={st.corked ? 'En pause' : 'En lecture'}
                    />
                    <span className="text-xs font-semibold text-[#15171A] truncate">
                      {st.app_name}
                    </span>
                    <span
                      className={`font-technical text-[10.5px] shrink-0 ${
                        st.channels >= 6 ? 'text-[#2B7A52]' : 'text-[#8E929B]'
                      }`}
                    >
                      {st.channel_label} · {st.rate}
                    </span>
                  </div>
                  {st.media_name && st.media_name !== st.app_name && (
                    <div className="text-[11px] text-[#7B7F88] truncate pl-3.5 mt-0.5">
                      {st.media_name}
                    </div>
                  )}
                </div>

                <SegmentedControl<'dsp' | 'direct'>
                  size="xs"
                  value={st.routed_to}
                  onChange={(target) => {
                    if (target !== st.routed_to) {
                      void onPostAction('/api/streams/route', {
                        stream_index: st.index,
                        target,
                      });
                    }
                  }}
                  options={[
                    { value: 'dsp', label: 'DSP' },
                    { value: 'direct', label: 'Direct', activeTone: 'copper' },
                  ]}
                />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Integrated Bottom Hardware & Eco Strip */}
      <div className="px-4 py-3 bg-[#FAF9F6] flex flex-col gap-2.5 shrink-0">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[#5C6069] shrink-0">
              {activeSink?.kind === 'bluetooth' ? (
                <BluetoothConnected className="h-3.5 w-3.5" />
              ) : activeSink?.kind === 'wired_analog' && !isWiredHeadphones ? (
                <Speaker className="h-3.5 w-3.5" />
              ) : (
                <Cable className="h-3.5 w-3.5" />
              )}
            </span>
            <div className="min-w-0">
              <div className="text-xs font-medium text-[#15171A] truncate">
                {activeSink?.description || 'Aucune sortie détectée'}
              </div>
              <div className="font-technical text-[10px] text-[#8E929B] truncate">
                {(dsp.sample_rate / 1000).toFixed(1)} kHz · f64 · Q:{hardware.quantum}
              </div>
            </div>
          </div>

          {activeSink && (
            <span className="font-technical text-[11px] font-medium text-[#3D4047] shrink-0">
              {activeSink.volume_pct ?? 100}%
            </span>
          )}
        </div>

        <div className="pt-2 border-t border-black/6 flex items-center justify-between gap-2">
          <span className="text-xs text-[#5C6069]">
            Analyseurs temps réel{' '}
            <span className="font-technical text-[10.5px] text-[#8E929B]">
              ({dsp.telemetry_enabled ? '60 ips' : 'éco'})
            </span>
          </span>
          <ToggleSwitch
            size="sm"
            checked={dsp.telemetry_enabled}
            onChange={(next) => {
              onPatchDsp({ telemetry_enabled: next }, true);
              void onPostAction('/api/telemetry', { enabled: next });
            }}
          />
        </div>
      </div>
    </section>
  );
};
