#!/usr/bin/env bash
# Builds the firmware core to WebAssembly with plain clang + wasm-ld (no Emscripten).
# Output: simulator/web/firmware/infono.wasm
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="${1:-$ROOT/simulator/web/firmware}"
mkdir -p "$OUT"
CXX="${CXX_WASM:-clang++}"
SRC=(firmware/core/params.cpp firmware/core/engine.cpp firmware/core/device.cpp firmware/core/api.cpp
     firmware/protocol/protocol.cpp firmware/diagnostics/selftest.cpp platforms/wasm/wasm_shim.cpp)
cd "$ROOT"
$CXX --target=wasm32 -std=c++17 -O3 -ffreestanding -nostdlib -fno-exceptions -fno-rtti -fno-builtin-memset \
  -msimd128 -mbulk-memory -fvisibility=hidden -Ifirmware/include -DINFONO_MAX_SAMPLE_RATE=96000 -DINFONO_MAX_BLOCK=256 \
  -Wl,--no-entry -Wl,--strip-all -Wl,--initial-memory=16777216 -Wl,--max-memory=16777216 -Wl,--export-memory \
  -o "$OUT/infono.wasm" "${SRC[@]}"
ls -l "$OUT/infono.wasm"
