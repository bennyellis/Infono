// Native firmware test runner.
//  * Runs the shared measurement suite (infono_selftest) — the same code the
//    simulator dashboard runs in WebAssembly.
//  * Adds host-only checks: real-time performance and block-size independence.
// Writes a JSON report (argv[1], default test-results.json) and exits non-zero on failure.
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <algorithm>
#include <string>
#include <vector>

#include "infono/infono.h"

struct Row { std::string name, unit; float measured, lo, hi; bool pass; };

static void* aligned_block(size_t n) {
  void* p = nullptr;
#if defined(_MSC_VER)
  p = _aligned_malloc(n, 64);
#else
  if (posix_memalign(&p, 64, n) != 0) p = nullptr;
#endif
  return p;
}

static float param_id(const char* name, unsigned short* id) {
  for (unsigned i = 0; i < infono_param_count(); ++i)
    if (std::strcmp(infono_param_info_at(i)->name, name) == 0) { *id = infono_param_info_at(i)->id; return 1; }
  return 0;
}

static void set(infono_instance* in, const char* name, float v) {
  unsigned short id; if (param_id(name, &id)) infono_param_set(in, id, v);
}

int main(int argc, char** argv) {
  const char* report = argc > 1 ? argv[1] : "test-results.json";
  size_t sz = infono_instance_size();
  void* mem = aligned_block(sz);
  std::vector<Row> rows;

  auto t0 = std::chrono::steady_clock::now();
  infono_test_result res[128];
  unsigned n = infono_selftest(mem, sz, res, 128);
  double suiteSec = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
  for (unsigned i = 0; i < n; ++i)
    rows.push_back({res[i].name, res[i].unit, res[i].measured, res[i].lo, res[i].hi, res[i].passed != 0});

  // Real-time performance: every effect on both channels, 48 kHz, 128-frame blocks.
  {
    infono_instance* in = infono_create(mem, sz, nullptr, 48000.f);
    const char* chans[2] = {"ENV", "MUS"};
    for (const char* c : chans) {
      char b[64];
      const char* on[] = {"EQ_ENABLE", "PITCH_ENABLE", "REVERB_ENABLE", "COMP_ENABLE", "GATE_ENABLE", "PAN_ENABLE", "HPF_ENABLE", "LPF_ENABLE"};
      for (const char* e : on) { std::snprintf(b, sizeof b, "%s_%s", c, e); set(in, b, 1); }
      std::snprintf(b, sizeof b, "%s_PITCH_SEMITONES", c); set(in, b, 5);
      for (const char* g : {"EQ_GAIN_31", "EQ_GAIN_250", "EQ_GAIN_2K", "EQ_GAIN_8K"}) { std::snprintf(b, sizeof b, "%s_%s", c, g); set(in, b, 3); }
    }
    set(in, "BG_ENABLE", 1);
    const unsigned B = 128, blocks = 48000 * 10 / B;  // 10 s of audio
    std::vector<float> x(B), y(B), mL(B), mR(B), drv(12 * B);
    float* dp[12]; for (int d = 0; d < 12; ++d) dp[d] = drv.data() + d * B;
    unsigned seed = 1;
    auto s0 = std::chrono::steady_clock::now();
    std::vector<double> times; times.reserve(blocks);
    for (unsigned k = 0; k < blocks; ++k) {
      for (unsigned i = 0; i < B; ++i) { seed = seed * 1664525u + 1013904223u; x[i] = ((int)seed) * 2.3e-10f; y[i] = x[i] * 0.7f; }
      auto b0 = std::chrono::steady_clock::now();
      infono_process(in, x.data(), y.data(), y.data(), x.data(), mL.data(), mR.data(), dp, B);
      double bt = std::chrono::duration<double>(std::chrono::steady_clock::now() - b0).count();
      times.push_back(bt);
    }
    double sec = std::chrono::duration<double>(std::chrono::steady_clock::now() - s0).count();
    double load = 100.0 * sec / 10.0;
    rows.push_back({"Host CPU load, all effects, 48 kHz (this machine, not the headphone chipset)", "%", (float)load, 0, 25, load < 25});
    double budget = B / 48000.0;
    std::sort(times.begin(), times.end());
    double p999 = times[(size_t)(times.size() * 0.999)];
    rows.push_back({"99.9th-percentile 128-frame block time vs real-time budget (2.67 ms)", "%", (float)(100 * p999 / budget), 0, 50,
                    p999 < 0.5 * budget});
  }

  // Block-size independence: the same signal processed in 1..256-frame blocks gives identical output.
  {
    const unsigned N = 4800;
    std::vector<float> in(N), outA(N), outB(N), scratch(N);
    for (unsigned i = 0; i < N; ++i) in[i] = std::sin(2 * 3.14159265 * 440 * i / 48000.0) * 0.3f;
    auto run = [&](unsigned blk, std::vector<float>& out) {
      infono_instance* x = infono_create(mem, sz, nullptr, 48000.f);
      set(x, "MUS_EQ_ENABLE", 1); set(x, "MUS_EQ_GAIN_1K", 6); set(x, "MUS_COMP_ENABLE", 1);
      for (unsigned p = 0; p < N; p += blk) {
        unsigned n = std::min(blk, N - p);
        infono_process(x, nullptr, nullptr, in.data() + p, in.data() + p, out.data() + p, scratch.data() + p, nullptr, n);
      }
    };
    run(256, outA); run(37, outB);
    double maxd = 0; for (unsigned i = 0; i < N; ++i) maxd = std::max(maxd, (double)std::fabs(outA[i] - outB[i]));
    rows.push_back({"Buffer-size change (256 vs 37 frames): max output difference", "abs", (float)maxd, 0, 1e-6f, maxd <= 1e-6});
  }

  int failed = 0;
  std::printf("\nInfono firmware %s — %zu measurements (suite ran in %.2f s)\n\n", infono_version(), rows.size(), suiteSec);
  for (auto& r : rows) {
    if (!r.pass) ++failed;
    std::printf("  [%s] %-78s %10.4f %-5s  [%g, %g]\n", r.pass ? "PASS" : "FAIL", r.name.c_str(), r.measured, r.unit.c_str(), r.lo, r.hi);
  }
  std::printf("\n%zu passed, %d failed\n", rows.size() - failed, failed);

  if (FILE* f = std::fopen(report, "w")) {
    std::fprintf(f, "{\n  \"firmware\": \"%s\",\n  \"generatedBy\": \"tests/firmware/test_main.cpp\",\n  \"results\": [\n", infono_version());
    for (size_t i = 0; i < rows.size(); ++i) {
      const Row& r = rows[i];
      std::fprintf(f, "    {\"name\": \"%s\", \"unit\": \"%s\", \"measured\": %.6g, \"lo\": %.6g, \"hi\": %.6g, \"passed\": %s}%s\n",
                   r.name.c_str(), r.unit.c_str(), r.measured, r.lo, r.hi, r.pass ? "true" : "false", i + 1 < rows.size() ? "," : "");
    }
    std::fprintf(f, "  ]\n}\n");
    std::fclose(f);
  }
  return failed ? 1 : 0;
}
