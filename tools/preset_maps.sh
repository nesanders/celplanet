#!/usr/bin/env bash
# Fetches the newest refresh of the presets' maps (tools/preset_maps.mjs) and lays it over
# public/presets. Used by the workflows. No refresh yet, or none to be had: the committed maps do.
#   tools/preset_maps.sh <dir to unpack it in>
set -euo pipefail
dir=$1; mkdir -p "$dir"
tag=$(gh release list --limit 100 --json tagName --jq '[.[].tagName | select(startswith("preset-maps-"))] | sort | last // empty')
if [ -z "$tag" ]; then echo "no refresh yet: the committed maps"; exit 0; fi
gh release download "$tag" --pattern preset-maps.tar.gz --dir "$dir" --clobber
tar -xzf "$dir/preset-maps.tar.gz" -C "$dir"
echo "$tag"
node "$(dirname "$0")/preset_maps.mjs" apply "$dir"
