#include "engine.hpp"

namespace infono {

static const float kSilence[INFONO_MAX_BLOCK] = {0};

void Engine::init(float sampleRate, const ParamStore& initial) {
  fs = sampleRate;
  p = initial;
  for (int c = 0; c < kChannels; ++c) {
    ChannelStrip& s = ch[c];
    s.inGain.init(fs, 20.f, 1.f);
    s.volume.init(fs, 25.f, 0.f);
    s.panL.init(fs, 25.f, 1.f);
    s.panR.init(fs, 25.f, 1.f);
    s.gate.init(fs);
    s.hpf.reset(); s.lpf.reset(); s.hpfOn = s.lpfOn = s.eqOn = false;
    s.eq.init(fs);
    s.pitch.init(fs);
    s.comp.init(fs);
    s.reverb.init(fs);
    s.limiter.init(fs, 60.f);
    s.limiterOn = true;
    s.xo[0].d.sections = 0; s.xo[1].d.sections = 0;
    s.inPk = s.inSs = s.outPk = s.outSs = s.compGr = 0; s.gateMin = 1; s.nAcc = 0;
  }
  for (int d = 0; d < kDriverCount; ++d) drv[d].init(fs);
  bg.init(fs);
  bgGain.init(fs, 30.f, 0.f);
  monGain.init(fs, 30.f, 0.f);
  envMon.init(fs, 30.f, 0.f);
  emergency.init(fs, 3.f, 1.f);
  startupRamp = 0.f;
  startupInc = 1.f / fs;  // one second fade-in after start
  master.init(fs, 80.f);
  fbTimer = 0; fbTrip = 0;
  for (int t = 0; t < INFONO_TAP_SLOTS; ++t) { taps[t].source = (u32)t; taps[t].w = 0; fw_zero(taps[t].buf, sizeof(taps[t].buf)); }
  taps[0].source = INFONO_TAP_ENV_OUT; taps[1].source = INFONO_TAP_MUS_OUT;
  taps[2].source = INFONO_TAP_MON_L; taps[3].source = INFONO_TAP_MON_R;
  fw_zero(telem, sizeof(telem)); telemSeq = 0;
  blocks = accFrames = 0; monPk[0] = monPk[1] = monSs[0] = monSs[1] = bgSs = 0;
  xrunUnder = xrunOver = 0;
  dirty = DIRTY_ALL;
  refresh();
  // Snap gains so the first block starts from the configured state (startup ramp still applies).
  for (int c = 0; c < kChannels; ++c) { ch[c].inGain.snap(); ch[c].volume.snap(); ch[c].panL.snap(); ch[c].panR.snap(); }
  for (int d = 0; d < kDriverCount; ++d) drv[d].gain.snap();
  bgGain.snap(); monGain.snap(); envMon.snap(); emergency.snap();
}

void Engine::apply(u16 index, float value) {
  if (index >= P_COUNT) return;
  p.v[index] = value;
  switch (kParams[index].group) {
    case PG_ENV: dirty |= DIRTY_CH0; break;
    case PG_MUS: dirty |= DIRTY_CH1; break;
    case PG_XO_ENV: dirty |= DIRTY_XO0; break;
    case PG_XO_MUS: dirty |= DIRTY_XO1; break;
    case PG_DRV: dirty |= DIRTY_DRV; break;
    default: dirty |= DIRTY_GLOBAL | DIRTY_CH0 | DIRTY_CH1; break;  // safety & conversation affect channels
  }
}

void Engine::configure_channel(int c) {
  ChannelStrip& s = ch[c];
  auto P = [&](int envIdx) { return p.get(ch_param(c, envIdx)); };
  auto B = [&](int envIdx) { return p.getb(ch_param(c, envIdx)); };
  s.inGain.set((float)db_to_lin(P(P_ENV_INPUT_GAIN)));
  s.gate.configure(B(P_ENV_GATE_ENABLE), P(P_ENV_GATE_THRESHOLD), P(P_ENV_GATE_ATTACK), P(P_ENV_GATE_HOLD), P(P_ENV_GATE_RELEASE));
  bool h = B(P_ENV_HPF_ENABLE), l = B(P_ENV_LPF_ENABLE);
  if (h) { if (!s.hpfOn) s.hpf.reset(); s.hpf.set(BiquadCoeffs::highpass(P(P_ENV_HPF_FREQ), 0.70710678, fs)); }
  if (l) { if (!s.lpfOn) s.lpf.reset(); s.lpf.set(BiquadCoeffs::lowpass(P(P_ENV_LPF_FREQ), 0.70710678, fs)); }
  s.hpfOn = h; s.lpfOn = l;
  bool eqOn = B(P_ENV_EQ_ENABLE);
  if (eqOn) {
    float g[kEqBands];
    for (int b = 0; b < kEqBands; ++b) g[b] = P(P_ENV_EQ_GAIN_31 + b);
    if (!s.eqOn) s.eq.reset();
    s.eq.configure(g);
  }
  s.eqOn = eqOn;
  s.pitch.configure(B(P_ENV_PITCH_ENABLE), P(P_ENV_PITCH_SEMITONES), p.geti(ch_param(c, P_ENV_PITCH_MODE)) == 1);
  s.comp.configure(B(P_ENV_COMP_ENABLE), P(P_ENV_COMP_THRESHOLD), P(P_ENV_COMP_RATIO), P(P_ENV_COMP_ATTACK),
                   P(P_ENV_COMP_RELEASE), P(P_ENV_COMP_MAKEUP));
  s.reverb.configure(B(P_ENV_REVERB_ENABLE), P(P_ENV_REVERB_ROOM), P(P_ENV_REVERB_DECAY), P(P_ENV_REVERB_MIX));
  float gl = 1, gr = 1;
  if (B(P_ENV_PAN_ENABLE)) balance_gains(P(P_ENV_PAN_BALANCE), &gl, &gr);
  s.panL.set(gl); s.panR.set(gr);
  // Volume, mute, safety cap and conversation mode.
  float vol = P(P_ENV_VOLUME);
  float cap = p.get(c == 0 ? P_SAFE_MAX_ENV_VOLUME : P_SAFE_MAX_MUS_VOLUME);
  if (vol > cap) vol = cap;
  float g = B(P_ENV_MUTE) ? 0.f : volume_to_gain(vol);
  if (p.getb(P_CONVERSATION_MODE)) g *= (c == 0) ? 1.41f : 0.1f;
  s.volume.set(g);
  s.limiterOn = B(P_ENV_LIMIT_ENABLE);
  float ceil = P(P_ENV_LIMIT_CEILING);
  if (c == 0 && p.getb(P_SAFE_SUDDEN_SOUND)) { ceil = fw_min(ceil, -12.f); s.limiterOn = true; }
  s.limiter.set_ceiling_db(ceil);
}

void Engine::configure_xover(int c) {
  XoverDesign d = XoverDesign::make(p.get(xo_param(c, P_XO_ENV_LOW_FREQ)), p.get(xo_param(c, P_XO_ENV_HIGH_FREQ)),
                                    p.geti(xo_param(c, P_XO_ENV_SLOPE)), p.getb(xo_param(c, P_XO_ENV_PHASE_COMP)), fs);
  ch[c].xo[0].configure(d);
  ch[c].xo[1].configure(d);
}

void Engine::configure_drivers() {
  bool anySolo = false;
  for (int d = 0; d < kDriverCount; ++d) anySolo |= p.getb(drv_param(d, P_DRV0_ENV_L_LOW_SOLO));
  for (int d = 0; d < kDriverCount; ++d) {
    DriverConfig c;
    c.gainDb = p.get(drv_param(d, P_DRV0_ENV_L_LOW_GAIN));
    c.delayUs = p.get(drv_param(d, P_DRV0_ENV_L_LOW_DELAY));
    c.invert = p.getb(drv_param(d, P_DRV0_ENV_L_LOW_POLARITY));
    c.mute = p.getb(drv_param(d, P_DRV0_ENV_L_LOW_MUTE));
    c.solo = p.getb(drv_param(d, P_DRV0_ENV_L_LOW_SOLO));
    c.phaseFreq = p.get(drv_param(d, P_DRV0_ENV_L_LOW_PHASE_FREQ));
    c.limitDb = p.get(drv_param(d, P_DRV0_ENV_L_LOW_LIMIT));
    drv[d].configure(c, anySolo, fs);
  }
}

void Engine::configure_global() {
  bg.configure(p.geti(P_BG_TYPE));
  bgGain.set(p.getb(P_BG_ENABLE) ? volume_to_gain(p.get(P_BG_VOLUME)) * 0.25f : 0.f);
  monGain.set((float)db_to_lin(p.get(P_MON_GAIN)));
  emergency.set(p.getb(P_MON_EMERGENCY_MUTE) ? 0.f : 1.f);
  master.set_ceiling_db(p.get(P_MON_LIMIT_CEILING));
}

void Engine::refresh() {
  u32 d = dirty;
  dirty = 0;
  if (d & DIRTY_CH0) configure_channel(0);
  if (d & DIRTY_CH1) configure_channel(1);
  if (d & DIRTY_XO0) configure_xover(0);
  if (d & DIRTY_XO1) configure_xover(1);
  if (d & DIRTY_DRV) configure_drivers();
  if (d & DIRTY_GLOBAL) configure_global();
}

void Engine::tap_write(u32 source, const float* x, u32 n) {
  for (int t = 0; t < INFONO_TAP_SLOTS; ++t) {
    if (taps[t].source != source) continue;
    u32 w = taps[t].w;
    for (u32 i = 0; i < n; ++i) taps[t].buf[(w + i) & (INFONO_TAP_SIZE - 1)] = x[i];
    atomic_store_rel(const_cast<u32*>(&taps[t].w), w + n);
  }
}

u32 Engine::read_tap(u32 slot, float* out, u32 n) const {
  if (slot >= INFONO_TAP_SLOTS) return 0;
  if (n > INFONO_TAP_SIZE) n = INFONO_TAP_SIZE;
  u32 w = atomic_load_acq(&taps[slot].w);
  for (u32 i = 0; i < n; ++i) out[i] = taps[slot].buf[(w - n + i) & (INFONO_TAP_SIZE - 1)];
  return n;
}

static inline void accumulate(const float* l, const float* r, u32 n, float* pk, float* ss) {
  for (u32 i = 0; i < n; ++i) {
    float a = fw_absf(l[i]), b = fw_absf(r[i]);
    float m = a > b ? a : b;
    if (m > *pk) *pk = m;
    *ss += 0.5f * (l[i] * l[i] + r[i] * r[i]);
  }
}

void Engine::process_chunk(const float* in[4], float* monL, float* monR, float* const* drivers, u32 off, u32 n) {
  const int bgRoute = p.geti(P_BG_ROUTE) == 1 ? 0 : 1;   // 0 = music channel, 1 = environmental channel
  for (int c = 0; c < kChannels; ++c) {
    ChannelStrip& s = ch[c];
    float* L = work[c][0];
    float* R = work[c][1];
    const float* inL = in[c * 2] ? in[c * 2] + off : kSilence;
    const float* inR = in[c * 2 + 1] ? in[c * 2 + 1] + off : inL;
    for (u32 i = 0; i < n; ++i) {
      float g = s.inGain.tick();
      float a = inL[i], b = inR[i];
      if (!fw_isfinite(a)) a = 0.f;   // never let a corrupt host buffer poison filter state
      if (!fw_isfinite(b)) b = 0.f;
      L[i] = a * g; R[i] = b * g;
    }
    if (bgRoute == c) {
      float g0 = bgGain.value;
      // generate into tmp then mix with per-sample smoothing
      if (g0 > 1e-6f || bgGain.target > 0.f) {
        float bl[INFONO_MAX_BLOCK], br[INFONO_MAX_BLOCK];
        for (u32 i = 0; i < n; ++i) bl[i] = br[i] = 0.f;
        bg.process(bl, br, n, 1.f);
        for (u32 i = 0; i < n; ++i) { float g = bgGain.tick(); L[i] += bl[i] * g; R[i] += br[i] * g; bgSs += 0.5f * g * g * (bl[i] * bl[i] + br[i] * br[i]); }
      } else bgGain.snap();
    }
    accumulate(L, R, n, &s.inPk, &s.inSs);
    tap_write(c == 0 ? INFONO_TAP_ENV_IN : INFONO_TAP_MUS_IN, L, n);
    s.gate.process(L, R, n);
    if (s.gate.gain < s.gateMin) s.gateMin = s.gate.gain;
    if (s.hpfOn) s.hpf.process(L, R, n);
    if (s.lpfOn) s.lpf.process(L, R, n);
    if (s.eqOn) s.eq.process(L, R, n);
    tap_write(c == 0 ? INFONO_TAP_ENV_PRE_PITCH : INFONO_TAP_MUS_PRE_PITCH, L, n);
    s.pitch.process(L, R, n);
    tap_write(c == 0 ? INFONO_TAP_ENV_POST_PITCH : INFONO_TAP_MUS_POST_PITCH, L, n);
    s.comp.process(L, R, n);
    if (s.comp.minGrBlock < s.compGr) s.compGr = s.comp.minGrBlock;
    s.reverb.process(L, R, n);
    for (u32 i = 0; i < n; ++i) {
      float v = s.volume.tick();
      L[i] *= v * s.panL.tick();
      R[i] *= v * s.panR.tick();
    }
    if (s.limiterOn) s.limiter.process_stereo(L, R, n);
    accumulate(L, R, n, &s.outPk, &s.outSs);
    tap_write(c == 0 ? INFONO_TAP_ENV_OUT : INFONO_TAP_MUS_OUT, L, n);
    s.nAcc += n;
    // Crossover into the six drivers of this channel.
    for (int side = 0; side < 2; ++side) {
      s.xo[side].process(side ? R : L, drv[driver_index(c, side, BAND_LOW)].buf, drv[driver_index(c, side, BAND_MID)].buf,
                         drv[driver_index(c, side, BAND_HIGH)].buf, tmp, n);
    }
  }
  for (int d = 0; d < kDriverCount; ++d) {
    drv[d].process(n);
    tap_write(INFONO_TAP_DRIVER_0 + d, drv[d].buf, n);
    if (drivers && drivers[d]) fw_copy(drivers[d] + off, drv[d].buf, n * sizeof(float));
  }

  // Feedback protection: sustained, loud, tonal microphone input while live monitoring.
  {
    const ChannelStrip& e = ch[0];
    float frames = (float)(e.nAcc ? e.nAcc : 1);
    float rms = fw_sqrtf(e.inSs / frames);
    float crest = rms > 1e-6f ? e.inPk / rms : 10.f;
    bool live = p.getb(P_MON_LIVE_MIC);
    float dt = (float)n / fs;
    if (fbTrip > 0) fbTrip -= dt;
    if (live && p.getb(P_SAFE_FEEDBACK_PROTECT) && rms > 0.25f && crest < 2.0f) {
      fbTimer += dt;
      if (fbTimer > 0.3f) { fbTrip = 3.f; fbTimer = 0; }
    } else fbTimer = 0;
    envMon.set(live ? (fbTrip > 0 ? 0.03f : 1.f) : 0.f);
  }

  // Stereo monitoring downmix (left drivers -> left ear, right drivers -> right ear).
  float* outL = monL ? monL + off : work[0][0];
  float* outR = monR ? monR + off : work[0][1];
  for (u32 i = 0; i < n; ++i) {
    float em = envMon.tick();
    float l = (drv[0].buf[i] + drv[1].buf[i] + drv[2].buf[i]) * em + drv[6].buf[i] + drv[7].buf[i] + drv[8].buf[i];
    float r = (drv[3].buf[i] + drv[4].buf[i] + drv[5].buf[i]) * em + drv[9].buf[i] + drv[10].buf[i] + drv[11].buf[i];
    if (startupRamp < 1.f) { startupRamp += startupInc; if (startupRamp > 1.f) startupRamp = 1.f; }
    float g = monGain.tick() * emergency.tick() * startupRamp * startupRamp;
    outL[i] = l * g; outR[i] = r * g;
  }
  master.process_stereo(outL, outR, n);
  if (emergency.target == 0.f && emergency.value < 1e-3f) {
    for (u32 i = 0; i < n; ++i) { outL[i] = 0; outR[i] = 0; }
  }
  for (u32 i = 0; i < n; ++i) {
    float a = fw_absf(outL[i]), b = fw_absf(outR[i]);
    if (a > monPk[0]) monPk[0] = a;
    if (b > monPk[1]) monPk[1] = b;
    monSs[0] += outL[i] * outL[i]; monSs[1] += outR[i] * outR[i];
  }
  tap_write(INFONO_TAP_MON_L, outL, n);
  tap_write(INFONO_TAP_MON_R, outR, n);
  accFrames += n;
}

void Engine::process(const float* envL, const float* envR, const float* musL, const float* musR,
                     float* monL, float* monR, float* const* drivers, u32 frames) {
  refresh();
  const float* in[4] = {envL, envR, musL, musR};
  u32 off = 0;
  while (off < frames) {
    u32 n = frames - off;
    if (n > INFONO_MAX_BLOCK) n = INFONO_MAX_BLOCK;
    process_chunk(in, monL, monR, drivers, off, n);
    off += n;
  }
  ++blocks;
  if (accFrames >= (u32)(fs * 0.02f)) publish_telemetry();   // ~50 Hz
}

void Engine::publish_telemetry() {
  u32 seq = telemSeq + 1;
  infono_telemetry& t = telem[seq & 1];
  t.seq = seq;
  t.blocks = blocks;
  t.sample_rate = fs;
  t.block_size = INFONO_MAX_BLOCK;
  for (int c = 0; c < kChannels; ++c) {
    ChannelStrip& s = ch[c];
    float nn = (float)(s.nAcc ? s.nAcc : 1);
    infono_channel_telemetry& o = t.ch[c];
    o.in_peak = s.inPk; o.in_rms = fw_sqrtf(s.inSs / nn);
    o.out_peak = s.outPk; o.out_rms = fw_sqrtf(s.outSs / nn);
    o.gate_gain = s.gate.on ? s.gateMin : 1.f;
    o.gate_open = s.gate.open ? 1.f : 0.f;
    o.comp_gr_db = s.compGr;
    o.limiter_gr_db = s.limiter.take_gr_db();
    o.pitch_ratio = s.pitch.wet.target > 0.5f ? s.pitch.ratio : 1.f;
    o.effective_gain = s.volume.target;
    s.inPk = s.inSs = s.outPk = s.outSs = 0; s.compGr = 0; s.gateMin = 1; s.nAcc = 0;
  }
  for (int d = 0; d < kDriverCount; ++d) {
    Driver& v = drv[d];
    infono_driver_telemetry& o = t.drv[d];
    o.peak = v.meter.peak;
    o.rms = v.meter.samples ? fw_sqrtf(v.meter.sumSq / (float)v.meter.samples) : 0.f;
    o.peak_hold = v.meter.peakHold;
    v.meter.peakHold *= 0.97f;
    o.gain_db = v.cfg.gainDb;
    o.clip_count = v.meter.clips;
    bool audible = v.gain.target != 0.f;
    o.flags = (v.cfg.mute ? 1u : 0u) | (v.cfg.solo ? 2u : 0u) | (audible ? 4u : 0u) | (v.cfg.invert ? 8u : 0u);
    v.meter.peak = 0; v.meter.sumSq = 0; v.meter.samples = 0;
  }
  float nn = (float)(accFrames ? accFrames : 1);
  for (int s = 0; s < 2; ++s) { t.mon_peak[s] = monPk[s]; t.mon_rms[s] = fw_sqrtf(monSs[s] / nn); monPk[s] = monSs[s] = 0; }
  t.master_gr_db = master.take_gr_db();
  t.master_limited_samples = master.limitedSamples;
  t.flags = (p.getb(P_MON_EMERGENCY_MUTE) ? 1u : 0u) | (fbTrip > 0 ? 2u : 0u) | (startupRamp < 1.f ? 4u : 0u) |
            (p.getb(P_MON_LIVE_MIC) ? 8u : 0u) | (p.getb(P_ANC_ENABLE) ? 16u : 0u) | (p.getb(P_CONVERSATION_MODE) ? 32u : 0u);
  // Conceptual ANC model: residual of the leakage path after an anti-noise path with
  // a gain mismatch and a processing delay. |1 - m e^{-j w tau}|, floored at -depth.
  {
    static const float kF[3] = {100.f, 500.f, 2000.f};
    double m = db_to_lin(-p.get(P_ANC_MODEL_MISMATCH));
    double tau = p.get(P_ANC_MODEL_DELAY) * 1e-6;
    float depth = p.get(P_ANC_MODEL_DEPTH);
    bool on = p.getb(P_ANC_ENABLE);
    for (int k = 0; k < 3; ++k) {
      double s, c; fw_sincos(-kTwoPi * kF[k] * tau, &s, &c);
      double re = 1.0 - m * c, im = -m * s;
      float a = (float)lin_to_db(fw_sqrt(re * re + im * im));
      if (a < -depth) a = -depth;
      if (a > 0.f) a = 0.f;                 // the model never claims amplification is "cancellation"
      t.anc_model_atten_db[k] = on ? a : 0.f;
    }
    float passive = (float)db_to_lin(-p.get(P_ANC_MODEL_PASSIVE));
    t.anc_residual_rms = t.ch[0].in_rms * passive * (float)db_to_lin(t.anc_model_atten_db[1]);
  }
  t.bg_rms = fw_sqrtf(bgSs / nn); bgSs = 0;
  float lat = fw_max(ch[0].pitch.latency_ms(), ch[1].pitch.latency_ms());
  float maxDelay = 0;
  for (int d = 0; d < kDriverCount; ++d) maxDelay = fw_max(maxDelay, drv[d].delaySamples);
  t.latency_ms = lat + 1000.f * maxDelay / fs;
  for (int c = 0; c < kChannels; ++c) {
    t.xo_freq[c][0] = p.get(xo_param(c, P_XO_ENV_LOW_FREQ));
    t.xo_freq[c][1] = p.get(xo_param(c, P_XO_ENV_HIGH_FREQ));
  }
  t.xrun_underruns = xrunUnder; t.xrun_overruns = xrunOver;
  accFrames = 0;
  atomic_store_rel(const_cast<u32*>(&telemSeq), seq);
}

bool Engine::read_telemetry(infono_telemetry* out) const {
  for (int attempt = 0; attempt < 4; ++attempt) {
    u32 s = atomic_load_acq(&telemSeq);
    fw_copy(out, &telem[s & 1], sizeof(infono_telemetry));
    if (atomic_load_acq(&telemSeq) == s) return s != 0;   // writer did not lap us
  }
  return false;
}

}  // namespace infono
