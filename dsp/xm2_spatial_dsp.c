#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>

#include "ladspa.h"
#include "xm2_shm.h"

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

#define XM2_NUM_PORTS 10
#define MAX_ITD_BUF   512
#define MAX_HAAS_BUF  8192
#define MAX_ROOM_BUF  16384
#define MAX_LIM_LOOKAHEAD 512

static inline float clampf_val(float x, float lo, float hi) {
    return x < lo ? lo : (x > hi ? hi : x);
}

static inline float flush_denormal_f(float x) {
    return (fabsf(x) < 1e-20f || !isfinite(x)) ? 0.0f : x;
}

static inline double flush_denormal_d(double x) {
    return (fabs(x) < 1e-24 || !isfinite(x)) ? 0.0 : x;
}

static inline float db_to_lin_f(float db) {
    return powf(10.0f, db * 0.05f);
}

/* 4-point cubic Lagrange interpolation for smooth sub-sample ITD / Haas delays */
static inline float delay_read_cubic(const float *buf, uint32_t mask, uint32_t write_pos, float delay_samples) {
    if (delay_samples < 1.0f) {
        delay_samples = 1.0f;
    }
    int d_int = (int)delay_samples;
    float frac = delay_samples - (float)d_int;

    float xm1 = buf[(write_pos - (uint32_t)(d_int - 1)) & mask];
    float x0  = buf[(write_pos - (uint32_t)d_int) & mask];
    float x1  = buf[(write_pos - (uint32_t)(d_int + 1)) & mask];
    float x2  = buf[(write_pos - (uint32_t)(d_int + 2)) & mask];

    float c0 = x0;
    float c1 = -0.33333333f * xm1 - 0.5f * x0 + x1 - 0.16666667f * x2;
    float c2 = 0.5f * xm1 - x0 + 0.5f * x1;
    float c3 = -0.16666667f * xm1 + 0.5f * x0 - 0.5f * x1 + 0.16666667f * x2;
    return ((c3 * frac + c2) * frac + c1) * frac + c0;
}

typedef struct {
    double z1_l, z2_l;
    double z1_r, z2_r;
} BiquadState;

typedef struct {
    float buf[128];
    uint32_t pos;
    uint32_t delay;
    float g;
} AllpassCell;

typedef struct {
    unsigned long sample_rate;
    LADSPA_Data *ports[XM2_NUM_PORTS];

    int shm_fd;
    Xm2ShmState *shm;
    int shm_is_local_fallback;

    /* Local parameter smoothing & crossfade tracking */
    uint32_t last_param_gen;
    uint32_t last_hrir_gen;
    int active_hrir_bank_cur;
    int prev_hrir_bank_cur;
    float hrir_xfade; /* 1.0 = fully on active_hrir_bank_cur */

    /* Dual-bank biquad crossfading (guarantees unconditional IIR stability on any topology jump) */
    int eq_active_bank;
    float eq_xfade;
    Xm2BiquadCoeffs eq_coeffs[2][XM2_MAX_BIQUADS];
    int eq_num_active[2];
    BiquadState eq_states[2][XM2_MAX_BIQUADS];
    float eq_preamp_sm;
    float eq_makeup_sm;

    /* Engine crossfader weights [Direct, BS2B, Parametric, HRIR] */
    float eng_w[4];
    float bypass_w;
    float bypass_match_gain_sm;

    /* Smoothed continuous parameters */
    float stereo_width_sm;
    float itd_scale_sm;
    float head_shadow_db_sm;
    float distance_m_sm;
    float room_mix_sm;
    float room_size_ms_sm;
    float room_damping_sm;
    float upmix_wet_sm;
    float upmix_center_sm;
    float upmix_surround_sm;
    float upmix_rear_delay_sm;
    float upmix_lfe_gain_sm;
    float ch_gain_sm[XM2_NUM_IN_CH];

    /* Discrete surround detection */
    uint32_t surround_hold_cnt;
    uint32_t discrete_surround_flag;

    /* Upmixer DSP state */
    float corr_pl, corr_pr, corr_plr;
    float fc_hpf_state;
    AllpassCell ap_l[4];
    AllpassCell ap_r[4];
    float haas_buf_l[MAX_HAAS_BUF];
    float haas_buf_r[MAX_HAAS_BUF];
    uint32_t haas_pos;
    float upmix_lp_l, upmix_lp_r;
    double lfe_lp_b0, lfe_lp_b1, lfe_lp_b2, lfe_lp_a1, lfe_lp_a2;
    double lfe_z1a, lfe_z2a, lfe_z1b, lfe_z2b;
    float cached_lfe_cutoff;

    /* BS2B DSP state (authentic libbs2b.so.0 via dlopen + clean fallback) */
    void *bs2b_dl;
    void *bs2b_dp;
    void *(*fn_bs2b_open)(void);
    void (*fn_bs2b_close)(void *);
    void (*fn_bs2b_set_srate)(void *, uint32_t);
    void (*fn_bs2b_set_level_fcut)(void *, int);
    void (*fn_bs2b_set_level_feed)(void *, int);
    void (*fn_bs2b_cross_feed_f)(void *, float *, int);
    float bs2b_cached_fcut, bs2b_cached_feed;
    double bs2b_a0_lo, bs2b_b1_lo;
    double bs2b_a0_hi, bs2b_a1_hi, bs2b_b1_hi;
    double bs2b_lo_l, bs2b_lo_r;
    double bs2b_hi_l, bs2b_hi_r;
    double bs2b_hi_x_l, bs2b_hi_x_r;

    /* Parametric 3D Binaural DSP state */
    float itd_delay_buf[XM2_NUM_IN_CH][MAX_ITD_BUF];
    uint32_t itd_pos;
    float head_shadow_lp[XM2_NUM_IN_CH][2]; /* [ch][ear] */
    float rear_pinna_lp[4]; /* RL_L, RL_R, RR_L, RR_R */
    float param_lfe_lp_l, param_lfe_lp_r;

    /* HRIR Convolution DSP state (mirrored circular buffer for contiguous AVX2/FMA inner loop) */
    float hrir_hist[XM2_NUM_IN_CH][XM2_MAX_HRIR_TAPS * 2];
    uint32_t hrir_pos;
    float hrir_ch_energy[XM2_NUM_IN_CH];
    float hrir_lfe_lp_l, hrir_lfe_lp_r;

    /* Early Reflections Room state */
    float room_buf_l[MAX_ROOM_BUF];
    float room_buf_r[MAX_ROOM_BUF];
    uint32_t room_pos;
    float room_damp_l, room_damp_r;

    /* Test signal generator state */
    uint32_t rng_state;
    float pink_b0, pink_b1, pink_b2, pink_b3, pink_b4, pink_b5, pink_b6;
    float test_lfe_lp;
    double tone_phase;
    float test_env;

    /* Lookahead True-Peak Limiter state */
    float lim_buf_l[MAX_LIM_LOOKAHEAD];
    float lim_buf_r[MAX_LIM_LOOKAHEAD];
    float lim_gain_q[MAX_LIM_LOOKAHEAD];
    uint32_t lim_pos;
    uint32_t lim_delay;
    float lim_prev_l[3], lim_prev_r[3];
    float lim_env_gain;
    float lim_gr_db_sm;

    /* Metering ballistics */
    float in_rms_acc[XM2_NUM_IN_CH];
    float in_pk_acc[XM2_NUM_IN_CH];
    float out_rms_acc_l, out_rms_acc_r;
    float out_pk_acc_l, out_pk_acc_r;
    float out_tp_acc_l, out_tp_acc_r;
} Xm2DspInstance;

static void init_default_shm_state(Xm2ShmState *s, uint32_t sr) {
    memset(s, 0, sizeof(*s));
    s->magic = XM2_SHM_MAGIC;
    s->version = XM2_SHM_VERSION;
    s->struct_size = (uint32_t)sizeof(Xm2ShmState);
    s->active_param_slot = 0;
    s->param_generation = 1;
    s->active_hrir_bank = 0;
    s->hrir_generation = 1;
    s->engine_sample_rate = sr;
    s->telemetry_enabled = 1;

    for (int slot = 0; slot < 2; slot++) {
        Xm2DspParams *p = &s->params[slot];
        p->bypass_mode = XM2_BYPASS_OFF;
        p->bypass_match_gain_lin = 1.0f;
        p->master_preamp_lin = 1.0f;
        p->post_makeup_lin = 1.0f;
        p->spatial_engine = XM2_ENGINE_PARAMETRIC;
        p->bs2b_fcut_hz = 700.0f;
        p->bs2b_feed_db = 4.5f;
        p->stereo_width = 1.0f;
        p->itd_scale = 1.0f;
        p->head_shadow_db = 6.5f;
        p->distance_m = 1.8f;
        p->room_enabled = 0;
        p->room_mix = 0.15f;
        p->room_size_ms = 18.0f;
        p->room_damping = 0.45f;
        p->upmix_mode = XM2_UPMIX_SMART;
        p->upmix_amount = 0.65f;
        p->upmix_center_gain = 0.70f;
        p->upmix_surround_gain = 0.75f;
        p->upmix_rear_delay_ms = 12.0f;
        p->upmix_lfe_cutoff_hz = 120.0f;
        p->upmix_lfe_gain = 0.75f;
        for (int c = 0; c < XM2_NUM_IN_CH; c++) {
            p->ch_gain_lin[c] = 1.0f;
            p->ch_mute[c] = 0;
        }
        p->ch_solo_mask = 0;
        p->test_signal_mode = XM2_TEST_OFF;
        p->test_target_channel = 0;
        p->test_gain_lin = 0.25f;
        p->limiter_enabled = 1;
        p->limiter_ceiling_lin = db_to_lin_f(-0.3f);
        p->limiter_release_ms = 80.0f;
        p->num_active_biquads = 0;
    }

    /* Default unit-impulse identity HRIR on bank 0 & 1 for safety */
    for (int b = 0; b < 2; b++) {
        s->hrir_length[b] = 64;
        s->hrir_taps[b][XM2_CH_FL][0][0] = 0.85f;
        s->hrir_taps[b][XM2_CH_FL][1][12] = 0.25f;
        s->hrir_taps[b][XM2_CH_FR][1][0] = 0.85f;
        s->hrir_taps[b][XM2_CH_FR][0][12] = 0.25f;
        s->hrir_taps[b][XM2_CH_FC][0][4] = 0.60f;
        s->hrir_taps[b][XM2_CH_FC][1][4] = 0.60f;
        s->hrir_taps[b][XM2_CH_RL][0][8] = 0.55f;
        s->hrir_taps[b][XM2_CH_RL][1][24] = 0.20f;
        s->hrir_taps[b][XM2_CH_RR][1][8] = 0.55f;
        s->hrir_taps[b][XM2_CH_RR][0][24] = 0.20f;
        s->hrir_taps[b][XM2_CH_SL][0][6] = 0.65f;
        s->hrir_taps[b][XM2_CH_SL][1][28] = 0.18f;
        s->hrir_taps[b][XM2_CH_SR][1][6] = 0.65f;
        s->hrir_taps[b][XM2_CH_SR][0][28] = 0.18f;
    }
}

static void resolve_shm_path(char *out_buf, size_t out_sz) {
    const char *env_path = getenv("XM2_SHM_PATH");
    if (env_path && env_path[0] != '\0') {
        snprintf(out_buf, out_sz, "%s", env_path);
        return;
    }
    const char *xdg = getenv("XDG_RUNTIME_DIR");
    if (xdg && xdg[0] != '\0') {
        snprintf(out_buf, out_sz, "%s/xm2_studio/dsp_state.shm", xdg);
        return;
    }
    snprintf(out_buf, out_sz, "/tmp/xm2_studio_%d_dsp_state.shm", (int)getuid());
}

static void update_lfe_lowpass(Xm2DspInstance *d, float cutoff_hz) {
    float fc = clampf_val(cutoff_hz, 30.0f, 220.0f);
    if (fabsf(fc - d->cached_lfe_cutoff) < 0.5f) return;
    d->cached_lfe_cutoff = fc;

    double w0 = 2.0 * M_PI * (double)fc / (double)d->sample_rate;
    double cos_w0 = cos(w0);
    double sin_w0 = sin(w0);
    double alpha = sin_w0 / (2.0 * 0.7071067811865475);
    double a0 = 1.0 + alpha;
    d->lfe_lp_b0 = ((1.0 - cos_w0) * 0.5) / a0;
    d->lfe_lp_b1 = (1.0 - cos_w0) / a0;
    d->lfe_lp_b2 = d->lfe_lp_b0;
    d->lfe_lp_a1 = (-2.0 * cos_w0) / a0;
    d->lfe_lp_a2 = (1.0 - alpha) / a0;
}

static void update_bs2b_coeffs(Xm2DspInstance *d, float fcut_hz, float feed_db) {
    float fcut = clampf_val(fcut_hz, 300.0f, 2000.0f);
    float feed = clampf_val(feed_db, 1.0f, 15.0f);
    if (fabsf(fcut - d->bs2b_cached_fcut) < 0.5f && fabsf(feed - d->bs2b_cached_feed) < 0.02f) {
        return;
    }
    d->bs2b_cached_fcut = fcut;
    d->bs2b_cached_feed = feed;

    if (d->bs2b_dp && d->fn_bs2b_set_level_fcut && d->fn_bs2b_set_level_feed) {
        d->fn_bs2b_set_level_fcut(d->bs2b_dp, (int)roundf(fcut));
        d->fn_bs2b_set_level_feed(d->bs2b_dp, (int)roundf(feed * 10.0f));
    }

    /* Clean fallback Bauer IIR coefficients (high-shelf unity at HF, crossfeed LP at LF) */
    double fs = (double)d->sample_rate;
    double fc_lo = (double)fcut;
    double G_lo = pow(10.0, -(double)feed / 20.0);
    double x_lo = exp(-2.0 * M_PI * fc_lo / fs);
    d->bs2b_b1_lo = x_lo;
    d->bs2b_a0_lo = G_lo * (1.0 - x_lo);

    double x_hi = exp(-2.0 * M_PI * (fc_lo * (1.0 / G_lo)) / fs);
    double G_hi = 1.0 - 0.5 * G_lo;
    d->bs2b_b1_hi = x_hi;
    d->bs2b_a0_hi = 1.0;
    d->bs2b_a1_hi = -x_hi * (1.0 - G_hi);
}

static LADSPA_Handle xm2_instantiate(const LADSPA_Descriptor *Descriptor, unsigned long SampleRate) {
    (void)Descriptor;
    if (SampleRate < 8000 || SampleRate > 384000) {
        SampleRate = 48000;
    }
    Xm2DspInstance *d = (Xm2DspInstance *)calloc(1, sizeof(Xm2DspInstance));
    if (!d) return NULL;

    d->sample_rate = SampleRate;
    d->shm_fd = -1;
    d->rng_state = 0x12345679U;

    char shm_path[512];
    resolve_shm_path(shm_path, sizeof(shm_path));

    /* Ensure parent directory exists if possible */
    char dir_buf[512];
    snprintf(dir_buf, sizeof(dir_buf), "%s", shm_path);
    char *slash = strrchr(dir_buf, '/');
    if (slash) {
        *slash = '\0';
        mkdir(dir_buf, 0700);
    }

    int fd = open(shm_path, O_RDWR | O_CREAT, 0600);
    if (fd >= 0) {
        struct stat st;
        int need_init = 1;
        if (fstat(fd, &st) == 0 && (size_t)st.st_size >= sizeof(Xm2ShmState)) {
            need_init = 0;
        } else {
            if (ftruncate(fd, (off_t)sizeof(Xm2ShmState)) != 0) {
                close(fd);
                fd = -1;
            }
        }
        if (fd >= 0) {
            void *ptr = mmap(NULL, sizeof(Xm2ShmState), PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
            if (ptr != MAP_FAILED) {
                d->shm = (Xm2ShmState *)ptr;
                d->shm_fd = fd;
                if (need_init || d->shm->magic != XM2_SHM_MAGIC || d->shm->struct_size != sizeof(Xm2ShmState)) {
                    init_default_shm_state(d->shm, (uint32_t)SampleRate);
                } else {
                    __atomic_store_n(&d->shm->engine_sample_rate, (uint32_t)SampleRate, __ATOMIC_RELAXED);
                }
            } else {
                close(fd);
            }
        }
    }

    if (!d->shm) {
        d->shm = (Xm2ShmState *)calloc(1, sizeof(Xm2ShmState));
        d->shm_is_local_fallback = 1;
        init_default_shm_state(d->shm, (uint32_t)SampleRate);
    }

    /* Initialize Upmixer All-pass decorrelators (coprime delays scaled to sample_rate) */
    static const uint32_t ap_delays_48k[4] = {19, 37, 67, 107};
    float sr_scale = (float)SampleRate / 48000.0f;
    for (int i = 0; i < 4; i++) {
        uint32_t del_l = (uint32_t)(ap_delays_48k[i] * sr_scale);
        uint32_t del_r = (uint32_t)((ap_delays_48k[i] + 5 + i * 2) * sr_scale);
        if (del_l < 4) del_l = 4;
        if (del_l > 120) del_l = 120;
        if (del_r < 4) del_r = 4;
        if (del_r > 120) del_r = 120;
        d->ap_l[i].delay = del_l;
        d->ap_l[i].g = 0.52f;
        d->ap_r[i].delay = del_r;
        d->ap_r[i].g = -0.52f;
    }

    /* Lookahead limiter delay: 1.5 ms */
    uint32_t lim_del = (uint32_t)((float)SampleRate * 0.0015f);
    if (lim_del < 16) lim_del = 16;
    if (lim_del >= MAX_LIM_LOOKAHEAD) lim_del = MAX_LIM_LOOKAHEAD - 1;
    d->lim_delay = lim_del;
    for (int i = 0; i < MAX_LIM_LOOKAHEAD; i++) {
        d->lim_gain_q[i] = 1.0f;
    }
    d->lim_env_gain = 1.0f;

    /* Initial state from SHM */
    uint32_t slot = __atomic_load_n(&d->shm->active_param_slot, __ATOMIC_ACQUIRE) & 1U;
    const Xm2DspParams *p = &d->shm->params[slot];
    d->last_param_gen = __atomic_load_n(&d->shm->param_generation, __ATOMIC_ACQUIRE);
    d->last_hrir_gen = __atomic_load_n(&d->shm->hrir_generation, __ATOMIC_ACQUIRE);
    d->active_hrir_bank_cur = (int)(__atomic_load_n(&d->shm->active_hrir_bank, __ATOMIC_ACQUIRE) & 1U);
    d->prev_hrir_bank_cur = d->active_hrir_bank_cur;
    d->hrir_xfade = 1.0f;

    d->eq_active_bank = 0;
    d->eq_xfade = 1.0f;
    d->eq_num_active[0] = p->num_active_biquads;
    if (d->eq_num_active[0] > XM2_MAX_BIQUADS) d->eq_num_active[0] = XM2_MAX_BIQUADS;
    memcpy(d->eq_coeffs[0], p->biquads, sizeof(d->eq_coeffs[0]));
    d->eq_preamp_sm = p->master_preamp_lin;
    d->eq_makeup_sm = p->post_makeup_lin;

    int eng = p->spatial_engine;
    if (eng < 0 || eng > 3) eng = XM2_ENGINE_PARAMETRIC;
    d->eng_w[eng] = 1.0f;
    d->bypass_w = (p->bypass_mode != XM2_BYPASS_OFF) ? 1.0f : 0.0f;
    d->bypass_match_gain_sm = p->bypass_match_gain_lin;

    d->stereo_width_sm = p->stereo_width;
    d->itd_scale_sm = p->itd_scale;
    d->head_shadow_db_sm = p->head_shadow_db;
    d->distance_m_sm = p->distance_m;
    d->room_mix_sm = p->room_enabled ? p->room_mix : 0.0f;
    d->room_size_ms_sm = p->room_size_ms;
    d->room_damping_sm = p->room_damping;
    d->upmix_wet_sm = (p->upmix_mode == XM2_UPMIX_FORCE) ? p->upmix_amount : 0.0f;
    d->upmix_center_sm = p->upmix_center_gain;
    d->upmix_surround_sm = p->upmix_surround_gain;
    d->upmix_rear_delay_sm = p->upmix_rear_delay_ms;
    d->upmix_lfe_gain_sm = p->upmix_lfe_gain;
    for (int c = 0; c < XM2_NUM_IN_CH; c++) {
        d->ch_gain_sm[c] = p->ch_gain_lin[c];
    }

    update_lfe_lowpass(d, p->upmix_lfe_cutoff_hz);

    /* Load authentic libbs2b.so.0 via dlopen if present on system */
    d->bs2b_dl = dlopen("libbs2b.so.0", RTLD_LAZY);
    if (d->bs2b_dl) {
        d->fn_bs2b_open = (void *(*)(void))dlsym(d->bs2b_dl, "bs2b_open");
        d->fn_bs2b_close = (void (*)(void *))dlsym(d->bs2b_dl, "bs2b_close");
        d->fn_bs2b_set_srate = (void (*)(void *, uint32_t))dlsym(d->bs2b_dl, "bs2b_set_srate");
        d->fn_bs2b_set_level_fcut = (void (*)(void *, int))dlsym(d->bs2b_dl, "bs2b_set_level_fcut");
        d->fn_bs2b_set_level_feed = (void (*)(void *, int))dlsym(d->bs2b_dl, "bs2b_set_level_feed");
        d->fn_bs2b_cross_feed_f = (void (*)(void *, float *, int))dlsym(d->bs2b_dl, "bs2b_cross_feed_f");
        if (d->fn_bs2b_open && d->fn_bs2b_close && d->fn_bs2b_set_srate &&
            d->fn_bs2b_set_level_fcut && d->fn_bs2b_set_level_feed && d->fn_bs2b_cross_feed_f) {
            d->bs2b_dp = d->fn_bs2b_open();
            if (d->bs2b_dp) {
                d->fn_bs2b_set_srate(d->bs2b_dp, (uint32_t)SampleRate);
            }
        }
    }
    update_bs2b_coeffs(d, p->bs2b_fcut_hz, p->bs2b_feed_db);

    return (LADSPA_Handle)d;
}

static void xm2_connect_port(LADSPA_Handle Instance, unsigned long Port, LADSPA_Data *DataLocation) {
    Xm2DspInstance *d = (Xm2DspInstance *)Instance;
    if (d && Port < XM2_NUM_PORTS) {
        d->ports[Port] = DataLocation;
    }
}

static void xm2_activate(LADSPA_Handle Instance) {
    Xm2DspInstance *d = (Xm2DspInstance *)Instance;
    if (!d) return;
    if (d->shm) {
        __atomic_store_n(&d->shm->engine_sample_rate, (uint32_t)d->sample_rate, __ATOMIC_RELAXED);
    }
}

static inline float process_allpass(AllpassCell *ap, float x) {
    uint32_t rpos = (ap->pos + 128U - ap->delay) & 127U;
    float d_out = ap->buf[rpos];
    float v = x - ap->g * d_out;
    ap->buf[ap->pos] = flush_denormal_f(v);
    ap->pos = (ap->pos + 1U) & 127U;
    return d_out + ap->g * v;
}

static inline float cubic_true_peak(const float *h, float cur) {
    /* h[0]=y(-3), h[1]=y(-2), h[2]=y(-1), cur=y(0) -> evaluate Catmull-Rom between y(-2) and y(-1) */
    float ym1 = h[0], y0 = h[1], y1 = h[2], y2 = cur;
    float c0 = y0;
    float c1 = 0.5f * (y1 - ym1);
    float c2 = ym1 - 2.5f * y0 + 2.0f * y1 - 0.5f * y2;
    float c3 = -0.5f * ym1 + 1.5f * y0 - 1.5f * y1 + 0.5f * y2;

    float pk = fabsf(y0);
    float p1 = fabsf(y1);
    if (p1 > pk) pk = p1;

    static const float ts[3] = {0.25f, 0.50f, 0.75f};
    for (int i = 0; i < 3; i++) {
        float t = ts[i];
        float v = fabsf(((c3 * t + c2) * t + c1) * t + c0);
        if (v > pk) pk = v;
    }
    return pk;
}

static void xm2_run(LADSPA_Handle Instance, unsigned long SampleCount) {
    Xm2DspInstance *d = (Xm2DspInstance *)Instance;
    if (!d || SampleCount == 0 || !d->ports[8] || !d->ports[9]) return;

    const float *in_ptrs[XM2_NUM_IN_CH];
    for (int c = 0; c < XM2_NUM_IN_CH; c++) {
        in_ptrs[c] = d->ports[c];
    }
    float *out_l = d->ports[8];
    float *out_r = d->ports[9];

    Xm2ShmState *shm = d->shm;
    uint32_t slot = __atomic_load_n(&shm->active_param_slot, __ATOMIC_ACQUIRE) & 1U;
    uint32_t gen  = __atomic_load_n(&shm->param_generation, __ATOMIC_ACQUIRE);
    Xm2DspParams p = shm->params[slot];

    /* Check HRIR bank swap */
    uint32_t hgen = __atomic_load_n(&shm->hrir_generation, __ATOMIC_ACQUIRE);
    if (hgen != d->last_hrir_gen && d->hrir_xfade >= 1.0f) {
        d->last_hrir_gen = hgen;
        int new_bank = (int)(__atomic_load_n(&shm->active_hrir_bank, __ATOMIC_ACQUIRE) & 1U);
        if (new_bank != d->active_hrir_bank_cur) {
            d->prev_hrir_bank_cur = d->active_hrir_bank_cur;
            d->active_hrir_bank_cur = new_bank;
            d->hrir_xfade = 0.0f;
        } else {
            /* Updated same bank? still smooth quickly */
            d->prev_hrir_bank_cur = new_bank;
            d->hrir_xfade = 0.5f;
        }
    }

    /* Check Biquad bank swap (wait until previous fade finishes so no click occurs) */
    if (gen != d->last_param_gen && d->eq_xfade >= 1.0f) {
        d->last_param_gen = gen;
        int next_bank = 1 - d->eq_active_bank;
        int nbq = p.num_active_biquads;
        if (nbq < 0) nbq = 0;
        if (nbq > XM2_MAX_BIQUADS) nbq = XM2_MAX_BIQUADS;
        d->eq_num_active[next_bank] = nbq;
        memcpy(d->eq_coeffs[next_bank], p.biquads, sizeof(d->eq_coeffs[0]));
        /* Pre-seed states from active bank when same filter count, else clean zero start */
        if (nbq == d->eq_num_active[d->eq_active_bank]) {
            memcpy(d->eq_states[next_bank], d->eq_states[d->eq_active_bank], sizeof(d->eq_states[0]));
        } else {
            memset(d->eq_states[next_bank], 0, sizeof(d->eq_states[0]));
        }
        d->eq_active_bank = next_bank;
        d->eq_xfade = 0.0f;
    }

    update_lfe_lowpass(d, p.upmix_lfe_cutoff_hz);
    update_bs2b_coeffs(d, p.bs2b_fcut_hz, p.bs2b_feed_db);

    const float fs = (float)d->sample_rate;
    const float alpha_15ms = 1.0f - expf(-1.0f / (0.015f * fs));
    const float alpha_25ms = 1.0f - expf(-1.0f / (0.025f * fs));
    const float xfade_10ms_step = 1.0f / (0.010f * fs);
    const float xfade_20ms_step = 1.0f / (0.020f * fs);
    const float xfade_15ms_step = 1.0f / (0.015f * fs);
    const float meter_decay = expf(-1.0f / (0.120f * fs));
    const float peak_decay = expf(-1.0f / (0.450f * fs));

    int target_eng = p.spatial_engine;
    if (target_eng < 0 || target_eng > 3) target_eng = XM2_ENGINE_PARAMETRIC;
    float target_bypass_w = (p.bypass_mode != XM2_BYPASS_OFF) ? 1.0f : 0.0f;
    float target_bypass_match = (p.bypass_mode == XM2_BYPASS_LOUDNESS_MATCH)
                                    ? clampf_val(p.bypass_match_gain_lin, 0.1f, 2.5f)
                                    : 1.0f;
    float target_room_mix = p.room_enabled ? clampf_val(p.room_mix, 0.0f, 0.65f) : 0.0f;

    /* Determine Solo/Mute gains */
    float target_ch_gain[XM2_NUM_IN_CH];
    for (int c = 0; c < XM2_NUM_IN_CH; c++) {
        int unmuted = (p.ch_solo_mask != 0)
                          ? ((p.ch_solo_mask & (1 << c)) != 0)
                          : (p.ch_mute[c] == 0);
        target_ch_gain[c] = unmuted ? clampf_val(p.ch_gain_lin[c], 0.0f, 4.0f) : 0.0f;
    }

    const int tel_on = (__atomic_load_n(&shm->telemetry_enabled, __ATOMIC_RELAXED) != 0);
    uint32_t ring_w = __atomic_load_n(&shm->ring_write_idx, __ATOMIC_RELAXED);

    /* HRIR lengths & active bank pointers */
    uint32_t hlen_cur = shm->hrir_length[d->active_hrir_bank_cur];
    if (hlen_cur < 1) hlen_cur = 1;
    if (hlen_cur > XM2_MAX_HRIR_TAPS) hlen_cur = XM2_MAX_HRIR_TAPS;
    uint32_t hlen_prev = shm->hrir_length[d->prev_hrir_bank_cur];
    if (hlen_prev < 1) hlen_prev = 1;
    if (hlen_prev > XM2_MAX_HRIR_TAPS) hlen_prev = XM2_MAX_HRIR_TAPS;

    /* Test signal phase increment */
    int test_mode = p.test_signal_mode;
    int test_ch = p.test_target_channel;
    if (test_ch < 0 || test_ch >= XM2_NUM_IN_CH) test_ch = 0;
    double tone_freq = (test_ch == XM2_CH_LFE) ? 68.0 : 440.0;
    double tone_inc = 2.0 * M_PI * tone_freq / (double)d->sample_rate;
    float test_target_env = (test_mode != XM2_TEST_OFF) ? 1.0f : 0.0f;

    /* Precompute parametric speaker angles & ITD / shadow parameters per block (recalculated smoothly) */
    float lim_ceiling = clampf_val(p.limiter_ceiling_lin, 0.25f, 1.0f);
    float lim_rel_coeff = expf(-1.0f / (clampf_val(p.limiter_release_ms, 10.0f, 500.0f) * 0.001f * fs));
    float lfe_150_a = 1.0f - expf(-2.0f * (float)M_PI * 150.0f / fs);
    float fc_120_hpf_a = expf(-2.0f * (float)M_PI * 120.0f / fs);
    float rear_lp_a = 1.0f - expf(-2.0f * (float)M_PI * 4200.0f / fs);

    for (unsigned long i = 0; i < SampleCount; i++) {
        float ch[XM2_NUM_IN_CH];
        int has_surr_sample = 0;
        for (int c = 0; c < XM2_NUM_IN_CH; c++) {
            float s = in_ptrs[c] ? in_ptrs[c][i] : 0.0f;
            if (!isfinite(s)) s = 0.0f;
            ch[c] = s;
            if (c >= 2 && fabsf(s) > 1.5e-4f) {
                has_surr_sample = 1;
            }
            if (tel_on) {
                float as = fabsf(s);
                d->in_rms_acc[c] = d->in_rms_acc[c] * meter_decay + (s * s) * (1.0f - meter_decay);
                d->in_pk_acc[c] = as > d->in_pk_acc[c] ? as : d->in_pk_acc[c] * peak_decay;
            }
        }

        if (has_surr_sample) {
            d->surround_hold_cnt = (uint32_t)(0.5f * fs);
        } else if (d->surround_hold_cnt > 0) {
            d->surround_hold_cnt--;
        }
        d->discrete_surround_flag = (d->surround_hold_cnt > 0) ? 1U : 0U;

        /* Stage 1: Built-in Speaker Calibration Test Signal Generator */
        d->test_env += (test_target_env - d->test_env) * alpha_15ms;
        if (d->test_env > 1e-4f) {
            float sig = 0.0f;
            if (test_mode == XM2_TEST_TONE) {
                sig = (float)(sin(d->tone_phase) + 0.30 * sin(2.0 * d->tone_phase)) * 0.72f;
                d->tone_phase += tone_inc;
                if (d->tone_phase >= 2.0 * M_PI) d->tone_phase -= 2.0 * M_PI;
            } else {
                /* Paul Kellet 7-pole Pink Noise */
                d->rng_state = d->rng_state * 1664525U + 1013904223U;
                float white = ((float)(int32_t)(d->rng_state) / 2147483648.0f);
                d->pink_b0 = 0.99886f * d->pink_b0 + white * 0.0555179f;
                d->pink_b1 = 0.99332f * d->pink_b1 + white * 0.0750759f;
                d->pink_b2 = 0.96900f * d->pink_b2 + white * 0.1538520f;
                d->pink_b3 = 0.86650f * d->pink_b3 + white * 0.3104856f;
                d->pink_b4 = 0.55000f * d->pink_b4 + white * 0.5329522f;
                d->pink_b5 = -0.7616f * d->pink_b5 - white * 0.0168980f;
                float pink = (d->pink_b0 + d->pink_b1 + d->pink_b2 + d->pink_b3 + d->pink_b4 + d->pink_b5 + d->pink_b6 + white * 0.5362f) * 0.11f;
                d->pink_b6 = white * 0.115926f;
                if (test_ch == XM2_CH_LFE) {
                    d->test_lfe_lp += (pink - d->test_lfe_lp) * lfe_150_a;
                    sig = d->test_lfe_lp * 1.8f;
                } else {
                    sig = pink;
                }
            }
            float t_sig = sig * d->test_env * clampf_val(p.test_gain_lin, 0.01f, 0.9f);
            /* Mix cleanly over attenuated background so user hears exact speaker location */
            for (int c = 0; c < XM2_NUM_IN_CH; c++) {
                ch[c] *= (1.0f - d->test_env);
            }
            ch[test_ch] += t_sig;
        }

        /* Capture pre-DSP stereo reference for Bypass A/B & Pre-FFT spectrum */
        float dry_l = ch[XM2_CH_FL] + 0.70710678f * ch[XM2_CH_FC] + 0.5f * ch[XM2_CH_LFE]
                    + 0.70710678f * ch[XM2_CH_SL] + 0.58f * ch[XM2_CH_RL];
        float dry_r = ch[XM2_CH_FR] + 0.70710678f * ch[XM2_CH_FC] + 0.5f * ch[XM2_CH_LFE]
                    + 0.70710678f * ch[XM2_CH_SR] + 0.58f * ch[XM2_CH_RR];

        /* Smooth continuous parameters */
        d->stereo_width_sm   += (clampf_val(p.stereo_width, 0.0f, 1.8f) - d->stereo_width_sm) * alpha_15ms;
        d->itd_scale_sm      += (clampf_val(p.itd_scale, 0.4f, 1.8f) - d->itd_scale_sm) * alpha_15ms;
        d->head_shadow_db_sm += (clampf_val(p.head_shadow_db, 0.0f, 14.0f) - d->head_shadow_db_sm) * alpha_15ms;
        d->distance_m_sm     += (clampf_val(p.distance_m, 0.4f, 5.0f) - d->distance_m_sm) * alpha_15ms;
        d->room_mix_sm       += (target_room_mix - d->room_mix_sm) * alpha_15ms;
        d->room_size_ms_sm   += (clampf_val(p.room_size_ms, 6.0f, 50.0f) - d->room_size_ms_sm) * alpha_15ms;
        d->room_damping_sm   += (clampf_val(p.room_damping, 0.05f, 0.95f) - d->room_damping_sm) * alpha_15ms;
        d->upmix_center_sm   += (clampf_val(p.upmix_center_gain, 0.0f, 1.5f) - d->upmix_center_sm) * alpha_15ms;
        d->upmix_surround_sm += (clampf_val(p.upmix_surround_gain, 0.0f, 1.5f) - d->upmix_surround_sm) * alpha_15ms;
        d->upmix_rear_delay_sm += (clampf_val(p.upmix_rear_delay_ms, 3.0f, 40.0f) - d->upmix_rear_delay_sm) * alpha_15ms;
        d->upmix_lfe_gain_sm += (clampf_val(p.upmix_lfe_gain, 0.0f, 1.8f) - d->upmix_lfe_gain_sm) * alpha_15ms;
        d->eq_preamp_sm      += (clampf_val(p.master_preamp_lin, 0.01f, 4.0f) - d->eq_preamp_sm) * alpha_15ms;
        d->eq_makeup_sm      += (clampf_val(p.post_makeup_lin, 0.1f, 4.0f) - d->eq_makeup_sm) * alpha_15ms;
        d->bypass_match_gain_sm += (target_bypass_match - d->bypass_match_gain_sm) * alpha_15ms;

        float target_upmix = 0.0f;
        if (p.upmix_mode == XM2_UPMIX_FORCE) {
            target_upmix = clampf_val(p.upmix_amount, 0.0f, 1.0f);
        } else if (p.upmix_mode == XM2_UPMIX_SMART) {
            target_upmix = d->discrete_surround_flag ? 0.0f : clampf_val(p.upmix_amount, 0.0f, 1.0f);
        }
        d->upmix_wet_sm += (target_upmix - d->upmix_wet_sm) * alpha_25ms;

        /* Stage 2: 2.0 -> 7.1 Studio Upmixer */
        if (d->upmix_wet_sm > 1e-4f) {
            float L = ch[XM2_CH_FL];
            float R = ch[XM2_CH_FR];
            float M = 0.5f * (L + R);
            float S = 0.5f * (L - R);

            d->corr_pl  = d->corr_pl  * 0.999f + (L * L) * 0.001f;
            d->corr_pr  = d->corr_pr  * 0.999f + (R * R) * 0.001f;
            d->corr_plr = d->corr_plr * 0.999f + (L * R) * 0.001f;
            float denom = sqrtf(d->corr_pl * d->corr_pr) + 1e-12f;
            float corr = clampf_val(d->corr_plr / denom, 0.0f, 1.0f);

            /* High-pass vocal center above 120 Hz */
            float prev_hpf = d->fc_hpf_state;
            d->fc_hpf_state = flush_denormal_f(M * (1.0f - fc_120_hpf_a) + d->fc_hpf_state * fc_120_hpf_a);
            float fc_hp = M - prev_hpf;
            float up_fc = fc_hp * (0.45f + 0.55f * corr) * d->upmix_center_sm;

            /* Decorrelated Haas surround extraction */
            float side_l = S + 0.28f * L;
            float side_r = -S + 0.28f * R;
            for (int k = 0; k < 4; k++) {
                side_l = process_allpass(&d->ap_l[k], side_l);
                side_r = process_allpass(&d->ap_r[k], side_r);
            }
            d->upmix_lp_l += (side_l - d->upmix_lp_l) * rear_lp_a;
            d->upmix_lp_r += (side_r - d->upmix_lp_r) * rear_lp_a;

            uint32_t haas_mask = MAX_HAAS_BUF - 1U;
            d->haas_buf_l[d->haas_pos] = d->upmix_lp_l;
            d->haas_buf_r[d->haas_pos] = d->upmix_lp_r;
            float haas_s = d->upmix_rear_delay_sm * 0.001f * fs;
            float sl_sig = delay_read_cubic(d->haas_buf_l, haas_mask, d->haas_pos, haas_s) * d->upmix_surround_sm;
            float sr_sig = delay_read_cubic(d->haas_buf_r, haas_mask, d->haas_pos, haas_s) * d->upmix_surround_sm;
            float rl_sig = delay_read_cubic(d->haas_buf_l, haas_mask, d->haas_pos, haas_s + 0.0045f * fs) * d->upmix_surround_sm * 0.78f;
            float rr_sig = delay_read_cubic(d->haas_buf_r, haas_mask, d->haas_pos, haas_s + 0.0045f * fs) * d->upmix_surround_sm * 0.78f;
            d->haas_pos = (d->haas_pos + 1U) & haas_mask;

            /* 4th-order Linkwitz-Riley LFE */
            double x_lfe = (double)M;
            double y_a = d->lfe_lp_b0 * x_lfe + d->lfe_z1a;
            d->lfe_z1a = flush_denormal_d(d->lfe_lp_b1 * x_lfe - d->lfe_lp_a1 * y_a + d->lfe_z2a);
            d->lfe_z2a = flush_denormal_d(d->lfe_lp_b2 * x_lfe - d->lfe_lp_a2 * y_a);
            double y_b = d->lfe_lp_b0 * y_a + d->lfe_z1b;
            d->lfe_z1b = flush_denormal_d(d->lfe_lp_b1 * y_a - d->lfe_lp_a1 * y_b + d->lfe_z2b);
            d->lfe_z2b = flush_denormal_d(d->lfe_lp_b2 * y_a - d->lfe_lp_a2 * y_b);
            float up_lfe = (float)y_b * d->upmix_lfe_gain_sm;

            float w = d->upmix_wet_sm;
            float front_trim = 1.0f - 0.32f * w * clampf_val(d->upmix_center_sm, 0.0f, 1.0f);
            ch[XM2_CH_FL]  = L * front_trim;
            ch[XM2_CH_FR]  = R * front_trim;
            ch[XM2_CH_FC]  = ch[XM2_CH_FC]  * (1.0f - w) + up_fc  * w;
            ch[XM2_CH_LFE] = ch[XM2_CH_LFE] * (1.0f - w) + up_lfe * w;
            ch[XM2_CH_RL]  = ch[XM2_CH_RL]  * (1.0f - w) + rl_sig * w;
            ch[XM2_CH_RR]  = ch[XM2_CH_RR]  * (1.0f - w) + rr_sig * w;
            ch[XM2_CH_SL]  = ch[XM2_CH_SL]  * (1.0f - w) + sl_sig * w;
            ch[XM2_CH_SR]  = ch[XM2_CH_SR]  * (1.0f - w) + sr_sig * w;
        }

        /* Stage 3: Per-Channel Trim / Mute / Solo */
        for (int c = 0; c < XM2_NUM_IN_CH; c++) {
            d->ch_gain_sm[c] += (target_ch_gain[c] - d->ch_gain_sm[c]) * alpha_15ms;
            ch[c] *= d->ch_gain_sm[c];
        }

        /* Update Engine Crossfade Weights */
        for (int e = 0; e < 4; e++) {
            float tgt = (e == target_eng) ? 1.0f : 0.0f;
            if (d->eng_w[e] < tgt) {
                d->eng_w[e] += xfade_20ms_step;
                if (d->eng_w[e] > tgt) d->eng_w[e] = tgt;
            } else if (d->eng_w[e] > tgt) {
                d->eng_w[e] -= xfade_20ms_step;
                if (d->eng_w[e] < tgt) d->eng_w[e] = tgt;
            }
        }
        /* Normalize engine weights */
        float w_sum = d->eng_w[0] + d->eng_w[1] + d->eng_w[2] + d->eng_w[3];
        if (w_sum > 1e-6f && fabsf(w_sum - 1.0f) > 1e-4f) {
            float inv = 1.0f / w_sum;
            for (int e = 0; e < 4; e++) d->eng_w[e] *= inv;
        }

        /* Stage 4: Spatial Engines */
        float sp_l = 0.0f, sp_r = 0.0f;

        /* Common ITU 7.1->2.0 downmix needed for Engine 0 or Engine 1 */
        float dm_l = 0.0f, dm_r = 0.0f;
        if (d->eng_w[0] > 1e-4f || d->eng_w[1] > 1e-4f) {
            dm_l = ch[XM2_CH_FL] + 0.70710678f * ch[XM2_CH_FC] + 0.5f * ch[XM2_CH_LFE]
                 + 0.70710678f * ch[XM2_CH_SL] + 0.58f * ch[XM2_CH_RL];
            dm_r = ch[XM2_CH_FR] + 0.70710678f * ch[XM2_CH_FC] + 0.5f * ch[XM2_CH_LFE]
                 + 0.70710678f * ch[XM2_CH_SR] + 0.58f * ch[XM2_CH_RR];
        }

        /* Engine 0: Direct 2.0 + Mid/Side Width */
        if (d->eng_w[0] > 1e-4f) {
            float m = 0.5f * (dm_l + dm_r);
            float s = 0.5f * (dm_l - dm_r) * d->stereo_width_sm;
            sp_l += d->eng_w[0] * (m + s);
            sp_r += d->eng_w[0] * (m - s);
        }

        /* Engine 1: Authentic Bauer BS2B Crossfeed */
        if (d->eng_w[1] > 1e-4f) {
            if (d->bs2b_dp && d->fn_bs2b_cross_feed_f) {
                float pair[2] = {dm_l, dm_r};
                d->fn_bs2b_cross_feed_f(d->bs2b_dp, pair, 1);
                sp_l += d->eng_w[1] * pair[0] * 1.12f;
                sp_r += d->eng_w[1] * pair[1] * 1.12f;
            } else {
                double xl = (double)dm_l;
                double xr = (double)dm_r;
                double lo_l = d->bs2b_a0_lo * xl + d->bs2b_b1_lo * d->bs2b_lo_l;
                double lo_r = d->bs2b_a0_lo * xr + d->bs2b_b1_lo * d->bs2b_lo_r;
                d->bs2b_lo_l = flush_denormal_d(lo_l);
                d->bs2b_lo_r = flush_denormal_d(lo_r);

                double hi_l = d->bs2b_a0_hi * xl + d->bs2b_a1_hi * d->bs2b_hi_x_l + d->bs2b_b1_hi * d->bs2b_hi_l;
                double hi_r = d->bs2b_a0_hi * xr + d->bs2b_a1_hi * d->bs2b_hi_x_r + d->bs2b_b1_hi * d->bs2b_hi_r;
                d->bs2b_hi_x_l = xl;
                d->bs2b_hi_x_r = xr;
                d->bs2b_hi_l = flush_denormal_d(hi_l);
                d->bs2b_hi_r = flush_denormal_d(hi_r);

                sp_l += d->eng_w[1] * (float)(hi_l + lo_r);
                sp_r += d->eng_w[1] * (float)(hi_r + lo_l);
            }
        }

        /* Push to ITD delay buffer regardless so transition into Engine 2 is seamless */
        uint32_t itd_mask = MAX_ITD_BUF - 1U;
        for (int c = 0; c < XM2_NUM_IN_CH; c++) {
            d->itd_delay_buf[c][d->itd_pos] = ch[c];
        }

        /* Engine 2: Parametric 3D Binaural (Woodworth ITD + ILD + Head Shadow + Pinna) */
        if (d->eng_w[2] > 1e-4f) {
            float w_rad = d->stereo_width_sm;
            float base_az[XM2_NUM_IN_CH] = {
                0.52359878f * clampf_val(w_rad, 0.2f, 1.5f),   /* FL: +30 deg * width */
                -0.52359878f * clampf_val(w_rad, 0.2f, 1.5f),  /* FR: -30 deg * width */
                0.0f,                                          /* FC: 0 deg */
                0.0f,                                          /* LFE: 0 deg */
                2.53072742f,                                   /* RL: +145 deg */
                -2.53072742f,                                  /* RR: -145 deg */
                1.74532925f * clampf_val(0.85f + 0.15f * w_rad, 0.7f, 1.2f), /* SL: +100 deg */
                -1.74532925f * clampf_val(0.85f + 0.15f * w_rad, 0.7f, 1.2f) /* SR: -100 deg */
            };
            float spk_gain[XM2_NUM_IN_CH] = {0.82f, 0.82f, 0.62f, 0.50f, 0.68f, 0.68f, 0.75f, 0.75f};
            float r_over_c = (0.0875f * d->itd_scale_sm) / 343.0f;
            float shadow_coeff = 1.0f - expf(-2.0f * (float)M_PI * 1850.0f / fs);
            float dist_atten = 1.18f / (0.75f + 0.14f * d->distance_m_sm);

            float p3_l = 0.0f, p3_r = 0.0f;
            for (int c = 0; c < XM2_NUM_IN_CH; c++) {
                if (c == XM2_CH_LFE) {
                    /* LFE stays phase-coherent & low-passed */
                    d->param_lfe_lp_l += (ch[c] - d->param_lfe_lp_l) * lfe_150_a;
                    float lfe_s = d->param_lfe_lp_l * spk_gain[c];
                    p3_l += lfe_s;
                    p3_r += lfe_s;
                    continue;
                }
                float az = base_az[c];
                float abs_az = fabsf(az);
                float sin_az = sinf(abs_az);
                /* Woodworth ITD: spherical head wrap */
                float wrapped_ang = (abs_az <= (float)(M_PI * 0.5)) ? abs_az : ((float)M_PI - abs_az);
                float itd_sec = r_over_c * (sin_az + wrapped_ang);
                float base_del = 4.0f;
                float del_l = base_del + ((az < 0.0f) ? itd_sec * fs : 0.0f);
                float del_r = base_del + ((az > 0.0f) ? itd_sec * fs : 0.0f);

                float sig_l = delay_read_cubic(d->itd_delay_buf[c], itd_mask, d->itd_pos, del_l);
                float sig_r = delay_read_cubic(d->itd_delay_buf[c], itd_mask, d->itd_pos, del_r);

                /* Contralateral Head Shadow high-shelf attenuation */
                float contra_db = d->head_shadow_db_sm * (0.35f + 0.65f * sin_az);
                float contra_hf_gain = db_to_lin_f(-contra_db);
                float contra_ild = db_to_lin_f(-0.62f * contra_db);

                d->head_shadow_lp[c][0] = flush_denormal_f(d->head_shadow_lp[c][0] + (sig_l - d->head_shadow_lp[c][0]) * shadow_coeff);
                d->head_shadow_lp[c][1] = flush_denormal_f(d->head_shadow_lp[c][1] + (sig_r - d->head_shadow_lp[c][1]) * shadow_coeff);

                if (az > 0.05f) {
                    /* Speaker on Left: right ear is contralateral */
                    float hf_r = sig_r - d->head_shadow_lp[c][1];
                    sig_r = (d->head_shadow_lp[c][1] + hf_r * contra_hf_gain) * contra_ild;
                } else if (az < -0.05f) {
                    /* Speaker on Right: left ear is contralateral */
                    float hf_l = sig_l - d->head_shadow_lp[c][0];
                    sig_l = (d->head_shadow_lp[c][0] + hf_l * contra_hf_gain) * contra_ild;
                }

                /* Rear/Side Pinna high-frequency attenuation cue (RL, RR, SL, SR) */
                if (c >= XM2_CH_RL && c <= XM2_CH_RR) {
                    int ri = (c - XM2_CH_RL) * 2;
                    d->rear_pinna_lp[ri]     = flush_denormal_f(d->rear_pinna_lp[ri]     + (sig_l - d->rear_pinna_lp[ri]) * rear_lp_a);
                    d->rear_pinna_lp[ri + 1] = flush_denormal_f(d->rear_pinna_lp[ri + 1] + (sig_r - d->rear_pinna_lp[ri + 1]) * rear_lp_a);
                    sig_l = d->rear_pinna_lp[ri] * 0.65f + sig_l * 0.35f;
                    sig_r = d->rear_pinna_lp[ri + 1] * 0.65f + sig_r * 0.35f;
                }

                p3_l += sig_l * spk_gain[c] * dist_atten;
                p3_r += sig_r * spk_gain[c] * dist_atten;
            }
            sp_l += d->eng_w[2] * p3_l;
            sp_r += d->eng_w[2] * p3_r;
        }
        d->itd_pos = (d->itd_pos + 1U) & itd_mask;

        /* Update HRIR mirrored circular history even when not in Engine 3 for instant transition */
        uint32_t max_hlen = hlen_cur > hlen_prev ? hlen_cur : hlen_prev;
        for (int c = 0; c < XM2_NUM_IN_CH; c++) {
            if (c == XM2_CH_LFE) continue;
            float val = ch[c];
            d->hrir_hist[c][d->hrir_pos] = val;
            d->hrir_hist[c][d->hrir_pos + XM2_MAX_HRIR_TAPS] = val;
            d->hrir_ch_energy[c] = d->hrir_ch_energy[c] * 0.998f + (val * val);
        }

        /* Engine 3: True 16-channel SOFA / HeSuVi HRIR Convolution */
        if (d->eng_w[3] > 1e-4f) {
            if (d->hrir_xfade < 1.0f) {
                d->hrir_xfade += xfade_20ms_step;
                if (d->hrir_xfade > 1.0f) d->hrir_xfade = 1.0f;
            }
            int b_cur = d->active_hrir_bank_cur;
            int b_prv = d->prev_hrir_bank_cur;
            float xw = d->hrir_xfade;

            /* Read position in mirrored buffer: newest sample is at hrir_pos + XM2_MAX_HRIR_TAPS,
               walking backwards from newest to oldest corresponds to forward taps[0..len-1]! */
            float conv_l = 0.0f, conv_r = 0.0f;
            float conv_prev_l = 0.0f, conv_prev_r = 0.0f;
            const uint32_t start_idx = d->hrir_pos + XM2_MAX_HRIR_TAPS;

            for (int c = 0; c < XM2_NUM_IN_CH; c++) {
                if (c == XM2_CH_LFE) {
                    d->hrir_lfe_lp_l += (ch[XM2_CH_LFE] - d->hrir_lfe_lp_l) * lfe_150_a;
                    float lfe_out = d->hrir_lfe_lp_l * 0.50f;
                    conv_l += lfe_out;
                    conv_r += lfe_out;
                    conv_prev_l += lfe_out;
                    conv_prev_r += lfe_out;
                    continue;
                }
                if (d->hrir_ch_energy[c] < 1e-11f) continue;

                const float * restrict x_rev = &d->hrir_hist[c][start_idx];
                const float * restrict hl = shm->hrir_taps[b_cur][c][0];
                const float * restrict hr = shm->hrir_taps[b_cur][c][1];
                float acc_l = 0.0f, acc_r = 0.0f;
                for (uint32_t k = 0; k < hlen_cur; k++) {
                    float xk = x_rev[-(int32_t)k];
                    acc_l += xk * hl[k];
                    acc_r += xk * hr[k];
                }
                conv_l += acc_l;
                conv_r += acc_r;

                if (xw < 0.9999f) {
                    const float * restrict hl_p = shm->hrir_taps[b_prv][c][0];
                    const float * restrict hr_p = shm->hrir_taps[b_prv][c][1];
                    float p_acc_l = 0.0f, p_acc_r = 0.0f;
                    for (uint32_t k = 0; k < hlen_prev; k++) {
                        float xk = x_rev[-(int32_t)k];
                        p_acc_l += xk * hl_p[k];
                        p_acc_r += xk * hr_p[k];
                    }
                    conv_prev_l += p_acc_l;
                    conv_prev_r += p_acc_r;
                }
            }

            if (xw < 0.9999f) {
                conv_l = conv_prev_l * (1.0f - xw) + conv_l * xw;
                conv_r = conv_prev_r * (1.0f - xw) + conv_r * xw;
            }
            sp_l += d->eng_w[3] * conv_l;
            sp_r += d->eng_w[3] * conv_r;
        }
        (void)max_hlen;
        d->hrir_pos++;
        if (d->hrir_pos >= XM2_MAX_HRIR_TAPS) d->hrir_pos = 0;

        /* Early Reflections Room Simulator */
        uint32_t room_mask = MAX_ROOM_BUF - 1U;
        d->room_buf_l[d->room_pos] = sp_l;
        d->room_buf_r[d->room_pos] = sp_r;
        if (d->room_mix_sm > 1e-4f) {
            static const float tap_ratios[6] = {0.37f, 0.53f, 0.67f, 0.81f, 0.91f, 1.00f};
            static const float tap_gains[6]  = {0.42f, -0.34f, 0.28f, -0.22f, 0.17f, -0.13f};
            float base_s = d->room_size_ms_sm * 0.001f * fs;
            float refl_l = 0.0f, refl_r = 0.0f;
            for (int t = 0; t < 6; t++) {
                float dt_l = base_s * tap_ratios[t];
                float dt_r = base_s * (tap_ratios[t] + 0.045f);
                float rl = d->room_buf_l[(d->room_pos - (uint32_t)dt_l) & room_mask];
                float rr = d->room_buf_r[(d->room_pos - (uint32_t)dt_r) & room_mask];
                if (t & 1) {
                    /* Cross-lateral reflections */
                    refl_l += rr * tap_gains[t];
                    refl_r += rl * tap_gains[t];
                } else {
                    refl_l += rl * tap_gains[t];
                    refl_r += rr * tap_gains[t];
                }
            }
            float damp_a = clampf_val(1.0f - d->room_damping_sm * 0.82f, 0.08f, 0.95f);
            d->room_damp_l = flush_denormal_f(d->room_damp_l + (refl_l - d->room_damp_l) * damp_a);
            d->room_damp_r = flush_denormal_f(d->room_damp_r + (refl_r - d->room_damp_r) * damp_a);
            float rm = d->room_mix_sm;
            sp_l = sp_l * (1.0f - 0.15f * rm) + d->room_damp_l * rm;
            sp_r = sp_r * (1.0f - 0.15f * rm) + d->room_damp_r * rm;
        }
        d->room_pos = (d->room_pos + 1U) & room_mask;

        /* Stage 5: Preamp + 64-bit Double-Precision Biquad EQ Bank (Dual-Bank Crossfade) */
        double eq_in_l = (double)(sp_l * d->eq_preamp_sm);
        double eq_in_r = (double)(sp_r * d->eq_preamp_sm);

        int b_act = d->eq_active_bank;
        double y_act_l = eq_in_l, y_act_r = eq_in_r;
        int n_act = d->eq_num_active[b_act];
        for (int b = 0; b < n_act; b++) {
            const Xm2BiquadCoeffs *c = &d->eq_coeffs[b_act][b];
            if (!c->enabled) continue;
            BiquadState *st = &d->eq_states[b_act][b];
            double xl = y_act_l, xr = y_act_r;
            double yl = c->b0 * xl + st->z1_l;
            st->z1_l = flush_denormal_d(c->b1 * xl - c->a1 * yl + st->z2_l);
            st->z2_l = flush_denormal_d(c->b2 * xl - c->a2 * yl);
            y_act_l = yl;

            double yr = c->b0 * xr + st->z1_r;
            st->z1_r = flush_denormal_d(c->b1 * xr - c->a1 * yr + st->z2_r);
            st->z2_r = flush_denormal_d(c->b2 * xr - c->a2 * yr);
            y_act_r = yr;
        }

        double eq_out_l = y_act_l;
        double eq_out_r = y_act_r;
        if (d->eq_xfade < 1.0f) {
            int b_old = 1 - b_act;
            double y_old_l = eq_in_l, y_old_r = eq_in_r;
            int n_old = d->eq_num_active[b_old];
            for (int b = 0; b < n_old; b++) {
                const Xm2BiquadCoeffs *c = &d->eq_coeffs[b_old][b];
                if (!c->enabled) continue;
                BiquadState *st = &d->eq_states[b_old][b];
                double xl = y_old_l, xr = y_old_r;
                double yl = c->b0 * xl + st->z1_l;
                st->z1_l = flush_denormal_d(c->b1 * xl - c->a1 * yl + st->z2_l);
                st->z2_l = flush_denormal_d(c->b2 * xl - c->a2 * yl);
                y_old_l = yl;

                double yr = c->b0 * xr + st->z1_r;
                st->z1_r = flush_denormal_d(c->b1 * xr - c->a1 * yr + st->z2_r);
                st->z2_r = flush_denormal_d(c->b2 * xr - c->a2 * yr);
                y_old_r = yr;
            }
            d->eq_xfade += xfade_10ms_step;
            if (d->eq_xfade > 1.0f) d->eq_xfade = 1.0f;
            double w_eq = (double)d->eq_xfade;
            eq_out_l = y_old_l * (1.0 - w_eq) + y_act_l * w_eq;
            eq_out_r = y_old_r * (1.0 - w_eq) + y_act_r * w_eq;
        }

        float wet_l = (float)eq_out_l * d->eq_makeup_sm;
        float wet_r = (float)eq_out_r * d->eq_makeup_sm;

        /* Stage 6: A/B Bypass Crossfader */
        if (d->bypass_w < target_bypass_w) {
            d->bypass_w += xfade_15ms_step;
            if (d->bypass_w > target_bypass_w) d->bypass_w = target_bypass_w;
        } else if (d->bypass_w > target_bypass_w) {
            d->bypass_w -= xfade_15ms_step;
            if (d->bypass_w < target_bypass_w) d->bypass_w = target_bypass_w;
        }
        float dry_matched_l = dry_l * d->bypass_match_gain_sm;
        float dry_matched_r = dry_r * d->bypass_match_gain_sm;
        float pre_lim_l = wet_l * (1.0f - d->bypass_w) + dry_matched_l * d->bypass_w;
        float pre_lim_r = wet_r * (1.0f - d->bypass_w) + dry_matched_r * d->bypass_w;

        /* Stage 7: Lookahead 4x True-Peak Brickwall Limiter */
        float tp_l = cubic_true_peak(d->lim_prev_l, pre_lim_l);
        float tp_r = cubic_true_peak(d->lim_prev_r, pre_lim_r);
        d->lim_prev_l[0] = d->lim_prev_l[1]; d->lim_prev_l[1] = d->lim_prev_l[2]; d->lim_prev_l[2] = pre_lim_l;
        d->lim_prev_r[0] = d->lim_prev_r[1]; d->lim_prev_r[1] = d->lim_prev_r[2]; d->lim_prev_r[2] = pre_lim_r;
        float tp_max = tp_l > tp_r ? tp_l : tp_r;

        float fin_l = pre_lim_l;
        float fin_r = pre_lim_r;
        float cur_gr_db = 0.0f;

        if (p.limiter_enabled) {
            float req_g = (tp_max > lim_ceiling) ? (lim_ceiling / (tp_max + 1e-12f)) : 1.0f;
            d->lim_buf_l[d->lim_pos] = pre_lim_l;
            d->lim_buf_r[d->lim_pos] = pre_lim_r;
            d->lim_gain_q[d->lim_pos] = req_g;

            /* Lookahead window minimum */
            float min_g = 1.0f;
            for (uint32_t k = 0; k < d->lim_delay; k++) {
                uint32_t idx = (d->lim_pos + MAX_LIM_LOOKAHEAD - k) % MAX_LIM_LOOKAHEAD;
                if (d->lim_gain_q[idx] < min_g) min_g = d->lim_gain_q[idx];
            }

            if (min_g < d->lim_env_gain) {
                /* Fast attack across lookahead */
                d->lim_env_gain += (min_g - d->lim_env_gain) * 0.25f;
                if (d->lim_env_gain > min_g && min_g < 1.0f) {
                    /* Ensure delayed peak won't exceed ceiling */
                }
            } else {
                d->lim_env_gain = d->lim_env_gain * lim_rel_coeff + min_g * (1.0f - lim_rel_coeff);
            }

            uint32_t read_pos = (d->lim_pos + MAX_LIM_LOOKAHEAD - d->lim_delay) % MAX_LIM_LOOKAHEAD;
            float dl = d->lim_buf_l[read_pos];
            float dr = d->lim_buf_r[read_pos];
            /* Strict brickwall guard on delayed output */
            float out_pk = fabsf(dl) > fabsf(dr) ? fabsf(dl) : fabsf(dr);
            float applied_g = d->lim_env_gain;
            if (out_pk * applied_g > lim_ceiling) {
                applied_g = lim_ceiling / (out_pk + 1e-12f);
                d->lim_env_gain = applied_g;
            }
            fin_l = dl * applied_g;
            fin_r = dr * applied_g;
            d->lim_pos = (d->lim_pos + 1U) % MAX_LIM_LOOKAHEAD;

            if (applied_g < 0.9999f) {
                cur_gr_db = 20.0f * log10f(applied_g + 1e-9f);
            }
        } else if (tp_max > 1.0f) {
            __atomic_fetch_add(&shm->xrun_or_clip_count, 1U, __ATOMIC_RELAXED);
        }

        if (!isfinite(fin_l)) fin_l = 0.0f;
        if (!isfinite(fin_r)) fin_r = 0.0f;
        out_l[i] = fin_l;
        out_r[i] = fin_r;

        /* Stage 8: Zero-Cost-When-Disabled Telemetry & Ringbuffer */
        if (tel_on) {
            uint32_t ridx = ring_w & (XM2_RING_SIZE - 1U);
            shm->pre_ring_l[ridx] = dry_l;
            shm->pre_ring_r[ridx] = dry_r;
            shm->post_ring_l[ridx] = fin_l;
            shm->post_ring_r[ridx] = fin_r;
            ring_w++;

            float al = fabsf(fin_l), ar = fabsf(fin_r);
            d->out_rms_acc_l = d->out_rms_acc_l * meter_decay + (fin_l * fin_l) * (1.0f - meter_decay);
            d->out_rms_acc_r = d->out_rms_acc_r * meter_decay + (fin_r * fin_r) * (1.0f - meter_decay);
            d->out_pk_acc_l = al > d->out_pk_acc_l ? al : d->out_pk_acc_l * peak_decay;
            d->out_pk_acc_r = ar > d->out_pk_acc_r ? ar : d->out_pk_acc_r * peak_decay;
            d->out_tp_acc_l = tp_l > d->out_tp_acc_l ? tp_l : d->out_tp_acc_l * peak_decay;
            d->out_tp_acc_r = tp_r > d->out_tp_acc_r ? tp_r : d->out_tp_acc_r * peak_decay;
            d->lim_gr_db_sm = (cur_gr_db < d->lim_gr_db_sm)
                                  ? cur_gr_db
                                  : (d->lim_gr_db_sm * 0.999f + cur_gr_db * 0.001f);
        }
    }

    __atomic_store_n(&shm->discrete_surround_detected, d->discrete_surround_flag, __ATOMIC_RELAXED);
    __atomic_fetch_add(&shm->heartbeat_counter, 1U, __ATOMIC_RELAXED);

    if (tel_on) {
        __atomic_store_n(&shm->ring_write_idx, ring_w, __ATOMIC_RELEASE);
        for (int c = 0; c < XM2_NUM_IN_CH; c++) {
            shm->in_ch_rms[c] = sqrtf(d->in_rms_acc[c]);
            shm->in_ch_peak[c] = d->in_pk_acc[c];
        }
        shm->out_rms_l = sqrtf(d->out_rms_acc_l);
        shm->out_rms_r = sqrtf(d->out_rms_acc_r);
        shm->out_peak_l = d->out_pk_acc_l;
        shm->out_peak_r = d->out_pk_acc_r;
        shm->out_true_peak_l = d->out_tp_acc_l;
        shm->out_true_peak_r = d->out_tp_acc_r;
        shm->limiter_gr_db = d->lim_gr_db_sm;
    }
}

static void xm2_deactivate(LADSPA_Handle Instance) {
    (void)Instance;
}

static void xm2_cleanup(LADSPA_Handle Instance) {
    Xm2DspInstance *d = (Xm2DspInstance *)Instance;
    if (!d) return;
    if (d->bs2b_dp && d->fn_bs2b_close) {
        d->fn_bs2b_close(d->bs2b_dp);
        d->bs2b_dp = NULL;
    }
    if (d->bs2b_dl) {
        dlclose(d->bs2b_dl);
        d->bs2b_dl = NULL;
    }
    if (d->shm) {
        if (d->shm_is_local_fallback) {
            free(d->shm);
        } else {
            munmap(d->shm, sizeof(Xm2ShmState));
        }
    }
    if (d->shm_fd >= 0) {
        close(d->shm_fd);
    }
    free(d);
}

static const LADSPA_PortDescriptor g_port_descriptors[XM2_NUM_PORTS] = {
    LADSPA_PORT_INPUT | LADSPA_PORT_AUDIO,
    LADSPA_PORT_INPUT | LADSPA_PORT_AUDIO,
    LADSPA_PORT_INPUT | LADSPA_PORT_AUDIO,
    LADSPA_PORT_INPUT | LADSPA_PORT_AUDIO,
    LADSPA_PORT_INPUT | LADSPA_PORT_AUDIO,
    LADSPA_PORT_INPUT | LADSPA_PORT_AUDIO,
    LADSPA_PORT_INPUT | LADSPA_PORT_AUDIO,
    LADSPA_PORT_INPUT | LADSPA_PORT_AUDIO,
    LADSPA_PORT_OUTPUT | LADSPA_PORT_AUDIO,
    LADSPA_PORT_OUTPUT | LADSPA_PORT_AUDIO
};

static const char *const g_port_names[XM2_NUM_PORTS] = {
    "In_FL", "In_FR", "In_FC", "In_LFE", "In_RL", "In_RR", "In_SL", "In_SR",
    "Out_L", "Out_R"
};

static const LADSPA_PortRangeHint g_port_hints[XM2_NUM_PORTS] = {
    {0, 0.0f, 0.0f}, {0, 0.0f, 0.0f}, {0, 0.0f, 0.0f}, {0, 0.0f, 0.0f},
    {0, 0.0f, 0.0f}, {0, 0.0f, 0.0f}, {0, 0.0f, 0.0f}, {0, 0.0f, 0.0f},
    {0, 0.0f, 0.0f}, {0, 0.0f, 0.0f}
};

static const LADSPA_Descriptor g_xm2_descriptor = {
    .UniqueID = 0x584D3201UL,
    .Label = "xm2_spatial_master",
    .Properties = LADSPA_PROPERTY_HARD_RT_CAPABLE,
    .Name = "XM2 Spatial Studio 7.1 Binaural & Mastering DSP",
    .Maker = "XM2 Spatial Studio",
    .Copyright = "MIT",
    .PortCount = XM2_NUM_PORTS,
    .PortDescriptors = g_port_descriptors,
    .PortNames = g_port_names,
    .PortRangeHints = g_port_hints,
    .ImplementationData = NULL,
    .instantiate = xm2_instantiate,
    .connect_port = xm2_connect_port,
    .activate = xm2_activate,
    .run = xm2_run,
    .run_adding = NULL,
    .set_run_adding_gain = NULL,
    .deactivate = xm2_deactivate,
    .cleanup = xm2_cleanup
};

const LADSPA_Descriptor *ladspa_descriptor(unsigned long Index) {
    if (Index == 0) {
        return &g_xm2_descriptor;
    }
    return NULL;
}

uint32_t xm2_shm_sizeof(void) {
    return (uint32_t)sizeof(Xm2ShmState);
}
