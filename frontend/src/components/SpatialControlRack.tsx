import React, { useRef, useState } from 'react';
import { ChevronDown, Upload } from 'lucide-react';
import type { DspState, HrirProfile, TelemetryFrame } from '../types';
import { SegmentedControl, SmoothCollapse, SoftSlider, ToggleSwitch } from './ui/Controls';

interface Props {
  dsp: DspState;
  hrirProfiles: HrirProfile[];
  telemetryRef: React.MutableRefObject<TelemetryFrame | null>;
  onPatchDsp: (patch: Partial<DspState>, immediate?: boolean) => void;
  onUploadHrir: (file: File) => Promise<void>;
}

const ENGINES: { id: DspState['spatial_engine']; label: string; sub: string }[] = [
  { id: 'direct', label: 'Direct 2.0', sub: 'Pur' },
  { id: 'bs2b', label: 'BS2B', sub: 'Crossfeed' },
  { id: 'parametric', label: 'Param 3D', sub: 'ITD / ILD' },
  { id: 'hrir', label: 'SOFA / HRIR', sub: 'Binaural' },
];

export const SpatialControlRack: React.FC<Props> = ({
  dsp,
  hrirProfiles,
  telemetryRef,
  onPatchDsp,
  onUploadHrir,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      await onUploadHrir(file);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const discreteSurround = telemetryRef.current?.discrete_surround ?? false;
  const activeEngineIdx = Math.max(
    0,
    ENGINES.findIndex((e) => e.id === dsp.spatial_engine)
  );

  return (
    <section className="studio-card rounded-xl divide-y divide-black/7 flex flex-col min-h-0 overflow-y-auto">
      {/* Section 1: Binaural Engine */}
      <div className="p-4 flex flex-col gap-3.5">
        <div className="flex items-baseline justify-between">
          <h3 className="font-display text-[13px] font-semibold text-[#15171A]">
            Moteur binaural
          </h3>
          <span className="font-technical text-[10.5px] text-[#8E929B]">
            {ENGINES[activeEngineIdx]?.label}
          </span>
        </div>

        {/* 4-Column Engine Selector with Physically Sliding White Card */}
        <div className="relative grid grid-cols-4 rounded-[9px] bg-[#E9E7E0] p-[3px]">
          <span
            aria-hidden="true"
            style={{
              width: 'calc((100% - 6px) / 4)',
              transform: `translateX(${activeEngineIdx * 100}%)`,
              transition: 'transform 180ms var(--ease-snappy)',
            }}
            className="pointer-events-none absolute top-[3px] bottom-[3px] left-[3px] rounded-[6.5px] bg-white shadow-[0_1px_2px_rgba(21,23,26,0.09),0_0_0_0.5px_rgba(21,23,26,0.05)] will-change-transform"
          />
          {ENGINES.map((eng) => {
            const isSel = dsp.spatial_engine === eng.id;
            return (
              <button
                key={eng.id}
                type="button"
                onClick={() => onPatchDsp({ spatial_engine: eng.id }, true)}
                className="relative z-10 rounded-[6.5px] py-2 px-1 text-center transition-[color,transform] duration-150 active:scale-[0.97] cursor-pointer"
              >
                <div
                  className={`text-xs font-semibold leading-tight transition-colors duration-150 ${
                    isSel ? 'text-[#15171A]' : 'text-[#666A73] hover:text-[#15171A]'
                  }`}
                >
                  {eng.label}
                </div>
                <div className="text-[10px] text-[#8E929B] mt-0.5">{eng.sub}</div>
              </button>
            );
          })}
        </div>

        {/* Engine-Specific Parameters directly on the clean surface (no nested well box) */}
        <div key={dsp.spatial_engine} className="flex flex-col gap-3.5 pt-0.5 animate-view-in">
          {dsp.spatial_engine === 'hrir' && (
            <>
              <div className="flex items-center gap-2">
                <div className="relative flex-1 flex items-center">
                  <select
                    value={dsp.hrir_profile_id}
                    onChange={(e) => onPatchDsp({ hrir_profile_id: e.target.value }, true)}
                    className="w-full appearance-none rounded-lg border border-black/10 bg-[#FAF9F6] hover:border-black/18 pl-3 pr-8 py-1.5 text-xs font-medium text-[#15171A] outline-none focus:border-black/30 cursor-pointer transition-colors"
                  >
                    {hrirProfiles.map((hp) => (
                      <option key={hp.id} value={hp.id}>
                        {hp.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-[#8E929B]" />
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".sofa,.wav"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  className="btn-tactile btn-icon-up inline-flex items-center gap-1.5 rounded-lg border border-black/10 bg-white hover:bg-[#FAF9F6] px-2.5 py-1.5 text-xs font-medium text-[#15171A] cursor-pointer shrink-0"
                  title="Importer un fichier .sofa ou HeSuVi 14ch .wav"
                >
                  <Upload className="h-3.5 w-3.5 text-[#5C6069]" />
                  <span>{uploading ? '...' : '.SOFA / .WAV'}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <SoftSlider
                  label="Largeur de scène"
                  valueText={`${Math.round(dsp.stereo_width * 100)}%`}
                  min={0.4}
                  max={1.5}
                  step={0.05}
                  defaultValue={1.0}
                  value={dsp.stereo_width}
                  onChange={(v) => onPatchDsp({ stereo_width: v })}
                />
                <SoftSlider
                  label="Distance virtuelle"
                  valueText={`${dsp.distance_m.toFixed(1)} m`}
                  min={0.6}
                  max={3.5}
                  step={0.1}
                  defaultValue={1.5}
                  value={dsp.distance_m}
                  onChange={(v) => onPatchDsp({ distance_m: v })}
                />
              </div>
            </>
          )}

          {dsp.spatial_engine === 'parametric' && (
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              <SoftSlider
                label="Largeur de scène"
                valueText={`${Math.round(dsp.stereo_width * 100)}%`}
                min={0.3}
                max={1.6}
                step={0.02}
                defaultValue={1.0}
                value={dsp.stereo_width}
                onChange={(v) => onPatchDsp({ stereo_width: v })}
              />
              <SoftSlider
                label="Rayon tête (ITD)"
                valueText={`${Math.round(dsp.itd_scale * 100)}%`}
                min={0.5}
                max={1.5}
                step={0.02}
                defaultValue={1.0}
                value={dsp.itd_scale}
                onChange={(v) => onPatchDsp({ itd_scale: v })}
              />
              <SoftSlider
                label="Ombre de tête (ILD)"
                valueText={`${dsp.head_shadow_db.toFixed(1)} dB`}
                min={0}
                max={12}
                step={0.2}
                defaultValue={6.5}
                value={dsp.head_shadow_db}
                onChange={(v) => onPatchDsp({ head_shadow_db: v })}
              />
              <SoftSlider
                label="Distance"
                valueText={`${dsp.distance_m.toFixed(1)} m`}
                min={0.5}
                max={4.0}
                step={0.1}
                defaultValue={1.6}
                value={dsp.distance_m}
                onChange={(v) => onPatchDsp({ distance_m: v })}
              />
            </div>
          )}

          {dsp.spatial_engine === 'bs2b' && (
            <>
              <div className="grid grid-cols-2 gap-4">
                <SoftSlider
                  label="Fréquence coupure"
                  valueText={`${Math.round(dsp.bs2b_fcut_hz)} Hz`}
                  min={300}
                  max={1600}
                  step={10}
                  defaultValue={700}
                  value={dsp.bs2b_fcut_hz}
                  onChange={(v) => onPatchDsp({ bs2b_fcut_hz: v })}
                />
                <SoftSlider
                  label="Crossfeed"
                  valueText={`${dsp.bs2b_feed_db.toFixed(1)} dB`}
                  min={1.0}
                  max={12.0}
                  step={0.1}
                  defaultValue={4.5}
                  value={dsp.bs2b_feed_db}
                  onChange={(v) => onPatchDsp({ bs2b_feed_db: v })}
                />
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-[#8E929B] mr-1">Courbes :</span>
                {[
                  { name: 'Chu Moy', fcut: 700, feed: 4.5 },
                  { name: 'Jan Meier', fcut: 650, feed: 9.5 },
                  { name: 'Subtil', fcut: 750, feed: 3.0 },
                ].map((b) => {
                  const isMatch =
                    Math.abs(dsp.bs2b_fcut_hz - b.fcut) < 5 &&
                    Math.abs(dsp.bs2b_feed_db - b.feed) < 0.2;
                  return (
                    <button
                      key={b.name}
                      type="button"
                      onClick={() => onPatchDsp({ bs2b_fcut_hz: b.fcut, bs2b_feed_db: b.feed }, true)}
                      className={`btn-tactile rounded-md px-2.5 py-1 text-[11px] font-medium cursor-pointer border ${
                        isMatch
                          ? 'bg-[#181A1F] border-[#181A1F] text-white'
                          : 'bg-[#FAF9F6] border-black/8 text-[#5C6069] hover:text-[#15171A]'
                      }`}
                    >
                      {b.name}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {dsp.spatial_engine === 'direct' && (
            <SoftSlider
              label="Largeur stéréo Mid/Side"
              valueText={`${Math.round(dsp.stereo_width * 100)}%`}
              min={0.0}
              max={1.5}
              step={0.02}
              defaultValue={1.0}
              value={dsp.stereo_width}
              onChange={(v) => onPatchDsp({ stereo_width: v })}
              leftHint="Mono"
              rightHint="Élargi"
            />
          )}
        </div>
      </div>

      {/* Section 2: Early Reflections Room Simulator */}
      <div className="p-4 flex flex-col">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-2.5">
            <h3 className="font-display text-[13px] font-semibold text-[#15171A]">
              Salle & réflexions
            </h3>
            <span className="font-technical text-[10.5px] text-[#8E929B]">
              {dsp.room_enabled
                ? `${Math.round(dsp.room_mix * 100)}% · ${Math.round(dsp.room_size_ms)} ms`
                : 'Off'}
            </span>
          </div>

          <ToggleSwitch
            tone="copper"
            checked={dsp.room_enabled}
            onChange={(room_enabled) => onPatchDsp({ room_enabled }, true)}
            label="Activer la simulation de salle"
          />
        </div>

        <SmoothCollapse open={dsp.room_enabled}>
          <div className="pt-3.5 grid grid-cols-3 gap-3.5">
            <SoftSlider
              tone="copper"
              label="Mix"
              valueText={`${Math.round(dsp.room_mix * 100)}%`}
              min={0}
              max={0.55}
              step={0.01}
              value={dsp.room_mix}
              onChange={(v) => onPatchDsp({ room_mix: v })}
            />
            <SoftSlider
              tone="copper"
              label="Taille"
              valueText={`${Math.round(dsp.room_size_ms)} ms`}
              min={8}
              max={45}
              step={1}
              value={dsp.room_size_ms}
              onChange={(v) => onPatchDsp({ room_size_ms: v })}
            />
            <SoftSlider
              tone="copper"
              label="Amorti HF"
              valueText={`${Math.round(dsp.room_damping * 100)}%`}
              min={0.1}
              max={0.9}
              step={0.02}
              value={dsp.room_damping}
              onChange={(v) => onPatchDsp({ room_damping: v })}
            />
          </div>
        </SmoothCollapse>
      </div>

      {/* Section 3: 2.0 -> 7.1 Smart Upmixer */}
      <div className="p-4 flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-baseline gap-2.5">
            <h3 className="font-display text-[13px] font-semibold text-[#15171A]">
              Upmix 2.0 → 7.1
            </h3>
            <span
              className={`font-technical text-[10.5px] transition-colors duration-200 ${
                discreteSurround ? 'text-[#2B7A52]' : 'text-[#8E929B]'
              }`}
            >
              {discreteSurround ? '5.1/7.1 natif' : 'Entrée 2.0'}
            </span>
          </div>

          <SegmentedControl<DspState['upmix_mode']>
            size="xs"
            value={dsp.upmix_mode}
            onChange={(m) => onPatchDsp({ upmix_mode: m }, true)}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'smart', label: 'Auto' },
              { value: 'force', label: 'Forcé' },
            ]}
          />
        </div>

        <SmoothCollapse open={dsp.upmix_mode !== 'off'}>
          <div className="pt-3.5 grid grid-cols-2 gap-x-4 gap-y-3">
            <SoftSlider
              label="Intensité"
              valueText={`${Math.round(dsp.upmix_amount * 100)}%`}
              min={0}
              max={1}
              step={0.02}
              value={dsp.upmix_amount}
              onChange={(v) => onPatchDsp({ upmix_amount: v })}
            />
            <SoftSlider
              label="Voix centrale (FC)"
              valueText={`${Math.round(dsp.upmix_center_gain * 100)}%`}
              min={0}
              max={1.2}
              step={0.02}
              value={dsp.upmix_center_gain}
              onChange={(v) => onPatchDsp({ upmix_center_gain: v })}
            />
            <SoftSlider
              label="Délai arrière"
              valueText={`${dsp.upmix_rear_delay_ms.toFixed(1)} ms`}
              min={5}
              max={30}
              step={0.5}
              value={dsp.upmix_rear_delay_ms}
              onChange={(v) => onPatchDsp({ upmix_rear_delay_ms: v })}
            />
            <SoftSlider
              label="Crossover LFE"
              valueText={`${Math.round(dsp.upmix_lfe_cutoff_hz)} Hz`}
              min={45}
              max={180}
              step={5}
              value={dsp.upmix_lfe_cutoff_hz}
              onChange={(v) => onPatchDsp({ upmix_lfe_cutoff_hz: v })}
            />
          </div>
        </SmoothCollapse>
      </div>
    </section>
  );
};
