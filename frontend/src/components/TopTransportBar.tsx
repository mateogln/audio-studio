import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  AudioLines,
  BatteryMedium,
  Bluetooth,
  BluetoothConnected,
  Cable,
  Check,
  ChevronDown,
  Command,
  Download,
  HelpCircle,
  Lock,
  Maximize2,
  Minimize2,
  Monitor,
  Moon,
  Power,
  RefreshCw,
  Save,
  Search,
  SlidersHorizontal,
  Speaker,
  Star,
  Sun,
  Trash2,
  Upload,
  Volume2,
  WifiOff,
  X,
} from 'lucide-react';
import type { ConnectionStatus } from '../hooks/useStudioSocket';
import type { DspState, HardwareSnapshot, PresetItem } from '../types';
import { isPresetModified } from '../utils/presetDiff';
import type { ThemePreference } from '../utils/theme';
import { SegmentedControl, SoftSlider, ToggleSwitch, useAnimatedPresence } from './ui/Controls';

export type StudioTab = 'eq' | 'spatial' | 'studio';

const FAVORITES_KEY = 'xm2-favorite-presets';

function readFavoritePresets(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(FAVORITES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

interface Props {
  activeTab: StudioTab;
  onChangeTab: (tab: StudioTab) => void;
  dsp: DspState;
  hardware: HardwareSnapshot;
  presets: PresetItem[];
  connected: boolean;
  connectionStatus: ConnectionStatus;
  errorMsg: string | null;
  onDismissError: () => void;
  onRetryConnection: () => void;
  onPatchDsp: (patch: Partial<DspState>, immediate?: boolean) => void;
  onPostAction: (url: string, body?: unknown, method?: 'POST' | 'DELETE') => Promise<unknown>;
  onOpenSavePreset: () => void;
  onOpenImportPreset: () => void;
  themePreference: ThemePreference;
  onChangeTheme: (pref: ThemePreference) => void;
  focusMode: boolean;
  onToggleFocusMode: () => void;
  compactMode: boolean;
  onToggleCompactMode: () => void;
  onOpenGuide: () => void;
  onOpenCommandPalette?: () => void;
  showGuideBanner: boolean;
  onDismissGuideBanner: () => void;
}

export const TopTransportBar: React.FC<Props> = ({
  activeTab,
  onChangeTab,
  dsp,
  hardware,
  presets,
  connected,
  connectionStatus,
  errorMsg,
  onDismissError,
  onRetryConnection,
  onPatchDsp,
  onPostAction,
  onOpenSavePreset,
  onOpenImportPreset,
  themePreference,
  onChangeTheme,
  focusMode,
  onToggleFocusMode,
  compactMode,
  onToggleCompactMode,
  onOpenGuide,
  onOpenCommandPalette,
  showGuideBanner,
  onDismissGuideBanner,
}) => {
  const [openMenu, setOpenMenu] = useState<'presets' | 'hardware' | 'display' | null>(null);
  const [presetQuery, setPresetQuery] = useState('');
  const [presetCategory, setPresetCategory] = useState<string>('Tous');
  const [favorites, setFavorites] = useState<string[]>(readFavoritePresets);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const headerRef = useRef<HTMLElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const presetsPopover = useAnimatedPresence(openMenu === 'presets', 140);
  const hardwarePopover = useAnimatedPresence(openMenu === 'hardware', 140);
  const displayPopover = useAnimatedPresence(openMenu === 'display', 140);

  useEffect(() => {
    if (!openMenu) {
      setConfirmDeleteId(null);
      return;
    }
    if (openMenu === 'presets') {
      window.setTimeout(() => searchInputRef.current?.focus(), 20);
    }
    const onPointerDown = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

  const toggleFavorite = (id: string) => {
    setFavorites((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const activeSink = hardware.active_sink;
  const btCards = hardware.bluetooth.connected_cards;
  const activeBtCard =
    btCards.find((c) => activeSink && c.card_name === activeSink.device_name) || btCards[0] || null;
  const xm2Paired = hardware.bluetooth.paired_devices.find(
    (d) => d.name.toUpperCase().includes('XM2') || d.mac === '70:26:05:9C:EA:51'
  );
  const xm2Connected = btCards.some((c) => c.is_xm2);
  const hfpCard = btCards.find((c) => c.is_hfp_warning);

  const isWiredHeadphones =
    activeSink?.kind === 'wired_analog' &&
    activeSink.active_port.toLowerCase().includes('headphones');

  const currentPreset = presets.find((p) => p.id === dsp.preset_id) || presets[0];
  const presetModified = useMemo(
    () => isPresetModified(dsp, currentPreset),
    [dsp, currentPreset]
  );
  const playingCount = hardware.active_streams.filter((s) => !s.corked).length;

  const categories = useMemo(() => {
    const cats = new Set<string>();
    for (const p of presets) {
      if (p.category) cats.add(p.category);
    }
    return ['Tous', 'Favoris', ...Array.from(cats)];
  }, [presets]);

  const filteredPresets = useMemo(() => {
    const q = presetQuery.trim().toLowerCase();
    return presets.filter((p) => {
      if (presetCategory === 'Favoris' && !favorites.includes(p.id)) return false;
      if (
        presetCategory !== 'Tous' &&
        presetCategory !== 'Favoris' &&
        p.category !== presetCategory
      ) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q)
      );
    });
  }, [presets, presetQuery, presetCategory, favorites]);

  const shortSinkLabel = activeSink
    ? activeSink.is_xm2
      ? 'WH-1000XM2'
      : activeSink.nick || activeSink.description
    : 'Sortie audio';

  const quantumOptions = useMemo(() => {
    const base = [128, 256, 512, 1024, 2048];
    if (hardware.quantum && !base.includes(hardware.quantum)) {
      return [...base, hardware.quantum].sort((a, b) => a - b);
    }
    return base;
  }, [hardware.quantum]);

  const systemHealth = !connected
    ? {
        dot: 'bg-[var(--accent-crimson)]',
        label: connectionStatus === 'reconnecting' ? 'Reconnexion interface…' : 'Interface hors ligne',
      }
    : !hardware.engine_running
    ? {
        dot: 'bg-[var(--accent-amber)]',
        label: 'Moteur DSP arrêté',
      }
    : dsp.bypass_mode === 'unity'
    ? {
        dot: 'bg-[var(--accent-crimson)]',
        label: 'Bypass brut actif (DSP contourné)',
      }
    : dsp.bypass_mode === 'loudness_match'
    ? {
        dot: 'bg-[var(--accent-copper)]',
        label: 'Comparaison A/B Match active',
      }
    : {
        dot: 'bg-[var(--accent-sage)]',
        label: 'Interface connectée · Moteur DSP PipeWire actif',
      };

  const handleExportPreset = () => {
    window.open(`/api/preset/${encodeURIComponent(dsp.preset_id)}/export`, '_blank');
  };

  return (
    <header
      ref={headerRef}
      className="relative z-30 shrink-0 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)]"
    >
      {/* Contextual Bluetooth HFP/mSBC Warning Strip */}
      {hfpCard && (
        <div
          role="status"
          className="animate-view-in flex items-center justify-between gap-3 bg-[var(--accent-copper-soft)] border-b border-[var(--accent-copper-border)] px-4 lg:px-5 py-2 text-xs text-[var(--accent-copper-text)]"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="h-3.5 w-3.5 text-[var(--accent-copper)] shrink-0" />
            <span className="truncate">
              <strong className="font-semibold">Mode Mains-Libres détecté ({hfpCard.alias})</strong> —
              profil HFP/mSBC 16 kHz actif.
            </span>
          </div>
          <button
            type="button"
            onClick={() => void onPostAction('/api/bluetooth/restore-a2dp', { card_name: hfpCard.card_name })}
            className="btn-primary-motion rounded-md bg-[var(--accent-copper)] px-3 py-1 text-[11px] font-semibold text-[var(--text-on-copper)] hover:bg-[var(--accent-copper-hover)] cursor-pointer shrink-0"
          >
            Passer en A2DP Hi-Res
          </button>
        </div>
      )}

      {/* Persistent Connection / Engine / Error Banner */}
      {(!connected || !hardware.engine_running || errorMsg) && (
        <div
          role="alert"
          className={`animate-view-in flex items-center justify-between gap-3 border-b px-4 lg:px-5 py-1.5 text-xs ${
            !connected || errorMsg
              ? 'bg-[var(--accent-crimson-soft)] border-[var(--accent-crimson-border)] text-[var(--accent-crimson)]'
              : 'bg-[var(--accent-amber-soft)] border-[var(--accent-amber-border)] text-[var(--accent-amber)]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              {!connected
                ? connectionStatus === 'reconnecting'
                  ? 'Connexion WebSocket interrompue — reconnexion automatique en cours…'
                  : 'Interface déconnectée du serveur local XM2.'
                : !hardware.engine_running
                ? 'Le moteur audio DSP PipeWire (xm2_spatial_sink) est actuellement arrêté.'
                : errorMsg}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onRetryConnection}
              className="btn-tactile inline-flex items-center gap-1 rounded-md border border-current/25 px-2 py-0.5 text-[11px] font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Actualiser</span>
            </button>
            {errorMsg && (
              <button
                type="button"
                aria-label="Fermer l’erreur"
                onClick={onDismissError}
                className="btn-tactile inline-flex h-5 w-5 items-center justify-center rounded hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Optional Non-Intrusive First-Use Banner */}
      {showGuideBanner && !compactMode && (
        <div className="animate-view-in flex items-center justify-between gap-3 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] px-4 lg:px-5 py-1.5 text-xs text-[var(--text-secondary)]">
          <div className="flex items-center gap-2 min-w-0">
            <HelpCircle className="h-3.5 w-3.5 text-[var(--accent-copper)] shrink-0" />
            <span className="truncate">
              Découvrir l’essentiel en 1 minute : sortie audio, AutoEq, profils d’écoute et comparaison A/B.
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenGuide}
              className="btn-tactile rounded-md bg-[var(--accent-copper-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-copper-text)] hover:opacity-90 cursor-pointer"
            >
              Guide rapide
            </button>
            <button
              type="button"
              onClick={onDismissGuideBanner}
              className="btn-tactile rounded-md px-2 py-0.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              Ignorer
            </button>
          </div>
        </div>
      )}

      {/* Main Flush Architectural Top Transport Bar */}
      <div className="h-[54px] px-3 lg:px-5 flex items-center justify-between gap-1.5 lg:gap-4">
        {/* Left: Brand Mark + System Status + Profile Library Trigger */}
        <div className="flex items-center gap-1.5 lg:gap-3 min-w-0">
          <div
            className="flex items-center gap-2 shrink-0"
            title={systemHealth.label}
          >
            <img
              src="/favicon.svg"
              alt=""
              className="h-6 w-6 rounded-[6px] shrink-0"
            />
            <span className="font-display text-[13.5px] font-semibold tracking-tight text-[var(--text-primary)] hidden sm:inline">
              XM2 <span className="font-normal text-[var(--text-muted)]">Studio</span>
            </span>
            <span
              aria-label={systemHealth.label}
              className={`h-[7px] w-[7px] rounded-full transition-colors duration-200 ${systemHealth.dot}`}
            />
          </div>

          <div className="h-4 w-px bg-[var(--border-subtle)] hidden sm:block shrink-0" />

          {/* Profile Library Popover Trigger */}
          <div className="relative min-w-0">
            <button
              type="button"
              aria-expanded={openMenu === 'presets'}
              aria-haspopup="dialog"
              onClick={() => setOpenMenu(openMenu === 'presets' ? null : 'presets')}
              className={`btn-tactile flex items-center gap-1.5 rounded-lg px-2 lg:px-2.5 py-1.5 text-xs font-medium cursor-pointer border max-w-[180px] lg:max-w-[230px] ${
                openMenu === 'presets'
                  ? 'bg-[var(--bg-elevated)] border-[var(--border-strong)] text-[var(--text-primary)]'
                  : 'bg-transparent border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
              title={
                currentPreset
                  ? `Profil actif : ${currentPreset.name}${presetModified ? ' (modifié)' : ''}`
                  : 'Bibliothèque des profils d’écoute'
              }
            >
              <span className="truncate text-[var(--text-primary)]">
                {currentPreset ? currentPreset.name : 'Profil'}
              </span>
              {presetModified && (
                <span
                  className="shrink-0 rounded bg-[var(--accent-copper-soft)] px-1.5 py-[1px] text-[10px] font-semibold text-[var(--accent-copper-text)]"
                  title="Paramètres modifiés depuis le profil enregistré"
                >
                  Modifié
                </span>
              )}
              <ChevronDown
                className={`h-3.5 w-3.5 text-[var(--text-muted)] shrink-0 transition-transform duration-150 ${
                  openMenu === 'presets' ? 'rotate-180' : ''
                }`}
              />
            </button>

            {presetsPopover.rendered && (
              <div
                role="dialog"
                aria-label="Bibliothèque des profils d’écoute"
                className={`studio-popover origin-top-left absolute left-0 top-[calc(100%+8px)] w-[360px] max-w-[calc(100vw-24px)] rounded-xl p-2 z-50 ${
                  presetsPopover.closing ? 'animate-popover-out' : 'animate-popover-in'
                }`}
              >
                <div className="flex items-center justify-between px-2 pt-1 pb-2 border-b border-[var(--border-subtle)]">
                  <span className="text-[11.5px] font-semibold text-[var(--text-primary)]">
                    Bibliothèque de profils
                  </span>
                  <span className="font-technical text-[11px] text-[var(--text-muted)]">
                    {filteredPresets.length} / {presets.length}
                  </span>
                </div>

                {/* Search + Category Filters */}
                <div className="pt-2 pb-1.5 flex flex-col gap-1.5 px-1">
                  <div className="relative flex items-center">
                    <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
                    <input
                      ref={searchInputRef}
                      type="search"
                      value={presetQuery}
                      onChange={(e) => setPresetQuery(e.target.value)}
                      placeholder="Rechercher un profil…"
                      aria-label="Rechercher un profil"
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-8 pr-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--border-strong)]"
                    />
                  </div>

                  <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
                    {categories.map((cat) => {
                      const active = presetCategory === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setPresetCategory(cat)}
                          className={`btn-tactile rounded-md px-2 py-0.5 text-[11px] font-medium whitespace-nowrap cursor-pointer border ${
                            active
                              ? 'bg-[var(--bg-ink)] border-[var(--bg-ink)] text-[var(--text-on-ink)]'
                              : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {cat}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Preset Rows */}
                <div className="max-h-[290px] overflow-y-auto flex flex-col gap-0.5 py-1">
                  {filteredPresets.length === 0 ? (
                    <div className="px-3 py-6 text-center text-xs text-[var(--text-muted)]">
                      Aucun profil ne correspond à ce filtre.
                    </div>
                  ) : (
                    filteredPresets.map((p) => {
                      const isSelected = p.id === dsp.preset_id;
                      const isFav = favorites.includes(p.id);
                      const isDeleting = confirmDeleteId === p.id;
                      return (
                        <div
                          key={p.id}
                          className={`rounded-lg px-2 py-1.5 flex items-start gap-1.5 transition-colors ${
                            isSelected
                              ? 'bg-[var(--bg-well)] text-[var(--text-primary)]'
                              : 'hover:bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                          }`}
                        >
                          <button
                            type="button"
                            aria-label={isFav ? `Retirer ${p.name} des favoris` : `Ajouter ${p.name} aux favoris`}
                            aria-pressed={isFav}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleFavorite(p.id);
                            }}
                            className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded hover:bg-[var(--bg-hover)] cursor-pointer ${
                              isFav ? 'text-[var(--accent-copper)]' : 'text-[var(--text-muted)]'
                            }`}
                          >
                            <Star className={`h-3.5 w-3.5 ${isFav ? 'fill-current' : ''}`} />
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              void onPostAction('/api/preset/apply', { preset_id: p.id });
                              setOpenMenu(null);
                            }}
                            className="min-w-0 flex-1 text-left cursor-pointer py-0.5"
                          >
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-semibold text-[var(--text-primary)]">
                                {p.name}
                              </span>
                              {!p.builtin && (
                                <span className="rounded bg-[var(--accent-copper-soft)] px-1.5 py-[1px] text-[10px] font-medium text-[var(--accent-copper-text)]">
                                  Perso
                                </span>
                              )}
                              {p.category && (
                                <span className="text-[10.5px] text-[var(--text-muted)]">
                                  {p.category}
                                </span>
                              )}
                              {isSelected && presetModified && (
                                <span className="rounded bg-[var(--accent-amber-soft)] px-1.5 py-[1px] text-[10px] font-medium text-[var(--accent-amber)]">
                                  Modifié
                                </span>
                              )}
                            </div>
                            {p.description && (
                              <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                                {p.description}
                              </p>
                            )}
                          </button>

                          <div className="flex items-center gap-1 shrink-0 mt-0.5">
                            {!p.builtin &&
                              (isDeleting ? (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void onPostAction(`/api/preset/${encodeURIComponent(p.id)}`, undefined, 'DELETE');
                                      setConfirmDeleteId(null);
                                    }}
                                    className="rounded bg-[var(--accent-crimson)] px-1.5 py-0.5 text-[10.5px] font-semibold text-white cursor-pointer"
                                  >
                                    Suppr.
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="rounded px-1.5 py-0.5 text-[10.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                                  >
                                    Non
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  aria-label={`Supprimer le profil ${p.name}`}
                                  onClick={() => setConfirmDeleteId(p.id)}
                                  className="flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--accent-crimson-soft)] hover:text-[var(--accent-crimson)] cursor-pointer"
                                  title="Supprimer ce profil personnalisé"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              ))}
                            {isSelected && (
                              <Check className="animate-check-pop h-3.5 w-3.5 text-[var(--accent-copper)] shrink-0" />
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Preset Actions */}
                <div className="pt-1.5 border-t border-[var(--border-subtle)] grid grid-cols-3 gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      onOpenSavePreset();
                    }}
                    className="btn-tactile flex items-center justify-center gap-1.5 rounded-lg hover:bg-[var(--bg-surface)] px-2 py-1.5 text-[11.5px] font-medium text-[var(--text-primary)] cursor-pointer"
                  >
                    <Save className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                    <span>Sauver</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      onOpenImportPreset();
                    }}
                    className="btn-tactile btn-icon-up flex items-center justify-center gap-1.5 rounded-lg hover:bg-[var(--bg-surface)] px-2 py-1.5 text-[11.5px] font-medium text-[var(--text-primary)] cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                    <span>Importer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      handleExportPreset();
                    }}
                    className="btn-tactile btn-icon-down flex items-center justify-center gap-1.5 rounded-lg hover:bg-[var(--bg-surface)] px-2 py-1.5 text-[11.5px] font-medium text-[var(--text-primary)] cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                    <span>Exporter</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Center: 3-Atelier Navigation (hidden in Compact Mode) */}
        {!compactMode ? (
          <nav aria-label="Ateliers du studio" className="shrink-0">
            <SegmentedControl<StudioTab>
              role="tablist"
              ariaLabel="Ateliers du studio"
              size="md"
              value={activeTab}
              onChange={onChangeTab}
              options={[
                { value: 'eq', label: 'Égaliseur' },
                { value: 'spatial', label: 'Scène 3D' },
                {
                  value: 'studio',
                  label: 'Studio & Flux',
                  badge: playingCount > 0 ? playingCount : undefined,
                },
              ]}
            />
          </nav>
        ) : (
          <div className="font-technical text-[11px] font-medium text-[var(--accent-copper-text)] bg-[var(--accent-copper-soft)] px-2.5 py-1 rounded-md">
            Mode Compact (M)
          </div>
        )}

        {/* Right: Signal Mode (A/B) + Hardware Output + Preferences & Window */}
        <div className="flex items-center gap-1.5 lg:gap-2 shrink-0">
          <SegmentedControl<DspState['bypass_mode']>
            ariaLabel="État du traitement audio"
            size="xs"
            value={dsp.bypass_mode}
            onChange={(mode) => onPatchDsp({ bypass_mode: mode }, true)}
            options={[
              {
                value: 'off',
                label: 'Actif',
                activeTone: 'sage',
                title: 'Traitement XM2 Spatial Studio actif',
              },
              {
                value: 'loudness_match',
                label:
                  dsp.bypass_mode === 'loudness_match'
                    ? `A/B ${dsp.ab_match_offset_db > 0 ? '+' : ''}${dsp.ab_match_offset_db.toFixed(1)}`
                    : 'A/B',
                activeTone: 'copper',
                title: `Comparaison A/B Match à volume perçu identique (${dsp.ab_match_offset_db > 0 ? '+' : ''}${dsp.ab_match_offset_db.toFixed(1)} dB)`,
              },
              {
                value: 'unity',
                label: 'Brut',
                activeTone: 'crimson',
                title: 'Bypass pur sans égalisation de volume',
              },
            ]}
          />

          {/* Hardware Output Selector */}
          <div className="relative">
            <button
              type="button"
              aria-expanded={openMenu === 'hardware'}
              aria-haspopup="dialog"
              onClick={() => setOpenMenu(openMenu === 'hardware' ? null : 'hardware')}
              className={`btn-tactile flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium cursor-pointer border ${
                openMenu === 'hardware'
                  ? 'bg-[var(--bg-elevated)] border-[var(--border-strong)] text-[var(--text-primary)]'
                  : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
              }`}
              title="Sortie audio, volume matériel, Bluetooth & fréquence d’échantillonnage"
            >
              <span className="text-[var(--text-secondary)] shrink-0">
                {activeSink?.kind === 'bluetooth' ? (
                  <BluetoothConnected className="h-3.5 w-3.5" />
                ) : activeSink?.kind === 'wired_analog' && !isWiredHeadphones ? (
                  <Speaker className="h-3.5 w-3.5" />
                ) : (
                  <Cable className="h-3.5 w-3.5" />
                )}
              </span>
              <span className="max-w-[100px] lg:max-w-[128px] truncate hidden md:inline">
                {shortSinkLabel}
              </span>
              {activeSink?.kind === 'bluetooth' && activeSink.bt_codec && (
                <span className="font-technical hidden xl:inline rounded bg-[var(--bg-well)] px-1 py-[1px] text-[10px] text-[var(--text-secondary)] uppercase">
                  {activeSink.bt_codec}
                </span>
              )}
              {activeSink && (
                <span className="font-technical text-[11px] text-[var(--text-secondary)]">
                  {activeSink.volume_pct ?? 100}%
                </span>
              )}
              <ChevronDown
                className={`h-3.5 w-3.5 text-[var(--text-muted)] transition-transform duration-150 ${
                  openMenu === 'hardware' ? 'rotate-180' : ''
                }`}
              />
            </button>

            {hardwarePopover.rendered && (
              <div
                role="dialog"
                aria-label="Périphérique de sortie et matériel"
                className={`studio-popover origin-top-right absolute right-0 top-[calc(100%+8px)] w-[356px] max-w-[calc(100vw-24px)] rounded-xl z-50 divide-y divide-[var(--border-subtle)] ${
                  hardwarePopover.closing ? 'animate-popover-out' : 'animate-popover-in'
                }`}
              >
                {/* Volume Section */}
                {activeSink && (
                  <div className="p-3.5">
                    <div className="flex items-center gap-1.5 mb-1">
                      <Volume2 className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                      <span className="text-xs font-semibold text-[var(--text-primary)]">
                        Volume matériel
                      </span>
                    </div>
                    <SoftSlider
                      ariaLabel="Volume matériel en pourcentage"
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
                  </div>
                )}

                {/* Physical Output Selector */}
                <div className="p-3.5 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11.5px] font-semibold text-[var(--text-secondary)]">
                      Sortie audio
                    </span>
                    {xm2Paired && !xm2Connected && (
                      <button
                        type="button"
                        onClick={() => void onPostAction('/api/bluetooth/connect', { mac: xm2Paired.mac })}
                        className="btn-tactile inline-flex items-center gap-1 rounded-md bg-[var(--accent-copper-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent-copper-text)] hover:opacity-90 cursor-pointer"
                      >
                        <Bluetooth className="h-3 w-3" />
                        <span>Connecter XM2</span>
                      </button>
                    )}
                  </div>

                  <div className="flex flex-col gap-0.5 max-h-[150px] overflow-y-auto">
                    {hardware.physical_sinks.length === 0 ? (
                      <div className="rounded-lg bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-muted)]">
                        Aucune sortie audio détectée.
                      </div>
                    ) : (
                      hardware.physical_sinks.map((s) => {
                        const isCur = s.node_name === hardware.target_hw_sink;
                        return (
                          <button
                            key={s.node_name}
                            type="button"
                            onClick={() =>
                              void onPostAction('/api/device/select', { sink_name: s.node_name })
                            }
                            className={`btn-tactile w-full text-left rounded-lg px-2.5 py-2 flex items-center gap-2.5 cursor-pointer ${
                              isCur
                                ? 'bg-[var(--bg-well)] text-[var(--text-primary)]'
                                : 'hover:bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                            }`}
                          >
                            <span className={isCur ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}>
                              {s.kind === 'bluetooth' ? (
                                <BluetoothConnected className="h-3.5 w-3.5" />
                              ) : s.kind === 'usb_dac' ? (
                                <AudioLines className="h-3.5 w-3.5" />
                              ) : (
                                <Cable className="h-3.5 w-3.5" />
                              )}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                                {s.description}
                              </div>
                              <div className="text-[11px] text-[var(--text-muted)] truncate">
                                {s.kind === 'bluetooth'
                                  ? `Bluetooth${s.bt_codec ? ` · ${s.bt_codec.toUpperCase()}` : ''}`
                                  : s.active_port_desc || (s.kind === 'usb_dac' ? 'USB DAC' : 'Sortie filaire')}
                              </div>
                            </div>
                            {isCur && (
                              <Check className="animate-check-pop h-3.5 w-3.5 text-[var(--accent-copper)] shrink-0" />
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Contextual Bluetooth or Wired Settings */}
                <div className="p-3.5 flex flex-col gap-3">
                  {activeSink?.kind === 'bluetooth' && activeBtCard ? (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-[11.5px] font-semibold text-[var(--text-secondary)]">
                          Bluetooth
                        </span>
                        {activeBtCard.battery_pct !== null && (
                          <span className="font-technical inline-flex items-center gap-1 text-[11px] text-[var(--accent-sage)]">
                            <BatteryMedium className="h-3.5 w-3.5" />
                            {activeBtCard.battery_pct}%
                          </span>
                        )}
                      </div>

                      <label className="flex items-center justify-between gap-2">
                        <span className="text-xs text-[var(--text-secondary)]">Codec</span>
                        <select
                          value={activeBtCard.active_profile}
                          onChange={(e) =>
                            void onPostAction('/api/bluetooth/profile', {
                              card_name: activeBtCard.card_name,
                              profile_name: e.target.value,
                            })
                          }
                          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)] cursor-pointer max-w-[210px]"
                        >
                          {activeBtCard.profiles
                            .filter((p) => p.available)
                            .map((p) => (
                              <option key={p.name} value={p.name}>
                                {p.description}
                              </option>
                            ))}
                        </select>
                      </label>

                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                          <Lock className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                          Verrouiller A2DP
                        </span>
                        <ToggleSwitch
                          size="sm"
                          label="Verrouiller le profil Bluetooth A2DP"
                          checked={hardware.auto_lock_a2dp}
                          onChange={(enabled) => void onPostAction('/api/bluetooth/auto-lock', { enabled })}
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      {isWiredHeadphones && (
                        <div className="flex flex-col gap-1.5">
                          <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                            Mode WH-1000XM2 filaire
                          </span>
                          <SegmentedControl<'anc_on' | 'passive'>
                            ariaLabel="Mode WH-1000XM2 filaire"
                            fullWidth
                            size="xs"
                            value={hardware.wired_anc_mode}
                            onChange={(mode) => void onPostAction('/api/device/wired-mode', { mode })}
                            options={[
                              {
                                value: 'anc_on',
                                label: 'ANC activé',
                                title: 'XM2 allumé avec réduction de bruit active (46 Ω)',
                              },
                              {
                                value: 'passive',
                                label: 'Passif (éteint)',
                                activeTone: 'copper',
                                title: 'XM2 éteint en filaire passif (correction 16 Ω)',
                              },
                            ]}
                          />
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2.5">
                        <label className="flex flex-col gap-1">
                          <span className="text-[11px] text-[var(--text-secondary)]">Échantillonnage</span>
                          <select
                            value={hardware.sample_rate_mode}
                            onChange={(e) =>
                              void onPostAction('/api/device/sample-rate', { mode: e.target.value })
                            }
                            className="font-technical rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11.5px] font-medium text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)] cursor-pointer"
                          >
                            <option value="48000">48.0 kHz</option>
                            <option value="44100">44.1 kHz</option>
                            <option value="96000">96.0 kHz</option>
                            <option value="auto_native">Auto Native</option>
                          </select>
                        </label>

                        <label className="flex flex-col gap-1">
                          <span className="text-[11px] text-[var(--text-secondary)]">Quantum PipeWire</span>
                          <select
                            value={hardware.quantum}
                            onChange={(e) =>
                              void onPostAction('/api/device/quantum', {
                                quantum: Number(e.target.value),
                              })
                            }
                            className="font-technical rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11.5px] font-medium text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)] cursor-pointer"
                          >
                            {quantumOptions.map((q) => (
                              <option key={q} value={q}>
                                {q} éch.
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    </>
                  )}
                </div>

                {/* Eco Mode & Technical Footer */}
                <div className="px-3.5 py-2.5 flex items-center justify-between bg-[var(--bg-surface)] rounded-b-xl">
                  <div className="flex items-center gap-2">
                    <Activity className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                    <div>
                      <div className="text-xs font-medium text-[var(--text-primary)]">
                        Analyseurs temps réel
                      </div>
                      <div className="font-technical text-[10.5px] text-[var(--text-muted)]">
                        {(dsp.sample_rate / 1000).toFixed(1)} kHz · f64 · Q:{hardware.quantum}
                      </div>
                    </div>
                  </div>
                  <ToggleSwitch
                    size="sm"
                    label="Activer ou couper les analyseurs temps réel"
                    checked={dsp.telemetry_enabled}
                    onChange={(next) => {
                      onPatchDsp({ telemetry_enabled: next }, true);
                      void onPostAction('/api/telemetry', { enabled: next });
                    }}
                    title="Couper FFT & VU-mètres pour ~0 % CPU"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Command Palette, Focus & Display Preferences */}
          <div className="flex items-center gap-0.5 pl-1 border-l border-[var(--border-subtle)]">
            {onOpenCommandPalette && (
              <button
                type="button"
                onClick={onOpenCommandPalette}
                aria-label="Ouvrir la palette de commandes (Ctrl+K)"
                title="Palette de commandes (Ctrl+K)"
                className="btn-tactile hidden sm:flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <Command className="h-3.5 w-3.5" />
                <span className="font-technical hidden xl:inline">Ctrl+K</span>
              </button>
            )}

            {!compactMode && (
              <button
                type="button"
                onClick={onToggleFocusMode}
                aria-pressed={focusMode}
                aria-label={focusMode ? 'Quitter le mode Focus (F)' : 'Activer le mode Focus (F)'}
                title={focusMode ? 'Quitter le mode Focus (F)' : 'Mode Focus — maximiser l’instrument (F)'}
                className={`btn-tactile flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer ${
                  focusMode
                    ? 'bg-[var(--accent-copper-soft)] text-[var(--accent-copper-text)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            )}

            {/* Display & Theme Preferences Popover */}
            <div className="relative">
              <button
                type="button"
                aria-expanded={openMenu === 'display'}
                aria-haspopup="dialog"
                aria-label="Préférences d’affichage et thème"
                title="Thème, vue compacte et guide rapide"
                onClick={() => setOpenMenu(openMenu === 'display' ? null : 'display')}
                className={`btn-tactile flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer ${
                  openMenu === 'display'
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </button>

              {displayPopover.rendered && (
                <div
                  role="dialog"
                  aria-label="Préférences d’affichage"
                  className={`studio-popover origin-top-right absolute right-0 top-[calc(100%+8px)] w-[272px] rounded-xl p-3.5 z-50 flex flex-col gap-3 ${
                    displayPopover.closing ? 'animate-popover-out' : 'animate-popover-in'
                  }`}
                >
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[11.5px] font-semibold text-[var(--text-secondary)]">
                      Apparence
                    </span>
                    <SegmentedControl<ThemePreference>
                      ariaLabel="Choix du thème"
                      fullWidth
                      size="xs"
                      value={themePreference}
                      onChange={onChangeTheme}
                      options={[
                        {
                          value: 'light',
                          label: 'Clair',
                          icon: <Sun className="h-3 w-3" />,
                        },
                        {
                          value: 'dark',
                          label: 'Sombre',
                          icon: <Moon className="h-3 w-3" />,
                        },
                        {
                          value: 'system',
                          label: 'Système',
                          icon: <Monitor className="h-3 w-3" />,
                        },
                      ]}
                    />
                  </div>

                  <div className="border-t border-[var(--border-subtle)] pt-2.5 flex flex-col gap-2.5">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-xs font-medium text-[var(--text-primary)]">
                          Mode Focus
                        </div>
                        <div className="text-[10.5px] text-[var(--text-muted)]">
                          Maximiser l’instrument (touche F)
                        </div>
                      </div>
                      <ToggleSwitch
                        size="sm"
                        tone="copper"
                        label="Mode Focus"
                        checked={focusMode}
                        onChange={onToggleFocusMode}
                        disabled={compactMode}
                      />
                    </div>

                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-xs font-medium text-[var(--text-primary)]">
                          Vue Compacte
                        </div>
                        <div className="text-[10.5px] text-[var(--text-muted)]">
                          Écoute quotidienne (touche M)
                        </div>
                      </div>
                      <ToggleSwitch
                        size="sm"
                        tone="copper"
                        label="Vue Compacte"
                        checked={compactMode}
                        onChange={onToggleCompactMode}
                      />
                    </div>
                  </div>

                  <div className="border-t border-[var(--border-subtle)] pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenu(null);
                        onOpenGuide();
                      }}
                      className="btn-tactile w-full flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface)] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2">
                        <HelpCircle className="h-3.5 w-3.5 text-[var(--accent-copper)]" />
                        <span>Prise en main rapide</span>
                      </span>
                      <span className="font-technical text-[10.5px] text-[var(--text-muted)]">?</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Discreet Window Controls */}
          <div className="flex items-center gap-0.5 pl-1 border-l border-[var(--border-subtle)]">
            <button
              type="button"
              aria-label="Réduire dans le System Tray"
              onClick={() => void onPostAction('/api/window/minimize')}
              className="btn-tactile btn-icon-minimize flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              title="Réduire dans le System Tray (le DSP continue en arrière-plan)"
            >
              <Minimize2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label="Quitter l’application et restaurer l’audio d’origine"
              onClick={() => void onPostAction('/api/app/quit')}
              className="btn-icon-destructive flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--accent-crimson-soft)] hover:text-[var(--accent-crimson)] cursor-pointer"
              title="Quitter et restaurer immédiatement l’audio d’origine"
            >
              <Power className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};
