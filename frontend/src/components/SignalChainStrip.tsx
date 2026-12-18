import React from 'react';
import { ArrowRight } from 'lucide-react';
import type { DspState } from '../types';
import type { StudioTab } from './TopTransportBar';

interface Props {
  dsp: DspState;
  onNavigateTab?: (tab: StudioTab) => void;
}

interface ChainStage {
  id: string;
  label: string;
  detail: string;
  status: 'active' | 'off' | 'bypassed';
  tab?: StudioTab;
}

export const SignalChainStrip: React.FC<Props> = ({ dsp, onNavigateTab }) => {
  const isBypassed = dsp.bypass_mode !== 'off';

  const spatialLabel =
    dsp.spatial_engine === 'direct'
      ? 'Direct 2.0'
      : dsp.spatial_engine === 'bs2b'
      ? 'BS2B'
      : dsp.spatial_engine === 'parametric'
      ? 'Param 3D'
      : 'SOFA/HRIR';

  const eqActiveCount = dsp.user_eq_bands.filter((b) => b.enabled).length;
  const eqHasEffect =
    dsp.autoeq_intensity_pct > 0 ||
    dsp.user_eq_bands.some((b) => b.enabled && Math.abs(b.gain_db) >= 0.05) ||
    dsp.loudness_enabled;

  const stages: ChainStage[] = [
    {
      id: 'in',
      label: 'Entrée 7.1',
      detail: 'PipeWire',
      status: 'active',
    },
    {
      id: 'upmix',
      label: 'Upmix',
      detail:
        dsp.upmix_mode === 'off'
          ? 'Off'
          : dsp.upmix_mode === 'smart'
          ? 'Auto'
          : 'Forcé',
      status: isBypassed ? 'bypassed' : dsp.upmix_mode === 'off' ? 'off' : 'active',
      tab: 'spatial',
    },
    {
      id: 'spatial',
      label: 'Spatial',
      detail: spatialLabel,
      status: isBypassed ? 'bypassed' : 'active',
      tab: 'spatial',
    },
    {
      id: 'room',
      label: 'Salle',
      detail: dsp.room_enabled ? `${Math.round(dsp.room_mix * 100)}%` : 'Off',
      status: isBypassed ? 'bypassed' : dsp.room_enabled ? 'active' : 'off',
      tab: 'spatial',
    },
    {
      id: 'eq',
      label: 'EQ 64-bit',
      detail: `${eqActiveCount}b${dsp.loudness_enabled ? '+ISO' : ''}`,
      status: isBypassed ? 'bypassed' : eqHasEffect ? 'active' : 'off',
      tab: 'eq',
    },
    {
      id: 'preamp',
      label: 'Préamp',
      detail: `${dsp.applied_preamp_db > 0 ? '+' : ''}${dsp.applied_preamp_db.toFixed(1)} dB`,
      status: isBypassed ? 'bypassed' : 'active',
    },
    {
      id: 'limiter',
      label: 'Limiteur TP',
      detail: dsp.limiter_enabled ? `${dsp.limiter_ceiling_db.toFixed(1)} dBTP` : 'Off',
      status: dsp.limiter_enabled ? 'active' : 'off',
    },
    {
      id: 'out',
      label: 'Sortie L/R',
      detail: isBypassed
        ? dsp.bypass_mode === 'loudness_match'
          ? 'A/B'
          : 'Brut'
        : 'DSP',
      status: 'active',
    },
  ];

  return (
    <div
      aria-label="Chaîne de traitement DSP C11 en lecture seule"
      className="px-4 py-2.5 bg-[var(--bg-surface)] flex flex-col gap-1.5"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
          Chaîne du signal
        </span>
        <span className="font-technical text-[10.5px] text-[var(--text-muted)]">
          {isBypassed
            ? 'Étages spatiaux et EQ contournés (A/B) · Limiteur post-crossfade'
            : 'Ordre fixe moteur C11 64-bit'}
        </span>
      </div>

      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
        {stages.map((st, idx) => {
          const isInteractive = Boolean(st.tab && onNavigateTab);
          const styleClass =
            st.status === 'active'
              ? 'bg-[var(--bg-elevated)] border-solid border-[var(--border-strong)] text-[var(--text-primary)]'
              : st.status === 'bypassed'
              ? 'bg-[var(--bg-well)] border-dashed border-[var(--accent-copper-border)] text-[var(--text-muted)] line-through'
              : 'bg-transparent border-dashed border-[var(--border-subtle)] text-[var(--text-muted)]';

          return (
            <React.Fragment key={st.id}>
              {isInteractive ? (
                <button
                  type="button"
                  onClick={() => onNavigateTab?.(st.tab!)}
                  title={`Ouvrir l’atelier pour ${st.label}`}
                  className={`btn-tactile shrink-0 rounded-md border px-2 py-1 text-left cursor-pointer hover:border-[var(--accent-copper)] ${styleClass}`}
                >
                  <div className="text-[10.5px] font-semibold leading-tight">{st.label}</div>
                  <div className="font-technical text-[10px] opacity-80 leading-tight">
                    {st.detail}
                  </div>
                </button>
              ) : (
                <div className={`shrink-0 rounded-md border px-2 py-1 text-left ${styleClass}`}>
                  <div className="text-[10.5px] font-semibold leading-tight">{st.label}</div>
                  <div className="font-technical text-[10px] opacity-80 leading-tight">
                    {st.detail}
                  </div>
                </div>
              )}

              {idx < stages.length - 1 && (
                <ArrowRight
                  aria-hidden="true"
                  className="h-3 w-3 shrink-0 text-[var(--text-muted)]"
                />
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};
