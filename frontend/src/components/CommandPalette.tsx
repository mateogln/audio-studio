import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AudioLines,
  Compass,
  FileUp,
  HelpCircle,
  Layers,
  Maximize2,
  Minimize2,
  Monitor,
  Moon,
  Save,
  Search,
  ShieldCheck,
  Sliders,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import type { DspState, PresetItem } from '../types';
import type { ThemePreference } from '../utils/theme';
import type { StudioTab } from './TopTransportBar';

interface CommandItem {
  id: string;
  group: string;
  label: string;
  detail?: string;
  shortcut?: string;
  icon: React.ReactNode;
  run: () => void;
}

interface Props {
  closing?: boolean;
  onClose: () => void;
  activeTab: StudioTab;
  dsp: DspState;
  presets: PresetItem[];
  themePreference: ThemePreference;
  focusMode: boolean;
  compactMode: boolean;
  onChangeTab: (tab: StudioTab) => void;
  onChangeTheme: (pref: ThemePreference) => void;
  onToggleFocus: () => void;
  onToggleCompact: () => void;
  onPatchDsp: (patch: Partial<DspState>, immediate?: boolean) => void;
  onPostAction: (url: string, body?: unknown) => Promise<unknown>;
  onOpenModal: (kind: 'autoeq' | 'save_preset' | 'import_preset' | 'guide') => void;
}

export const CommandPalette: React.FC<Props> = ({
  closing = false,
  onClose,
  activeTab,
  dsp,
  presets,
  themePreference,
  focusMode,
  compactMode,
  onChangeTab,
  onChangeTheme,
  onToggleFocus,
  onToggleCompact,
  onPatchDsp,
  onPostAction,
  onOpenModal,
}) => {
  const titleId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    prevFocusRef.current = document.activeElement as HTMLElement | null;
    inputRef.current?.focus();

    return () => {
      if (prevFocusRef.current && typeof prevFocusRef.current.focus === 'function') {
        prevFocusRef.current.focus();
      }
    };
  }, []);

  const commands = useMemo<CommandItem[]>(() => {
    const items: CommandItem[] = [
      {
        id: 'tab-eq',
        group: 'Navigation',
        label: 'Ouvrir l’atelier Égaliseur',
        detail: activeTab === 'eq' ? 'Actif' : 'Courbe 64-bit, AutoEq & FFT',
        shortcut: '1',
        icon: <Sliders className="h-3.5 w-3.5" />,
        run: () => onChangeTab('eq'),
      },
      {
        id: 'tab-spatial',
        group: 'Navigation',
        label: 'Ouvrir l’atelier Scène 3D',
        detail: activeTab === 'spatial' ? 'Actif' : 'Spatial Field, moteurs binauraux & mixeur 8ch',
        shortcut: '2',
        icon: <Compass className="h-3.5 w-3.5" />,
        run: () => onChangeTab('spatial'),
      },
      {
        id: 'tab-studio',
        group: 'Navigation',
        label: 'Ouvrir l’atelier Studio & Flux',
        detail: activeTab === 'studio' ? 'Actif' : 'VU-mètres, protections & routage apps',
        shortcut: '3',
        icon: <Activity className="h-3.5 w-3.5" />,
        run: () => onChangeTab('studio'),
      },
      {
        id: 'mode-focus',
        group: 'Affichage',
        label: focusMode ? 'Quitter le Mode Focus' : 'Activer le Mode Focus',
        detail: 'Maximise l’instrument principal',
        shortcut: 'F',
        icon: focusMode ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />,
        run: onToggleFocus,
      },
      {
        id: 'mode-compact',
        group: 'Affichage',
        label: compactMode ? 'Quitter la Vue Compacte' : 'Passer en Vue Compacte',
        detail: 'Contrôles d’écoute quotidienne essentiels',
        shortcut: 'M',
        icon: <Layers className="h-3.5 w-3.5" />,
        run: onToggleCompact,
      },
      {
        id: 'theme-light',
        group: 'Affichage',
        label: 'Thème Studio Ivory (Clair)',
        detail: themePreference === 'light' ? 'Sélectionné' : undefined,
        icon: <Sun className="h-3.5 w-3.5" />,
        run: () => onChangeTheme('light'),
      },
      {
        id: 'theme-dark',
        group: 'Affichage',
        label: 'Thème Studio Graphite (Sombre)',
        detail: themePreference === 'dark' ? 'Sélectionné' : undefined,
        icon: <Moon className="h-3.5 w-3.5" />,
        run: () => onChangeTheme('dark'),
      },
      {
        id: 'theme-system',
        group: 'Affichage',
        label: 'Thème Système automatique',
        detail: themePreference === 'system' ? 'Sélectionné' : undefined,
        icon: <Monitor className="h-3.5 w-3.5" />,
        run: () => onChangeTheme('system'),
      },
      {
        id: 'sig-ab',
        group: 'Traitement',
        label:
          dsp.bypass_mode === 'loudness_match'
            ? 'Revenir au traitement DSP actif'
            : 'Activer la comparaison A/B Match',
        detail: 'Comparaison à volume perçu identique',
        shortcut: 'B',
        icon: <ShieldCheck className="h-3.5 w-3.5" />,
        run: () =>
          onPatchDsp(
            { bypass_mode: dsp.bypass_mode === 'loudness_match' ? 'off' : 'loudness_match' },
            true
          ),
      },
      {
        id: 'sig-unity',
        group: 'Traitement',
        label:
          dsp.bypass_mode === 'unity'
            ? 'Désactiver le Bypass brut'
            : 'Passer en Bypass brut (sans égalisation)',
        icon: <ShieldCheck className="h-3.5 w-3.5" />,
        run: () =>
          onPatchDsp({ bypass_mode: dsp.bypass_mode === 'unity' ? 'off' : 'unity' }, true),
      },
      {
        id: 'eco-toggle',
        group: 'Traitement',
        label: dsp.telemetry_enabled
          ? 'Activer le Mode Éco (couper FFT & VU-mètres)'
          : 'Réactiver les analyseurs temps réel',
        icon: <Activity className="h-3.5 w-3.5" />,
        run: () => {
          const next = !dsp.telemetry_enabled;
          onPatchDsp({ telemetry_enabled: next }, true);
          void onPostAction('/api/telemetry', { enabled: next });
        },
      },
      {
        id: 'eng-direct',
        group: 'Moteur binaural',
        label: 'Moteur Direct 2.0 (Stéréo pure)',
        detail: dsp.spatial_engine === 'direct' ? 'Actif' : undefined,
        icon: <AudioLines className="h-3.5 w-3.5" />,
        run: () => onPatchDsp({ spatial_engine: 'direct' }, true),
      },
      {
        id: 'eng-bs2b',
        group: 'Moteur binaural',
        label: 'Moteur BS2B (Crossfeed naturel)',
        detail: dsp.spatial_engine === 'bs2b' ? 'Actif' : undefined,
        icon: <AudioLines className="h-3.5 w-3.5" />,
        run: () => onPatchDsp({ spatial_engine: 'bs2b' }, true),
      },
      {
        id: 'eng-param',
        group: 'Moteur binaural',
        label: 'Moteur Param 3D (ITD / ILD)',
        detail: dsp.spatial_engine === 'parametric' ? 'Actif' : undefined,
        icon: <AudioLines className="h-3.5 w-3.5" />,
        run: () => onPatchDsp({ spatial_engine: 'parametric' }, true),
      },
      {
        id: 'eng-hrir',
        group: 'Moteur binaural',
        label: 'Moteur SOFA / HRIR (Binaural 7.1)',
        detail: dsp.spatial_engine === 'hrir' ? 'Actif' : undefined,
        icon: <AudioLines className="h-3.5 w-3.5" />,
        run: () => onPatchDsp({ spatial_engine: 'hrir' }, true),
      },
      ...presets.map((p) => ({
        id: `preset-${p.id}`,
        group: 'Profils d’écoute',
        label: `Profil : ${p.name}`,
        detail: p.id === dsp.preset_id ? 'Actif' : p.category,
        icon: <Layers className="h-3.5 w-3.5" />,
        run: () => void onPostAction('/api/preset/apply', { preset_id: p.id }),
      })),
      {
        id: 'modal-autoeq',
        group: 'Outils',
        label: 'Importer un profil AutoEq (.txt)',
        icon: <FileUp className="h-3.5 w-3.5" />,
        run: () => onOpenModal('autoeq'),
      },
      {
        id: 'modal-save-preset',
        group: 'Outils',
        label: 'Enregistrer la configuration comme profil',
        icon: <Save className="h-3.5 w-3.5" />,
        run: () => onOpenModal('save_preset'),
      },
      {
        id: 'modal-import-preset',
        group: 'Outils',
        label: 'Importer un profil JSON',
        icon: <Upload className="h-3.5 w-3.5" />,
        run: () => onOpenModal('import_preset'),
      },
      {
        id: 'modal-guide',
        group: 'Outils',
        label: 'Ouvrir le guide de prise en main rapide',
        shortcut: '?',
        icon: <HelpCircle className="h-3.5 w-3.5" />,
        run: () => onOpenModal('guide'),
      },
    ];
    return items;
  }, [
    activeTab,
    dsp.bypass_mode,
    dsp.telemetry_enabled,
    dsp.spatial_engine,
    dsp.preset_id,
    presets,
    themePreference,
    focusMode,
    compactMode,
    onChangeTab,
    onChangeTheme,
    onToggleFocus,
    onToggleCompact,
    onPatchDsp,
    onPostAction,
    onOpenModal,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        c.group.toLowerCase().includes(q) ||
        (c.detail || '').toLowerCase().includes(q)
    );
  }, [commands, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const executeItem = (item: CommandItem | undefined) => {
    if (!item) return;
    onClose();
    item.run();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onCloseRef.current();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) =>
        filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      executeItem(filtered[activeIndex]);
    } else if (e.key === 'Tab') {
      // Keep focus confined inside palette
      e.preventDefault();
      inputRef.current?.focus();
    }
  };

  return (
    <div
      style={{ backgroundColor: 'var(--overlay-backdrop)' }}
      className={`fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 backdrop-blur-[3px] ${
        closing ? 'animate-backdrop-out pointer-events-none' : 'animate-backdrop-in'
      }`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={handleKeyDown}
        className={`studio-popover w-full max-w-xl rounded-xl overflow-hidden divide-y divide-[var(--border-subtle)] ${
          closing ? 'animate-modal-out' : 'animate-modal-in'
        }`}
      >
        <h2 id={titleId} className="sr-only">
          Palette de commandes rapides
        </h2>

        <div className="px-3.5 py-2.5 flex items-center gap-2.5 bg-[var(--bg-elevated)]">
          <Search className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tapez une commande, un atelier, un profil ou un thème…"
            aria-label="Rechercher une commande"
            className="flex-1 bg-transparent text-xs font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
          />
          <button
            type="button"
            aria-label="Fermer la palette de commandes"
            onClick={onClose}
            className="btn-tactile flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div
          role="listbox"
          aria-label="Résultats de commandes"
          className="max-h-[340px] overflow-y-auto p-1.5 bg-[var(--bg-elevated)]"
        >
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
              Aucune commande trouvée.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const isActive = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={isActive}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => executeItem(item)}
                  className={`w-full rounded-lg px-2.5 py-2 flex items-center justify-between gap-3 text-left cursor-pointer transition-colors ${
                    isActive
                      ? 'bg-[var(--bg-well)] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`shrink-0 ${
                        isActive ? 'text-[var(--accent-copper)]' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {item.icon}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                        {item.label}
                      </div>
                      <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                        {item.group}
                        {item.detail ? ` · ${item.detail}` : ''}
                      </div>
                    </div>
                  </div>

                  {item.shortcut && (
                    <kbd className="font-technical shrink-0 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
                      {item.shortcut}
                    </kbd>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
