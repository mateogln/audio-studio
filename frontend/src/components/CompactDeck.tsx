import React from 'react';
import {
  BluetoothConnected,
  Cable,
  ChevronDown,
  Leaf,
  Maximize2,
  Speaker,
  Volume2,
} from 'lucide-react';
import type { AutoEqProfile, DspState, HardwareSnapshot, PresetItem } from '../types';
import { isPresetModified } from '../utils/presetDiff';
import { SegmentedControl, SoftSlider, ToggleSwitch } from './ui/Controls';

interface Props {
  dsp: DspState;
  hardware: HardwareSnapshot;
  presets: PresetItem[];
  autoeqProfiles: AutoEqProfile[];
  connected: boolean;
  onPatchDsp: (patch: Partial<DspState>, immediate?: boolean) => void;
  onPostAction: (url: string, body?: unknown) => Promise<unknown>;
  onExitCompact: () => void;
}

export const CompactDeck: React.FC<Props> = ({
  dsp,
  hardware,
  presets,
  autoeqProfiles,
  connected,
  onPatchDsp,
  onPostAction,
  onExitCompact,
}) => {
  const activeSink = hardware.active_sink;
  const currentPreset = presets.find((p) => p.id === dsp.preset_id) || presets[0];
  const presetModified = isPresetModified(dsp, currentPreset);
  const activeAutoEq = autoeqProfiles.find((p) => p.id === dsp.autoeq_profile_id);

  const isWiredHeadphones =
    activeSink?.kind === 'wired_analog' &&
    activeSink.active_port.toLowerCase().includes('headphones');

  const statusBadge = !connected
    ? { dot: 'bg-[var(--accent-crimson)]', label: 'Interface hors ligne' }
    : !hardware.engine_running
    ? { dot: 'bg-[var(--accent-amber)]', label: 'Moteur DSP arrêté' }
    : dsp.bypass_mode === 'off'
    ? { dot: 'bg-[var(--accent-sage)]', label: 'Traitement DSP actif' }
    : dsp.bypass_mode === 'loudness_match'
    ? {
        dot: 'bg-[var(--accent-copper)]',
        label: `Comparaison A/B (${dsp.ab_match_offset_db > 0 ? '+' : ''}${dsp.ab_match_offset_db.toFixed(1)} dB)`,
      }
    : { dot: 'bg-[var(--accent-crimson)]', label: 'Bypass brut (sans égalisation)' };

  return (
    <div className="flex-1 min-h-0 flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <section
        aria-label="Console compacte d’écoute quotidienne"
        className="studio-card w-full max-w-2xl rounded-xl divide-y divide-[var(--border-subtle)] overflow-hidden"
      >
        {/* Status & Switch to Full Studio */}
        <div className="px-4 py-3 flex items-center justify-between gap-3 bg-[var(--bg-surface)]">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`h-2 w-2 rounded-full shrink-0 ${statusBadge.dot}`} />
            <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
              {statusBadge.label}
            </span>
          </div>

          <button
            type="button"
            onClick={onExitCompact}
            className="btn-tactile inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] cursor-pointer shrink-0"
          >
            <Maximize2 className="h-3.5 w-3.5 text-[var(--accent-copper)]" />
            <span>Studio complet</span>
          </button>
        </div>

        {/* Volume & Output Device */}
        <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <Volume2 className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
              <span>Volume matériel</span>
            </div>
            {activeSink ? (
              <SoftSlider
                ariaLabel="Volume matériel"
                valueText={`${activeSink.volume_pct ?? 100}%`}
                min={0}
                max={100}
                step={2}
                value={activeSink.volume_pct ?? 100}
                onChange={(v) =>
                  void onPostAction('/api/device/volume', {
                    sink_name: activeSink.node_name,
                    volume_pct: v,
                  })
                }
              />
            ) : (
              <div className="text-xs text-[var(--text-muted)]">Aucune sortie active</div>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="compact-output-select"
              className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]"
            >
              {activeSink?.kind === 'bluetooth' ? (
                <BluetoothConnected className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
              ) : activeSink?.kind === 'wired_analog' && !isWiredHeadphones ? (
                <Speaker className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
              ) : (
                <Cable className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
              )}
              <span>Périphérique de sortie</span>
            </label>
            <div className="relative flex items-center">
              <select
                id="compact-output-select"
                value={hardware.target_hw_sink ?? ''}
                onChange={(e) =>
                  void onPostAction('/api/device/select', { sink_name: e.target.value })
                }
                className="w-full appearance-none rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-3 pr-8 py-1.5 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)] cursor-pointer"
              >
                {hardware.physical_sinks.map((s) => (
                  <option key={s.node_name} value={s.node_name}>
                    {s.description}
                    {s.kind === 'bluetooth' && s.bt_codec ? ` (${s.bt_codec.toUpperCase()})` : ''}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
            </div>
          </div>
        </div>

        {/* Profile + A/B Comparison */}
        <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="compact-preset-select"
                className="text-xs font-semibold text-[var(--text-primary)]"
              >
                Profil d’écoute
              </label>
              {presetModified && (
                <span className="rounded bg-[var(--accent-copper-soft)] px-1.5 py-[1px] text-[10px] font-semibold text-[var(--accent-copper-text)]">
                  Modifié
                </span>
              )}
            </div>
            <div className="relative flex items-center">
              <select
                id="compact-preset-select"
                value={dsp.preset_id}
                onChange={(e) =>
                  void onPostAction('/api/preset/apply', { preset_id: e.target.value })
                }
                className="w-full appearance-none rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-3 pr-8 py-1.5 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)] cursor-pointer"
              >
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              Comparaison A/B
            </span>
            <SegmentedControl<DspState['bypass_mode']>
              ariaLabel="Comparaison signal Actif A/B Brut"
              fullWidth
              size="sm"
              value={dsp.bypass_mode}
              onChange={(mode) => onPatchDsp({ bypass_mode: mode }, true)}
              options={[
                { value: 'off', label: 'Actif', activeTone: 'sage' },
                { value: 'loudness_match', label: 'A/B Match', activeTone: 'copper' },
                { value: 'unity', label: 'Brut', activeTone: 'crimson' },
              ]}
            />
          </div>
        </div>

        {/* AutoEq + Eco Summary */}
        <div className="px-4 py-3 bg-[var(--bg-surface)] flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="min-w-0">
            <span className="text-[var(--text-muted)]">AutoEq : </span>
            <span className="font-medium text-[var(--text-primary)]">
              {activeAutoEq?.name || dsp.autoeq_profile_id}
            </span>
            <span className="font-technical text-[11px] text-[var(--text-secondary)] ml-1.5">
              ({Math.round(dsp.autoeq_intensity_pct)}%)
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
              <Leaf className="h-3.5 w-3.5 text-[var(--accent-sage)]" />
              Mode Éco
            </span>
            <ToggleSwitch
              size="sm"
              tone="sage"
              label="Activer le mode Éco (couper les analyseurs)"
              checked={!dsp.telemetry_enabled}
              onChange={(eco) => {
                const nextTel = !eco;
                onPatchDsp({ telemetry_enabled: nextTel }, true);
                void onPostAction('/api/telemetry', { enabled: nextTel });
              }}
            />
          </div>
        </div>
      </section>
    </div>
  );
};
