#!/usr/bin/env bash
set -euo pipefail

MODE="${MODE:-wasm}"
NGROK=0

# Parse args
while [[ $# -gt 0 ]]; do
  case "$1" in
    --mode)
      MODE="$2"; shift 2;;
    wasm|server)
      MODE="$1"; shift;;
    --ngrok)
      NGROK=1; shift;;
    *)
      shift;;
  esac
done

export MODE

echo "[start] MODE=$MODE"
docker compose up --build -d

# Optional ngrok helper (must be installed on host)
if [[ "$NGROK" == "1" ]]; then
  if command -v ngrok >/dev/null 2>&1; then
    echo "[start] launching ngrok for http 3000..."
    ngrok http 3000 &
    echo "Check your ngrok dashboard for the public URL."
  else
    echo "[warn] ngrok not found. Install from https://ngrok.com/"
  fi
fi

echo "Open http://localhost:3000 (QR on page to join from your phone)."
