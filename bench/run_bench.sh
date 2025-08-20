#!/usr/bin/env bash
set -euo pipefail
DURATION=30
MODE="wasm"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --duration) DURATION="$2"; shift 2;;
    --mode) MODE="$2"; shift 2;;
    *) shift;;
  esac
done

echo "[bench] Waiting ${DURATION}s to accumulate metrics from the UI..."
sleep "${DURATION}"

echo "[bench] Fetching metrics.json from web container..."
curl -sS http://localhost:3000/metrics.json -o metrics.json || {
  echo "[bench] Failed to fetch metrics.json. Is the UI running and streaming metrics?"
  exit 1
}

echo "[bench] metrics.json written."
jq . metrics.json 2>/dev/null || cat metrics.json
