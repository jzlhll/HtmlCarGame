#!/bin/bash
set -euo pipefail

game_root="$(cd "$(dirname "$0")/.." && pwd)"
engine_path="${GODOT_BIN:-$game_root/.tools/Godot.app/Contents/MacOS/Godot}"
if [[ ! -x "$engine_path" ]]; then
  echo "Godot editor not found. Set GODOT_BIN to the Godot 4.5.1 executable." >&2
  exit 1
fi
engine_version="$("$engine_path" --version)"
if [[ "$engine_version" != "4.5.1.stable.official.f62fdbde1" ]]; then
  echo "Expected official Godot 4.5.1, found $engine_version" >&2
  exit 1
fi

output_dir="$game_root/exports/android"
mkdir -p "$output_dir"
staging_dir="$(mktemp -d "$output_dir/.export-XXXXXX")"
trap 'rm -rf "$staging_dir"' EXIT
apk_name="tidal-fishing.apk"
"$engine_path" --headless --path "$game_root" --import
"$engine_path" --headless --path "$game_root" --export-debug Android "$staging_dir/$apk_name"
unzip -tq "$staging_dir/$apk_name"
mv -f "$staging_dir/$apk_name" "$output_dir/$apk_name"
echo "Exported Android debug APK: $output_dir/$apk_name"
