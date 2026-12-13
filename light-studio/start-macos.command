#!/bin/sh
cd "$(dirname "$0")" || exit 1
export PATH="$HOME/.bun/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
command -v bun >/dev/null || { echo "Bun is required: https://bun.sh"; exit 1; }
[ -x node_modules/ffmpeg-static/ffmpeg ] || bun install || exit 1
exec bun server.ts --open

