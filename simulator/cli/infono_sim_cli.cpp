// Offline host for the Infono firmware core.
//
// Processes WAV files through the real firmware and writes the twelve individual
// driver signals, the stereo monitoring downmix and a telemetry log. Useful for
// manufacturers, regression listening tests and CI on machines without audio hardware.
//
//   infono_sim_cli --env mic.wav --music song.wav --out outdir [--seconds 10]
//                  [--rate 48000] [--set MUS_PITCH_ENABLE=1 --set MUS_PITCH_SEMITONES=5 ...]
//                  [--tone env:440:0.1] [--tone music:1000:0.1] [--list-params]
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

#include "infono/infono.h"

struct Audio { std::vector<float> l, r; int rate = 0; };

static bool read_wav(const char* path, Audio* a) {
  FILE* f = std::fopen(path, "rb");
  if (!f) return false;
  std::vector<uint8_t> d;
  uint8_t buf[65536]; size_t n;
  while ((n = std::fread(buf, 1, sizeof buf, f)) > 0) d.insert(d.end(), buf, buf + n);
  std::fclose(f);
  if (d.size() < 44 || std::memcmp(d.data(), "RIFF", 4) || std::memcmp(d.data() + 8, "WAVE", 4)) return false;
  int fmt = 0, ch = 0, bits = 0; size_t pos = 12;
  while (pos + 8 <= d.size()) {
    uint32_t sz; std::memcpy(&sz, &d[pos + 4], 4);
    if (!std::memcmp(&d[pos], "fmt ", 4)) {
      uint16_t f16; std::memcpy(&f16, &d[pos + 8], 2); fmt = f16;
      std::memcpy(&f16, &d[pos + 10], 2); ch = f16;
      uint32_t r; std::memcpy(&r, &d[pos + 12], 4); a->rate = (int)r;
      std::memcpy(&f16, &d[pos + 22], 2); bits = f16;
      if (fmt == 0xFFFE && sz >= 26) { std::memcpy(&f16, &d[pos + 32], 2); fmt = f16; }
    } else if (!std::memcmp(&d[pos], "data", 4)) {
      size_t frames = sz / (ch * bits / 8);
      a->l.resize(frames); a->r.resize(frames);
      const uint8_t* p = &d[pos + 8];
      for (size_t i = 0; i < frames && pos + 8 + (i + 1) * ch * bits / 8 <= d.size(); ++i) {
        for (int c = 0; c < ch && c < 2; ++c) {
          float v = 0; const uint8_t* s = p + (i * ch + c) * bits / 8;
          if (fmt == 3 && bits == 32) std::memcpy(&v, s, 4);
          else if (bits == 16) { int16_t x; std::memcpy(&x, s, 2); v = x / 32768.f; }
          else if (bits == 24) { int32_t x = (s[0] << 8 | s[1] << 16 | s[2] << 24) >> 8; v = x / 8388608.f; }
          else if (bits == 32) { int32_t x; std::memcpy(&x, s, 4); v = x / 2147483648.f; }
          (c == 0 ? a->l : a->r)[i] = v;
        }
        if (ch == 1) a->r[i] = a->l[i];
      }
      return true;
    }
    pos += 8 + sz + (sz & 1);
  }
  return false;
}

static void write_wav(const std::string& path, const std::vector<float>& l, const std::vector<float>* r, int rate) {
  FILE* f = std::fopen(path.c_str(), "wb");
  if (!f) { std::fprintf(stderr, "cannot write %s\n", path.c_str()); return; }
  uint16_t ch = r ? 2 : 1; uint32_t frames = (uint32_t)l.size(), data = frames * ch * 4, riff = 36 + data;
  uint16_t fmt = 3, bits = 32, align = ch * 4; uint32_t sr = rate, brate = rate * align, sz16 = 16;
  std::fwrite("RIFF", 1, 4, f); std::fwrite(&riff, 4, 1, f); std::fwrite("WAVEfmt ", 1, 8, f); std::fwrite(&sz16, 4, 1, f);
  std::fwrite(&fmt, 2, 1, f); std::fwrite(&ch, 2, 1, f); std::fwrite(&sr, 4, 1, f); std::fwrite(&brate, 4, 1, f);
  std::fwrite(&align, 2, 1, f); std::fwrite(&bits, 2, 1, f); std::fwrite("data", 1, 4, f); std::fwrite(&data, 4, 1, f);
  for (uint32_t i = 0; i < frames; ++i) { std::fwrite(&l[i], 4, 1, f); if (r) std::fwrite(&(*r)[i], 4, 1, f); }
  std::fclose(f);
}

static int find_param(const std::string& name) {
  for (unsigned i = 0; i < infono_param_count(); ++i) if (name == infono_param_info_at(i)->name) return infono_param_info_at(i)->id;
  return -1;
}

static const char* kDriverNames[12] = {"env_L_low", "env_L_mid", "env_L_high", "env_R_low", "env_R_mid", "env_R_high",
                                       "mus_L_low", "mus_L_mid", "mus_L_high", "mus_R_low", "mus_R_mid", "mus_R_high"};

int main(int argc, char** argv) {
  std::string envPath, musPath, outDir = "infono-out";
  double seconds = -1; int rate = 48000;
  std::vector<std::pair<std::string, float>> sets;
  struct Tone { bool env; float f, a; }; std::vector<Tone> tones;
  for (int i = 1; i < argc; ++i) {
    std::string a = argv[i];
    auto next = [&]() -> std::string { if (i + 1 >= argc) { std::fprintf(stderr, "missing value for %s\n", a.c_str()); std::exit(2); } return argv[++i]; };
    if (a == "--env") envPath = next();
    else if (a == "--music") musPath = next();
    else if (a == "--out") outDir = next();
    else if (a == "--seconds") seconds = std::atof(next().c_str());
    else if (a == "--rate") rate = std::atoi(next().c_str());
    else if (a == "--set") { std::string s = next(); auto eq = s.find('='); if (eq != std::string::npos) sets.push_back({s.substr(0, eq), (float)std::atof(s.c_str() + eq + 1)}); }
    else if (a == "--tone") { std::string s = next(); Tone t{}; char which[16] = {0}; if (std::sscanf(s.c_str(), "%15[^:]:%f:%f", which, &t.f, &t.a) == 3) { t.env = std::string(which) == "env"; tones.push_back(t); } }
    else if (a == "--list-params") {
      for (unsigned k = 0; k < infono_param_count(); ++k) { auto p = infono_param_info_at(k); std::printf("0x%04X %-28s %8g..%-8g default %g %s\n", p->id, p->name, p->min, p->max, p->def, p->unit); }
      return 0;
    } else { std::fprintf(stderr, "unknown argument %s (see header of infono_sim_cli.cpp)\n", a.c_str()); return 2; }
  }
  Audio env, mus;
  if (!envPath.empty() && !read_wav(envPath.c_str(), &env)) { std::fprintf(stderr, "cannot read %s\n", envPath.c_str()); return 1; }
  if (!musPath.empty() && !read_wav(musPath.c_str(), &mus)) { std::fprintf(stderr, "cannot read %s\n", musPath.c_str()); return 1; }
  if (env.rate) rate = env.rate; else if (mus.rate) rate = mus.rate;
  if (env.rate && mus.rate && env.rate != mus.rate) { std::fprintf(stderr, "env and music sample rates differ (%d vs %d); resample first\n", env.rate, mus.rate); return 1; }
  size_t frames = std::max(env.l.size(), mus.l.size());
  if (seconds > 0) frames = (size_t)(seconds * rate);
  if (!frames) frames = (size_t)(5.0 * rate);

  std::vector<uint8_t> mem(infono_instance_size() + 64);
  void* aligned = (void*)(((uintptr_t)mem.data() + 63) & ~(uintptr_t)63);
  infono_instance* in = infono_create(aligned, infono_instance_size(), nullptr, (float)rate);
  if (!in) { std::fprintf(stderr, "unsupported sample rate %d\n", rate); return 1; }
  infono_param_set(in, (uint16_t)find_param("MON_GAIN"), 0);
  for (auto& s : sets) {
    int id = find_param(s.first);
    if (id < 0) { std::fprintf(stderr, "unknown parameter %s (use --list-params)\n", s.first.c_str()); return 2; }
    int st = infono_param_set(in, (uint16_t)id, s.second);
    if (st == 1) std::fprintf(stderr, "note: %s clamped to %g\n", s.first.c_str(), infono_param_get(in, (uint16_t)id));
  }

  const unsigned B = 256;
  std::vector<std::vector<float>> drv(12, std::vector<float>(frames));
  std::vector<float> monL(frames), monR(frames), eL(B), eR(B), mL(B), mR(B);
  std::string tlog = outDir + "/telemetry.csv";
  std::string mk = "mkdir -p '" + outDir + "'";
  if (std::system(mk.c_str()) != 0) { std::fprintf(stderr, "cannot create %s\n", outDir.c_str()); return 1; }
  FILE* tf = std::fopen(tlog.c_str(), "w");
  if (tf) {
    std::fprintf(tf, "time_s,env_in_rms,env_out_rms,mus_in_rms,mus_out_rms,env_gate_gain,env_comp_gr_db,mus_comp_gr_db,mon_peak_l,mon_peak_r,master_gr_db,latency_ms");
    for (int d = 0; d < 12; ++d) std::fprintf(tf, ",%s_rms", kDriverNames[d]);
    std::fprintf(tf, "\n");
  }
  auto t0 = std::chrono::steady_clock::now();
  unsigned lastSeq = 0;
  for (size_t pos = 0; pos < frames; pos += B) {
    unsigned n = (unsigned)std::min<size_t>(B, frames - pos);
    for (unsigned i = 0; i < n; ++i) {
      size_t t = pos + i;
      eL[i] = t < env.l.size() ? env.l[t] : 0.f; eR[i] = t < env.r.size() ? env.r[t] : 0.f;
      mL[i] = t < mus.l.size() ? mus.l[t] : 0.f; mR[i] = t < mus.r.size() ? mus.r[t] : 0.f;
      for (auto& tn : tones) {
        float v = tn.a * (float)std::sin(2 * M_PI * tn.f * (double)t / rate);
        if (tn.env) { eL[i] += v; eR[i] += v; } else { mL[i] += v; mR[i] += v; }
      }
    }
    float* dp[12]; for (int d = 0; d < 12; ++d) dp[d] = drv[d].data() + pos;
    infono_process(in, eL.data(), eR.data(), mL.data(), mR.data(), monL.data() + pos, monR.data() + pos, dp, n);
    infono_tick(in, (unsigned)((pos + n) * 1000 / rate));
    infono_telemetry t;
    if (tf && infono_get_telemetry(in, &t) && t.seq != lastSeq) {
      lastSeq = t.seq;
      std::fprintf(tf, "%.3f,%.6g,%.6g,%.6g,%.6g,%.4g,%.3g,%.3g,%.6g,%.6g,%.3g,%.3g", (double)(pos + n) / rate, t.ch[0].in_rms, t.ch[0].out_rms,
                   t.ch[1].in_rms, t.ch[1].out_rms, t.ch[0].gate_gain, t.ch[0].comp_gr_db, t.ch[1].comp_gr_db, t.mon_peak[0], t.mon_peak[1],
                   t.master_gr_db, t.latency_ms);
      for (int d = 0; d < 12; ++d) std::fprintf(tf, ",%.6g", t.drv[d].rms);
      std::fprintf(tf, "\n");
    }
  }
  double sec = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
  if (tf) std::fclose(tf);
  for (int d = 0; d < 12; ++d) write_wav(outDir + "/driver_" + std::to_string(d) + "_" + kDriverNames[d] + ".wav", drv[d], nullptr, rate);
  write_wav(outDir + "/monitor_stereo_downmix.wav", monL, &monR, rate);
  std::printf("Processed %.2f s of audio at %d Hz in %.3f s (%.1fx real time) with firmware %s\n", (double)frames / rate, rate, sec,
              ((double)frames / rate) / sec, infono_version());
  std::printf("Wrote 12 driver WAVs, monitor_stereo_downmix.wav and telemetry.csv to %s\n", outDir.c_str());
  std::printf("Note: the stereo downmix is a monitoring aid; it does not reproduce the acoustics of twelve physical drivers.\n");
  return 0;
}
