// Dumps the firmware parameter registry as JSON (source for generated TS + docs).
#include <cstdio>
#include "infono/infono.h"

int main() {
  static const char* groups[] = {"global", "env", "music", "xover_env", "xover_music", "driver", "safety", "dial"};
  std::printf("{\n  \"firmwareVersion\": \"%s\",\n  \"protocolVersion\": %u,\n  \"params\": [\n", infono_version(), infono_protocol_version());
  unsigned n = infono_param_count();
  for (unsigned i = 0; i < n; ++i) {
    const infono_param_info* p = infono_param_info_at(i);
    std::printf("    {\"index\": %u, \"id\": %u, \"name\": \"%s\", \"group\": \"%s\", \"min\": %.9g, \"max\": %.9g, \"default\": %.9g, "
                "\"step\": %.9g, \"flags\": %u, \"unit\": \"%s\"}%s\n",
                i, p->id, p->name, groups[p->group], p->min, p->max, p->def, p->step, p->flags, p->unit, i + 1 < n ? "," : "");
  }
  std::printf("  ]\n}\n");
  return 0;
}
