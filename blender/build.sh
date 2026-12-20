#!/usr/bin/env bash
# Rebuild public/models/{courtyard,burner,props}.glb from the Blender scripts.
#
# Usage: bash blender/build.sh [--only courtyard|burner|props ...]
# Blender is located via $BLENDER, then `blender` on PATH, then the default
# macOS install path. Extra arguments are passed to build_models.py.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(dirname "$here")"
out="$repo/public/models"

find_blender() {
  if [[ -n "${BLENDER:-}" ]]; then
    if [[ -x "$BLENDER" ]]; then
      printf '%s\n' "$BLENDER"
      return 0
    fi
    echo "build.sh: BLENDER=$BLENDER is not an executable file" >&2
    return 1
  fi
  if command -v blender >/dev/null 2>&1; then
    command -v blender
    return 0
  fi
  local mac="/Applications/Blender.app/Contents/MacOS/Blender"
  if [[ -x "$mac" ]]; then
    printf '%s\n' "$mac"
    return 0
  fi
  echo "build.sh: Blender not found. Install Blender 4.2+ or set BLENDER=/path/to/blender" >&2
  return 1
}

blender_bin="$(find_blender)"
echo "build.sh: using $("$blender_bin" --version 2>/dev/null | head -n 1) ($blender_bin)"

"$blender_bin" -b --factory-startup --python-exit-code 1 \
  -P "$here/build_models.py" -- --out "$out" "$@"

status=0
for name in courtyard burner props; do
  file="$out/$name.glb"
  if [[ -f "$file" ]]; then
    bytes=$(wc -c <"$file" | tr -d ' ')
    printf 'build.sh: %-14s %8d KiB\n' "$name.glb" $(((bytes + 1023) / 1024))
  elif [[ $# -eq 0 ]]; then
    echo "build.sh: missing $file" >&2
    status=1
  fi
done
exit "$status"
