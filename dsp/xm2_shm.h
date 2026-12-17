#ifndef XM2_SHM_H
#define XM2_SHM_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define XM2_SHM_MAGIC       0x584D3253U /* "XM2S" */
#define XM2_SHM_VERSION     1U
#define XM2_NUM_IN_CH       8
#define XM2_MAX_BIQUADS     28
#define XM2_MAX_HRIR_TAPS   2048
#define XM2_RING_SIZE       4096 /* Must be power of 2 */

enum Xm2ChannelIndex {
    XM2_CH_FL  = 0,
    XM2_CH_FR  = 1,
    XM2_CH_FC  = 2,
    XM2_CH_LFE = 3,
    XM2_CH_RL  = 4,
    XM2_CH_RR  = 5,
    XM2_CH_SL  = 6,
    XM2_CH_SR  = 7
};

enum Xm2SpatialEngine {
    XM2_ENGINE_DIRECT     = 0,
    XM2_ENGINE_BS2B       = 1,
    XM2_ENGINE_PARAMETRIC = 2,
    XM2_ENGINE_HRIR       = 3
};

enum Xm2UpmixMode {
    XM2_UPMIX_OFF   = 0,
    XM2_UPMIX_SMART = 1,
    XM2_UPMIX_FORCE = 2
};

enum Xm2BypassMode {
    XM2_BYPASS_OFF           = 0,
    XM2_BYPASS_UNITY         = 1,
    XM2_BYPASS_LOUDNESS_MATCH = 2
};

enum Xm2TestSignalMode {
    XM2_TEST_OFF  = 0,
    XM2_TEST_PINK = 1,
    XM2_TEST_TONE = 2
};

typedef struct {
    double b0;
    double b1;
    double b2;
    double a1;
    double a2;
    int32_t enabled;
    int32_t _pad;
} Xm2BiquadCoeffs; /* 48 bytes */

typedef struct {
    int32_t bypass_mode;
    float   bypass_match_gain_lin;
    float   master_preamp_lin;
    float   post_makeup_lin;

    int32_t spatial_engine;
    float   bs2b_fcut_hz;
    float   bs2b_feed_db;

    float   stereo_width;
    float   itd_scale;
    float   head_shadow_db;
    float   distance_m;

    int32_t room_enabled;
    float   room_mix;
    float   room_size_ms;
    float   room_damping;

    int32_t upmix_mode;
    float   upmix_amount;
    float   upmix_center_gain;
    float   upmix_surround_gain;
    float   upmix_rear_delay_ms;
    float   upmix_lfe_cutoff_hz;
    float   upmix_lfe_gain;

    float   ch_gain_lin[XM2_NUM_IN_CH];
    int32_t ch_mute[XM2_NUM_IN_CH];
    int32_t ch_solo_mask;

    int32_t test_signal_mode;
    int32_t test_target_channel;
    float   test_gain_lin;

    int32_t limiter_enabled;
    float   limiter_ceiling_lin;
    float   limiter_release_ms;

    int32_t num_active_biquads;
    Xm2BiquadCoeffs biquads[XM2_MAX_BIQUADS];
} Xm2DspParams; /* 184 + 28*48 = 1528 bytes (8-byte aligned) */

typedef struct {
    uint32_t magic;
    uint32_t version;
    uint32_t struct_size;
    uint32_t active_param_slot;
    uint32_t param_generation;
    uint32_t active_hrir_bank;
    uint32_t hrir_generation;
    uint32_t _hdr_pad;

    Xm2DspParams params[2];

    uint32_t hrir_length[2];
    float    hrir_taps[2][XM2_NUM_IN_CH][2][XM2_MAX_HRIR_TAPS];

    uint32_t telemetry_enabled;
    uint32_t engine_sample_rate;
    uint32_t heartbeat_counter;
    uint32_t xrun_or_clip_count;
    uint32_t discrete_surround_detected;
    uint32_t _tel_pad;

    float    in_ch_rms[XM2_NUM_IN_CH];
    float    in_ch_peak[XM2_NUM_IN_CH];

    float    out_rms_l;
    float    out_rms_r;
    float    out_peak_l;
    float    out_peak_r;
    float    out_true_peak_l;
    float    out_true_peak_r;
    float    limiter_gr_db;
    uint32_t ring_write_idx;

    float    pre_ring_l[XM2_RING_SIZE];
    float    pre_ring_r[XM2_RING_SIZE];
    float    post_ring_l[XM2_RING_SIZE];
    float    post_ring_r[XM2_RING_SIZE];
} Xm2ShmState;

#ifdef __cplusplus
}
#endif

#endif
