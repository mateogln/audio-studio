import React from 'react';
import {
  Activity,
  AudioLines,
  BluetoothConnected,
  Cable,
  Film,
  Gamepad2,
  Globe,
  Music,
  Pause,
  Play,
  Speaker,
  Volume2,
} from 'lucide-react';
import type { ActiveStream, DspState, HardwareSnapshot } from '../types';
import { SegmentedControl, SoftSlider, ToggleSwitch } from './ui/Controls';

interface Props {
  streams: ActiveStream[];
  dsp: DspState;
  hardware: HardwareSnapshot;
  onPatchDsp: (patch: Partial<DspState>, immediate?: boolean) => void;
  onPostAction: (url: string, body?: unknown) => Promise<unknown>;
}

function StreamIcon({ appName, mediaName }: { appName: string; mediaName: string }) {
  const hay = `${appName} ${mediaName}`.toLowerCase();
  if (hay.includes('chrome') || hay.includes('firefox') || hay.includes('brave') || hay.includes('edge')) {
    return <Globe className="h-3.5 w-3.5" />;
  }
  if (hay.includes('mpv') || hay.includes('vlc') || hay.includes('kodi') || hay.includes('celluloid')) {
    return <Film className="h-3.5 w-3.5" />;
  }
  if (hay.includes('spotify') || hay.includes('tidal') || hay.includes('strawberry') || hay.includes('rhythmbox')) {
    return <Music className="h-3.5 w-3.5" />;
  }
  if (hay.includes('wine') || hay.includes('proton') || hay.includes('steam') || hay.includes('game')) {
    return <Gamepad2 className="h-3.5 w-3.5" />;
  }
  return <Volume2 className="h-3.5 w-3.5" />;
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

  const activeBtCard =
    activeSink?.kind === 'bluetooth'
      ? hardware.bluetooth.connected_cards.find((c) => c.card_name === activeSink.device_name) ||
        hardware.bluetooth.connected_cards[0]
      : null;

  const playingCount = streams.filter((s) => !s.corked).length;
  const pausedCount = streams.length - playingCount;

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-3 lg:gap-4 overflow-y-auto">
      {/* Block 1: Application Stream Routing (Natural Height, Scrollable for Long Lists) */}
      <section className="studio-card rounded-xl flex flex-col divide-y divide-[var(--border-subtle)] overflow-hidden shrink-0 max-h-[62%]">
        <div className="px-4 py-2.5 flex items-center justify-between gap-2 bg-[var(--bg-elevated)]">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-[13.5px] font-semibold text-[var(--text-primary)]">
              Router par application
            </h2>
            {streams.length > 0 && (
              <span className="font-technical text-[10.5px] text-[var(--text-muted)]">
                {playingCount} actif{playingCount > 1 ? 's' : ''}
                {pausedCount > 0 ? ` · ${pausedCount} en pause` : ''}
              </span>
            )}
          </div>
          <span className="font-technical text-[11px] text-[var(--text-secondary)]">
            {streams.length} flux
          </span>
        </div>

        <div className="overflow-y-auto bg-[var(--bg-elevated)]">
          {streams.length === 0 ? (
            <div className="px-5 py-6 flex flex-col items-center text-center gap-1.5">
              <div className="text-xs font-medium text-[var(--text-secondary)]">
                Aucun flux audio en cours
              </div>
              <p className="text-[11.5px] text-[var(--text-muted)] max-w-[280px] leading-relaxed">
                Lancez une lecture audio ou vidéo pour choisir individuellement son routage{' '}
                <strong>DSP</strong> ou <strong>Direct</strong>.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {streams.map((st) => (
                <div
                  key={st.index}
                  className={`px-4 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                    st.corked ? 'opacity-75' : 'hover:bg-[var(--bg-surface)]'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                      <StreamIcon appName={st.app_name} mediaName={st.media_name} />
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                          {st.app_name}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded px-1.5 py-[1px] text-[10px] font-medium ${
                            st.corked
                              ? 'bg-[var(--bg-well)] text-[var(--text-muted)]'
                              : 'bg-[var(--accent-sage-soft)] text-[var(--accent-sage)]'
                          }`}
                        >
                          {st.corked ? (
                            <>
                              <Pause className="h-2.5 w-2.5" />
                              <span>Suspendu</span>
                            </>
                          ) : (
                            <>
                              <Play className="h-2.5 w-2.5 fill-current" />
                              <span>Lecture</span>
                            </>
                          )}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-[var(--text-muted)]">
                        <span
                          className={`font-technical ${
                            st.channels >= 6
                              ? 'text-[var(--accent-sage)] font-medium'
                              : 'text-[var(--text-secondary)]'
                          }`}
                        >
                          {st.channel_label}
                        </span>
                        <span>·</span>
                        <span className="font-technical">{st.rate}</span>
                        {st.media_name && st.media_name !== st.app_name && (
                          <>
                            <span>·</span>
                            <span className="truncate">{st.media_name}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <SegmentedControl<'dsp' | 'direct'>
                    ariaLabel={`Routage audio pour ${st.app_name}`}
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
                      { value: 'dsp', label: 'DSP', activeTone: 'sage' },
                      { value: 'direct', label: 'Direct', activeTone: 'copper' },
                    ]}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Block 2: Hardware Output & PipeWire Engine Telemetry */}
      <section className="studio-card rounded-xl flex flex-col divide-y divide-[var(--border-subtle)] overflow-hidden shrink-0">
        <div className="px-4 py-2.5 flex items-center justify-between gap-2 bg-[var(--bg-elevated)]">
          <h3 className="font-display text-[13.5px] font-semibold text-[var(--text-primary)]">
            Sortie & moteur PipeWire
          </h3>
          <span
            className={`font-technical rounded px-1.5 py-0.5 text-[10.5px] font-medium ${
              hardware.engine_running
                ? 'bg-[var(--accent-sage-soft)] text-[var(--accent-sage)]'
                : 'bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]'
            }`}
          >
            {hardware.engine_running ? 'xm2_spatial_sink actif' : 'Moteur arrêté'}
          </span>
        </div>

        <div className="p-4 flex flex-col gap-3.5 bg-[var(--bg-elevated)]">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                {activeSink?.kind === 'bluetooth' ? (
                  <BluetoothConnected className="h-4 w-4" />
                ) : activeSink?.kind === 'wired_analog' && !isWiredHeadphones ? (
                  <Speaker className="h-4 w-4" />
                ) : activeSink?.kind === 'usb_dac' ? (
                  <AudioLines className="h-4 w-4" />
                ) : (
                  <Cable className="h-4 w-4" />
                )}
              </span>

              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                  {activeSink?.description || 'Aucune sortie physique détectée'}
                </div>
                <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 truncate">
                  {activeSink?.kind === 'bluetooth'
                    ? `Bluetooth${activeSink.bt_codec ? ` · ${activeSink.bt_codec.toUpperCase()}` : ''}${
                        activeBtCard?.battery_pct !== null && activeBtCard?.battery_pct !== undefined
                          ? ` · Batterie ${activeBtCard.battery_pct}%`
                          : ''
                      }`
                    : activeSink?.active_port_desc ||
                      (isWiredHeadphones
                        ? `Filaire (${hardware.wired_anc_mode === 'passive' ? 'Passif 16 Ω' : 'ANC 46 Ω'})`
                        : 'Sortie audio système')}
                </div>
              </div>
            </div>
          </div>

          {activeSink && (
            <SoftSlider
              label="Volume matériel de sortie"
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
          )}

          <div className="grid grid-cols-3 gap-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-2.5 text-center">
            <div>
              <div className="text-[10px] text-[var(--text-muted)]">Échantillonnage</div>
              <div className="font-technical text-[11.5px] font-semibold text-[var(--text-primary)] mt-0.5">
                {(dsp.sample_rate / 1000).toFixed(1)} kHz
              </div>
            </div>
            <div>
              <div className="text-[10px] text-[var(--text-muted)]">Précision</div>
              <div className="font-technical text-[11.5px] font-semibold text-[var(--text-primary)] mt-0.5">
                64-bit f64
              </div>
            </div>
            <div>
              <div className="text-[10px] text-[var(--text-muted)]">Quantum</div>
              <div className="font-technical text-[11.5px] font-semibold text-[var(--text-primary)] mt-0.5">
                {hardware.quantum} éch.
              </div>
            </div>
          </div>
        </div>

        <div className="px-4 py-2.5 bg-[var(--bg-surface)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Activity className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--text-primary)]">
                Analyseurs temps réel
              </div>
              <div className="font-technical text-[10.5px] text-[var(--text-muted)]">
                {dsp.telemetry_enabled ? 'Actifs (FFT + VU 60 ips)' : 'En pause (Mode Éco ~0 % CPU)'}
              </div>
            </div>
          </div>
          <ToggleSwitch
            size="sm"
            tone="sage"
            label="Activer ou couper les analyseurs temps réel"
            checked={dsp.telemetry_enabled}
            onChange={(next) => {
              onPatchDsp({ telemetry_enabled: next }, true);
              void onPostAction('/api/telemetry', { enabled: next });
            }}
          />
        </div>
      </section>
    </div>
  );
};
