import React, { useEffect, useRef, useState } from 'react';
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
  Download,
  Lock,
  Minimize2,
  Power,
  Save,
  Speaker,
  Upload,
  Volume2,
} from 'lucide-react';
import type { DspState, HardwareSnapshot, PresetItem } from '../types';
import { SegmentedControl, SoftSlider, ToggleSwitch, useAnimatedPresence } from './ui/Controls';

export type StudioTab = 'eq' | 'spatial' | 'studio';

interface Props {
  activeTab: StudioTab;
  onChangeTab: (tab: StudioTab) => void;
  dsp: DspState;
  hardware: HardwareSnapshot;
  presets: PresetItem[];
  connected: boolean;
  onPatchDsp: (patch: Partial<DspState>, immediate?: boolean) => void;
  onPostAction: (url: string, body?: unknown) => Promise<unknown>;
  onOpenSavePreset: () => void;
  onOpenImportPreset: () => void;
}

export const TopTransportBar: React.FC<Props> = ({
  activeTab,
  onChangeTab,
  dsp,
  hardware,
  presets,
  connected,
  onPatchDsp,
  onPostAction,
  onOpenSavePreset,
  onOpenImportPreset,
}) => {
  const [openMenu, setOpenMenu] = useState<'presets' | 'hardware' | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);

  const presetsPopover = useAnimatedPresence(openMenu === 'presets', 140);
  const hardwarePopover = useAnimatedPresence(openMenu === 'hardware', 140);

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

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
  const playingCount = hardware.active_streams.filter((s) => !s.corked).length;

  const shortSinkLabel = activeSink
    ? activeSink.is_xm2
      ? 'WH-1000XM2'
      : activeSink.nick || activeSink.description
    : 'Sortie audio';

  const handleExportPreset = () => {
    window.open(`/api/preset/${encodeURIComponent(dsp.preset_id)}/export`, '_blank');
  };

  return (
    <header ref={headerRef} className="relative z-30 shrink-0 bg-[#FAF9F6] border-b border-black/8">
      {/* Contextual Bluetooth HFP/mSBC Warning Strip */}
      {hfpCard && (
        <div className="animate-view-in flex items-center justify-between gap-3 bg-[#FBF2EC] border-b border-[#C2591A]/20 px-5 py-2 text-xs text-[#7A320A]">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 text-[#C2591A] shrink-0" />
            <span>
              <strong className="font-semibold">Mode Mains-Libres détecté ({hfpCard.alias})</strong> —
              profil HFP/mSBC 16 kHz actif.
            </span>
          </div>
          <button
            type="button"
            onClick={() => void onPostAction('/api/bluetooth/restore-a2dp', { card_name: hfpCard.card_name })}
            className="btn-primary-motion rounded-md bg-[#C2591A] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#A84A12] cursor-pointer shrink-0"
          >
            Passer en A2DP Hi-Res
          </button>
        </div>
      )}

      {/* Main Flush Architectural Top Bar */}
      <div className="h-[54px] px-5 flex items-center justify-between gap-4">
        {/* Left: Quiet Brand Mark & Preset Trigger */}
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="flex items-center gap-2 shrink-0"
            title={
              hardware.engine_running && connected
                ? 'Moteur DSP PipeWire connecté'
                : 'Moteur déconnecté'
            }
          >
            <img
              src="/favicon.svg"
              alt=""
              className="h-6 w-6 rounded-[6px] shrink-0"
            />
            <span className="font-display text-[13.5px] font-semibold tracking-tight text-[#15171A]">
              XM2 <span className="font-normal text-[#7B7F88]">Studio</span>
            </span>
            <span
              className={`h-[6px] w-[6px] rounded-full transition-colors duration-300 ${
                hardware.engine_running && connected ? 'bg-[#2B7A52]' : 'bg-[#B83232]'
              }`}
            />
          </div>

          <div className="h-4 w-px bg-black/10 hidden sm:block" />

          {/* Preset Popover Trigger */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === 'presets' ? null : 'presets')}
              className={`btn-tactile flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium cursor-pointer border ${
                openMenu === 'presets'
                  ? 'bg-white border-black/18 text-[#15171A]'
                  : 'bg-transparent border-transparent text-[#3D4047] hover:bg-black/4 hover:text-[#15171A]'
              }`}
              title="Changer ou gérer les profils d'écoute"
            >
              <span className="max-w-[150px] truncate">
                {currentPreset ? currentPreset.name : 'Profil'}
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-[#8E929B] transition-transform duration-200 ease-[var(--ease-out-expo)] ${
                  openMenu === 'presets' ? 'rotate-180' : ''
                }`}
              />
            </button>

            {presetsPopover.rendered && (
              <div
                className={`studio-popover origin-top-left absolute left-0 top-[calc(100%+8px)] w-[330px] rounded-xl p-1.5 z-50 ${
                  presetsPopover.closing ? 'animate-popover-out' : 'animate-popover-in'
                }`}
              >
                <div className="flex items-center justify-between px-2.5 pt-1.5 pb-2 border-b border-black/6">
                  <span className="text-[11px] font-semibold text-[#5C6069]">
                    Profils d&apos;écoute
                  </span>
                  <span className="font-technical text-[10.5px] text-[#8E929B]">
                    {presets.length}
                  </span>
                </div>

                <div className="max-h-[300px] overflow-y-auto flex flex-col py-1">
                  {presets.map((p) => {
                    const isSelected = p.id === dsp.preset_id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          void onPostAction('/api/preset/apply', { preset_id: p.id });
                          setOpenMenu(null);
                        }}
                        className={`btn-tactile w-full text-left rounded-lg px-2.5 py-2 cursor-pointer flex items-start justify-between gap-2 ${
                          isSelected
                            ? 'bg-[#F5F4F0] text-[#15171A]'
                            : 'hover:bg-[#FAF9F6] text-[#3D4047]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold truncate">
                              {p.builtin ? p.name : `★ ${p.name}`}
                            </span>
                            {p.category && (
                              <span className="text-[10px] text-[#8E929B]">{p.category}</span>
                            )}
                          </div>
                          {p.description && (
                            <p className="text-[11px] text-[#7B7F88] line-clamp-2 mt-0.5 leading-snug">
                              {p.description}
                            </p>
                          )}
                        </div>
                        {isSelected && (
                          <Check className="animate-check-pop h-3.5 w-3.5 text-[#C2591A] shrink-0 mt-0.5" />
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="pt-1.5 border-t border-black/6 grid grid-cols-3 gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      onOpenSavePreset();
                    }}
                    className="btn-tactile flex items-center justify-center gap-1.5 rounded-lg hover:bg-[#F5F4F0] px-2 py-1.5 text-[11px] font-medium text-[#15171A] cursor-pointer"
                  >
                    <Save className="h-3.5 w-3.5 text-[#5C6069]" />
                    <span>Sauver</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      onOpenImportPreset();
                    }}
                    className="btn-tactile btn-icon-up flex items-center justify-center gap-1.5 rounded-lg hover:bg-[#F5F4F0] px-2 py-1.5 text-[11px] font-medium text-[#15171A] cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5 text-[#5C6069]" />
                    <span>Importer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      handleExportPreset();
                    }}
                    className="btn-tactile btn-icon-down flex items-center justify-center gap-1.5 rounded-lg hover:bg-[#F5F4F0] px-2 py-1.5 text-[11px] font-medium text-[#15171A] cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5 text-[#5C6069]" />
                    <span>Exporter</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Center: Clean Typographic 3-Atelier Navigation */}
        <nav aria-label="Ateliers du studio" className="shrink-0">
          <SegmentedControl<StudioTab>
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

        {/* Right: A/B Switch + Hardware Output + Window Controls */}
        <div className="flex items-center gap-2 shrink-0">
          <SegmentedControl<DspState['bypass_mode']>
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
                title: `Comparaison A/B à volume perçu identique (${dsp.ab_match_offset_db > 0 ? '+' : ''}${dsp.ab_match_offset_db.toFixed(1)} dB)`,
              },
              {
                value: 'unity',
                label: 'Brut',
                activeTone: 'crimson',
                title: 'Bypass pur sans égalisation de volume',
              },
            ]}
          />

          {/* Audio Output Trigger */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === 'hardware' ? null : 'hardware')}
              className={`btn-tactile flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium cursor-pointer border ${
                openMenu === 'hardware'
                  ? 'bg-white border-black/18 text-[#15171A]'
                  : 'bg-white border-black/8 text-[#15171A] hover:border-black/15'
              }`}
              title="Sortie audio, volume matériel, Bluetooth & fréquence d'échantillonnage"
            >
              <span className="text-[#5C6069] shrink-0">
                {activeSink?.kind === 'bluetooth' ? (
                  <BluetoothConnected className="h-3.5 w-3.5" />
                ) : activeSink?.kind === 'wired_analog' && !isWiredHeadphones ? (
                  <Speaker className="h-3.5 w-3.5" />
                ) : (
                  <Cable className="h-3.5 w-3.5" />
                )}
              </span>
              <span className="max-w-[110px] truncate hidden md:inline">{shortSinkLabel}</span>
              {activeSink && (
                <span className="font-technical text-[11px] text-[#7B7F88]">
                  {activeSink.volume_pct ?? 100}%
                </span>
              )}
              <ChevronDown
                className={`h-3.5 w-3.5 text-[#8E929B] transition-transform duration-200 ease-[var(--ease-out-expo)] ${
                  openMenu === 'hardware' ? 'rotate-180' : ''
                }`}
              />
            </button>

            {hardwarePopover.rendered && (
              <div
                className={`studio-popover origin-top-right absolute right-0 top-[calc(100%+8px)] w-[348px] rounded-xl z-50 divide-y divide-black/7 ${
                  hardwarePopover.closing ? 'animate-popover-out' : 'animate-popover-in'
                }`}
              >
                {/* Volume Section */}
                {activeSink && (
                  <div className="p-3.5">
                    <div className="flex items-center justify-between mb-1">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#15171A]">
                        <Volume2 className="h-3.5 w-3.5 text-[#5C6069]" />
                        Volume matériel
                      </span>
                      <span className="font-technical text-[11px] font-medium text-[#15171A]">
                        {activeSink.volume_pct ?? 100}%
                      </span>
                    </div>
                    <SoftSlider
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
                    <span className="text-[11px] font-semibold text-[#5C6069]">Sortie audio</span>
                    {xm2Paired && !xm2Connected && (
                      <button
                        type="button"
                        onClick={() => void onPostAction('/api/bluetooth/connect', { mac: xm2Paired.mac })}
                        className="btn-tactile inline-flex items-center gap-1 rounded-md bg-[#FBF2EC] px-2 py-0.5 text-[11px] font-semibold text-[#A84A12] hover:bg-[#F6E4D8] cursor-pointer"
                      >
                        <Bluetooth className="h-3 w-3" />
                        <span>Connecter XM2</span>
                      </button>
                    )}
                  </div>

                  <div className="flex flex-col gap-0.5 max-h-[140px] overflow-y-auto">
                    {hardware.physical_sinks.map((s) => {
                      const isCur = s.node_name === hardware.target_hw_sink;
                      return (
                        <button
                          key={s.node_name}
                          type="button"
                          onClick={() => void onPostAction('/api/device/select', { sink_name: s.node_name })}
                          className={`btn-tactile w-full text-left rounded-lg px-2.5 py-2 flex items-center gap-2.5 cursor-pointer ${
                            isCur
                              ? 'bg-[#F5F4F0] text-[#15171A]'
                              : 'hover:bg-[#FAF9F6] text-[#3D4047]'
                          }`}
                        >
                          <span className={isCur ? 'text-[#15171A]' : 'text-[#8E929B]'}>
                            {s.kind === 'bluetooth' ? (
                              <BluetoothConnected className="h-3.5 w-3.5" />
                            ) : s.kind === 'usb_dac' ? (
                              <AudioLines className="h-3.5 w-3.5" />
                            ) : (
                              <Cable className="h-3.5 w-3.5" />
                            )}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-medium truncate">{s.description}</div>
                            <div className="text-[10.5px] text-[#8E929B] truncate">
                              {s.kind === 'bluetooth'
                                ? `Bluetooth${s.bt_codec ? ` • ${s.bt_codec.toUpperCase()}` : ''}`
                                : s.active_port_desc || (s.kind === 'usb_dac' ? 'USB DAC' : 'Sortie filaire')}
                            </div>
                          </div>
                          {isCur && (
                            <Check className="animate-check-pop h-3.5 w-3.5 text-[#C2591A] shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Contextual Bluetooth or Wired Settings */}
                <div className="p-3.5 flex flex-col gap-3">
                  {activeSink?.kind === 'bluetooth' && activeBtCard ? (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-[#5C6069]">Bluetooth</span>
                        {activeBtCard.battery_pct !== null && (
                          <span className="font-technical inline-flex items-center gap-1 text-[11px] text-[#2B7A52]">
                            <BatteryMedium className="h-3.5 w-3.5" />
                            {activeBtCard.battery_pct}%
                          </span>
                        )}
                      </div>

                      <label className="flex items-center justify-between gap-2">
                        <span className="text-xs text-[#5C6069]">Codec</span>
                        <select
                          value={activeBtCard.active_profile}
                          onChange={(e) =>
                            void onPostAction('/api/bluetooth/profile', {
                              card_name: activeBtCard.card_name,
                              profile_name: e.target.value,
                            })
                          }
                          className="rounded-lg border border-black/10 bg-[#FAF9F6] px-2.5 py-1 text-xs font-medium text-[#15171A] outline-none focus:border-black/25 cursor-pointer max-w-[210px]"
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
                        <span className="inline-flex items-center gap-1.5 text-xs text-[#3D4047]">
                          <Lock className="h-3.5 w-3.5 text-[#8E929B]" />
                          Verrouiller A2DP
                        </span>
                        <ToggleSwitch
                          size="sm"
                          checked={hardware.auto_lock_a2dp}
                          onChange={(enabled) => void onPostAction('/api/bluetooth/auto-lock', { enabled })}
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      {isWiredHeadphones && (
                        <div className="flex flex-col gap-1.5">
                          <span className="text-[11px] font-medium text-[#5C6069]">
                            Mode WH-1000XM2 filaire
                          </span>
                          <SegmentedControl<'anc_on' | 'passive'>
                            fullWidth
                            size="xs"
                            value={hardware.wired_anc_mode}
                            onChange={(mode) => void onPostAction('/api/device/wired-mode', { mode })}
                            options={[
                              {
                                value: 'anc_on',
                                label: 'ANC activé',
                                title: 'XM2 allumé avec réduction de bruit active',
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

                      <label className="flex items-center justify-between gap-2">
                        <span className="text-xs text-[#5C6069]">Échantillonnage</span>
                        <select
                          value={hardware.sample_rate_mode}
                          onChange={(e) =>
                            void onPostAction('/api/device/sample-rate', { mode: e.target.value })
                          }
                          className="font-technical rounded-lg border border-black/10 bg-[#FAF9F6] px-2.5 py-1 text-[11px] font-medium text-[#15171A] outline-none focus:border-black/25 cursor-pointer"
                        >
                          <option value="48000">48.0 kHz</option>
                          <option value="44100">44.1 kHz</option>
                          <option value="96000">96.0 kHz</option>
                          <option value="auto_native">Auto Native</option>
                        </select>
                      </label>
                    </>
                  )}
                </div>

                {/* Eco Mode & Quiet Technical Footer */}
                <div className="px-3.5 py-2.5 flex items-center justify-between bg-[#FAF9F6] rounded-b-xl">
                  <div className="flex items-center gap-2">
                    <Activity className="h-3.5 w-3.5 text-[#8E929B]" />
                    <div>
                      <div className="text-xs font-medium text-[#15171A]">Analyseurs temps réel</div>
                      <div className="font-technical text-[10px] text-[#8E929B]">
                        {(dsp.sample_rate / 1000).toFixed(1)} kHz · f64 · Q:{hardware.quantum}
                      </div>
                    </div>
                  </div>
                  <ToggleSwitch
                    size="sm"
                    checked={dsp.telemetry_enabled}
                    onChange={(next) => {
                      onPatchDsp({ telemetry_enabled: next }, true);
                      void onPostAction('/api/telemetry', { enabled: next });
                    }}
                    title="Désactiver FFT & VU-mètres pour ~0 % CPU"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Discreet Window Controls */}
          <div className="flex items-center gap-0.5 pl-1.5 border-l border-black/8">
            <button
              type="button"
              onClick={() => void onPostAction('/api/window/minimize')}
              className="btn-tactile btn-icon-minimize flex h-7 w-7 items-center justify-center rounded-lg text-[#7B7F88] hover:bg-black/5 hover:text-[#15171A] cursor-pointer"
              title="Réduire dans le System Tray (le DSP continue en arrière-plan)"
            >
              <Minimize2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void onPostAction('/api/app/quit')}
              className="btn-icon-destructive flex h-7 w-7 items-center justify-center rounded-lg text-[#7B7F88] hover:bg-[#FDF2F2] hover:text-[#B83232] cursor-pointer"
              title="Quitter et restaurer immédiatement l'audio d'origine"
            >
              <Power className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};
