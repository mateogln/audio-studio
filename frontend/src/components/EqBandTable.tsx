import React from 'react';
import { Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { FilterBand, FilterType } from '../types';
import { ToggleSwitch } from './ui/Controls';

export const FILTER_TYPE_OPTIONS: { value: FilterType; label: string }[] = [
  { value: 'PK', label: 'Cloche (Bell)' },
  { value: 'LSC', label: 'Low-Shelf' },
  { value: 'HSC', label: 'High-Shelf' },
  { value: 'HP', label: 'Passe-Haut' },
  { value: 'LP', label: 'Passe-Bas' },
  { value: 'NO', label: 'Notch' },
  { value: 'BP', label: 'Passe-Bande' },
];

export function filterSupportsGain(ftype: FilterType): boolean {
  return ftype === 'PK' || ftype === 'LSC' || ftype === 'HSC';
}

interface Props {
  bands: FilterBand[];
  selectedBandId: string | null;
  onSelectBand: (id: string) => void;
  onUpdateBand: (id: string, patch: Partial<FilterBand>, immediate?: boolean, recordHistory?: boolean) => void;
  onAddBand: () => void;
  onRemoveBand: (id: string) => void;
}

export const EqBandTable: React.FC<Props> = ({
  bands,
  selectedBandId,
  onSelectBand,
  onUpdateBand,
  onAddBand,
  onRemoveBand,
}) => {
  return (
    <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] max-h-[210px] overflow-auto">
      <table className="w-full border-collapse text-left text-xs">
        <thead className="sticky top-0 z-10 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-secondary)]">
          <tr>
            <th className="py-1.5 pl-4 pr-2 w-10">#</th>
            <th className="py-1.5 px-2 w-16">État</th>
            <th className="py-1.5 px-2 w-36">Filtre</th>
            <th className="py-1.5 px-2 w-28">Fréquence</th>
            <th className="py-1.5 px-2 w-24">Gain</th>
            <th className="py-1.5 px-2 w-24">Facteur Q</th>
            <th className="py-1.5 pl-2 pr-4 text-right">
              {bands.length < 12 && (
                <button
                  type="button"
                  onClick={onAddBand}
                  className="btn-tactile inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  <span>Ajouter</span>
                </button>
              )}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border-subtle)]">
          {bands.map((b, idx) => {
            const isSel = b.id === selectedBandId;
            const hasGain = filterSupportsGain(b.ftype);
            return (
              <tr
                key={b.id}
                onClick={() => onSelectBand(b.id)}
                className={`transition-colors ${
                  isSel ? 'bg-[var(--accent-copper-soft)]/55' : 'hover:bg-[var(--bg-surface)]'
                }`}
              >
                <td className="py-1.5 pl-4 pr-2 font-technical text-[11.5px] font-semibold text-[var(--text-primary)]">
                  <span
                    className={`inline-flex h-5 w-5 items-center justify-center rounded ${
                      isSel
                        ? 'bg-[var(--accent-copper)] text-[var(--text-on-copper)]'
                        : 'bg-[var(--bg-well)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {idx + 1}
                  </span>
                </td>

                <td className="py-1.5 px-2" onClick={(e) => e.stopPropagation()}>
                  <ToggleSwitch
                    size="sm"
                    tone="copper"
                    label={`Activer la bande ${idx + 1}`}
                    checked={b.enabled}
                    onChange={(enabled) => onUpdateBand(b.id, { enabled }, true, true)}
                  />
                </td>

                <td className="py-1.5 px-2" onClick={(e) => e.stopPropagation()}>
                  <select
                    aria-label={`Type de filtre bande ${idx + 1}`}
                    value={b.ftype}
                    onChange={(e) =>
                      onUpdateBand(b.id, { ftype: e.target.value as FilterType }, true, true)
                    }
                    className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11.5px] font-medium text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)] cursor-pointer"
                  >
                    {FILTER_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </td>

                <td className="py-1.5 px-2" onClick={(e) => e.stopPropagation()}>
                  <label className="flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 focus-within:border-[var(--border-strong)]">
                    <input
                      type="number"
                      aria-label={`Fréquence bande ${idx + 1} en Hz`}
                      min={20}
                      max={20000}
                      step={5}
                      value={Math.round(b.freq_hz)}
                      onChange={(e) => {
                        const v = Math.min(20000, Math.max(20, Number(e.target.value) || 20));
                        onUpdateBand(b.id, { freq_hz: v }, false, true);
                      }}
                      className="font-technical w-14 bg-transparent text-[11.5px] text-right text-[var(--text-primary)] outline-none"
                    />
                    <span className="text-[10.5px] text-[var(--text-muted)]">Hz</span>
                  </label>
                </td>

                <td className="py-1.5 px-2" onClick={(e) => e.stopPropagation()}>
                  {hasGain ? (
                    <label className="flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 focus-within:border-[var(--border-strong)]">
                      <input
                        type="number"
                        aria-label={`Gain bande ${idx + 1} en dB`}
                        min={-18}
                        max={18}
                        step={0.1}
                        value={b.gain_db}
                        onChange={(e) => {
                          const parsed = Number(e.target.value);
                          if (!Number.isFinite(parsed)) return;
                          const v = Math.min(18, Math.max(-18, parsed));
                          onUpdateBand(b.id, { gain_db: Number(v.toFixed(1)) }, false, true);
                        }}
                        className="font-technical w-12 bg-transparent text-[11.5px] text-right font-medium text-[var(--accent-copper-text)] outline-none"
                      />
                      <span className="text-[10.5px] text-[var(--text-muted)]">dB</span>
                    </label>
                  ) : (
                    <span className="font-technical text-[11px] text-[var(--text-muted)] px-2">
                      —
                    </span>
                  )}
                </td>

                <td className="py-1.5 px-2" onClick={(e) => e.stopPropagation()}>
                  <label className="flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 focus-within:border-[var(--border-strong)]">
                    <span className="text-[10.5px] text-[var(--text-muted)]">Q</span>
                    <input
                      type="number"
                      aria-label={`Facteur Q bande ${idx + 1}`}
                      min={0.2}
                      max={15}
                      step={0.05}
                      value={b.q}
                      onChange={(e) => {
                        const parsed = Number(e.target.value);
                        if (!Number.isFinite(parsed)) return;
                        const v = Math.min(15, Math.max(0.2, parsed));
                        onUpdateBand(b.id, { q: Number(v.toFixed(2)) }, false, true);
                      }}
                      className="font-technical w-12 bg-transparent text-[11.5px] text-right text-[var(--text-primary)] outline-none"
                    />
                  </label>
                </td>

                <td className="py-1.5 pl-2 pr-4 text-right" onClick={(e) => e.stopPropagation()}>
                  <div className="inline-flex items-center gap-1">
                    {hasGain && Math.abs(b.gain_db) >= 0.05 && (
                      <button
                        type="button"
                        aria-label={`Remettre la bande ${idx + 1} à 0 dB`}
                        onClick={() => onUpdateBand(b.id, { gain_db: 0 }, true, true)}
                        className="btn-tactile inline-flex h-6 items-center gap-1 rounded px-1.5 text-[10.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                        title="Remettre à 0.0 dB"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>0 dB</span>
                      </button>
                    )}
                    {bands.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Supprimer la bande ${idx + 1}`}
                        onClick={() => onRemoveBand(b.id)}
                        className="btn-icon-destructive inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--accent-crimson-soft)] hover:text-[var(--accent-crimson)] cursor-pointer"
                        title="Supprimer cette bande"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
