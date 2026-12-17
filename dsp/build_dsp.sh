#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
mkdir -p "$PROJECT_DIR/build"

gcc -O3 -march=native -ffast-math -fno-finite-math-only -std=c11 -Wall -Wextra -Werror -shared -fPIC \
    "$SCRIPT_DIR/xm2_spatial_dsp.c" \
    -o "$PROJECT_DIR/build/libxm2_spatial_dsp.so" \
    -lm -ldl

echo "Built $PROJECT_DIR/build/libxm2_spatial_dsp.so successfully."
