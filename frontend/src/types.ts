export type FilterType = 'PK' | 'LSC' | 'HSC' | 'LP' | 'HP' | 'NO' | 'BP';

export interface FilterBand {
  id: string;
  enabled: boolean;
  ftype: FilterType;
  freq_hz: number;
  gain_db: number;
  q: number;
}

export type ChannelName = 'FL' | 'FR' | 'FC' | 'LFE' | 'RL' | 'RR' | 'SL' | 'SR';

export interface ChannelMixState {
  gain_db: number;
  mute: boolean;
  solo: boolean;
}

export interface EqCurves {
  freqs_hz: number[];
  autoeq_db: number[];
  user_db: number[];
  total_db: number[];
}

export interface DspState {
  preset_id: string;
  bypass_mode: 'off' | 'unity' | 'loudness_match';
  autoeq_profile_id: string;
  autoeq_intensity_pct: number;
  user_eq_bands: FilterBand[];
  auto_headroom: boolean;
  loudness_compensate: boolean;
  auto_makeup_db: number;
  manual_preamp_db: number;
  computed_headroom_db: number;
  applied_preamp_db: number;
  ab_match_offset_db: number;
  post_makeup_db: number;
  loudness_enabled: boolean;
  loudness_phon: number;
  limiter_enabled: boolean;
  limiter_ceiling_db: number;
  limiter_release_ms: number;
  spatial_engine: 'direct' | 'bs2b' | 'parametric' | 'hrir';
  hrir_profile_id: string;
  bs2b_fcut_hz: number;
  bs2b_feed_db: number;
  stereo_width: number;
  itd_scale: number;
  head_shadow_db: number;
  distance_m: number;
  room_enabled: boolean;
  room_mix: number;
  room_size_ms: number;
  room_damping: number;
  upmix_mode: 'off' | 'smart' | 'force';
  upmix_amount: number;
  upmix_center_gain: number;
  upmix_surround_gain: number;
  upmix_rear_delay_ms: number;
  upmix_lfe_cutoff_hz: number;
  upmix_lfe_gain: number;
  channels: Record<ChannelName, ChannelMixState>;
  test_signal_mode: 'off' | 'pink' | 'tone';
  test_target_channel: ChannelName;
  test_gain_db: number;
  telemetry_enabled: boolean;
  sample_rate: number;
  eq_curves: EqCurves;
}

export interface PhysicalSink {
  id: number;
  serial: number;
  node_name: string;
  description: string;
  nick: string;
  kind: 'bluetooth' | 'usb_dac' | 'wired_analog' | 'hdmi';
  is_xm2: boolean;
  active_port: string;
  active_port_desc: string;
  ports: { name: string; description: string; available: string }[];
  device_id: number | null;
  device_name: string;
  active_profile: string;
  bt_codec: string;
  rate: number;
  channels: number;
  volume_pct?: number;
  state: string;
}

export interface BluetoothProfile {
  name: string;
  description: string;
  available: boolean;
  is_hfp: boolean;
  priority: number;
}

export interface BluetoothCard {
  device_id: number;
  card_name: string;
  mac: string;
  alias: string;
  is_xm2: boolean;
  active_profile: string;
  codec: string;
  is_hfp_warning: boolean;
  battery_pct: number | null;
  profiles: BluetoothProfile[];
}

export interface ActiveStream {
  index: number;
  app_name: string;
  media_name: string;
  node_name: string;
  channels: number;
  channel_label: string;
  rate: string;
  corked: boolean;
  routed_to: 'dsp' | 'direct';
  sink_name: string;
}

export interface HardwareSnapshot {
  engine_running: boolean;
  xm2_sink_id: number | null;
  xm2_sink_serial: number | null;
  target_hw_sink: string | null;
  active_sink: PhysicalSink | null;
  physical_sinks: PhysicalSink[];
  bluetooth: {
    connected_cards: BluetoothCard[];
    paired_devices: { mac: string; name: string }[];
  };
  auto_lock_a2dp: boolean;
  wired_anc_mode: 'anc_on' | 'passive';
  sample_rate_mode: string;
  quantum: number;
  active_streams: ActiveStream[];
  device_memory_key: string | null;
}

export interface AutoEqProfile {
  id: string;
  name: string;
  target: string;
  connection_hint: string;
  preamp_db: number;
  bands: FilterBand[];
  builtin: boolean;
}

export interface HrirProfile {
  id: string;
  name: string;
  kind: string;
  description: string;
  builtin: boolean;
}

export interface PresetItem {
  id: string;
  name: string;
  category: string;
  description: string;
  builtin: boolean;
  params: Partial<DspState>;
}

export interface StudioFullState {
  dsp: DspState;
  hardware: HardwareSnapshot;
  autoeq_profiles: AutoEqProfile[];
  hrir_profiles: HrirProfile[];
  presets: PresetItem[];
}

export interface TelemetryFrame {
  telemetry_enabled: boolean;
  sample_rate: number;
  heartbeat: number;
  clip_count: number;
  discrete_surround: boolean;
  in_ch_rms_db: Record<ChannelName, number>;
  in_ch_peak_db: Record<ChannelName, number>;
  out_rms_l_db: number;
  out_rms_r_db: number;
  out_peak_l_db: number;
  out_peak_r_db: number;
  out_true_peak_l_db: number;
  out_true_peak_r_db: number;
  limiter_gr_db: number;
  pre_fft_db: number[];
  post_fft_db: number[];
}
