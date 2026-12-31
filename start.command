#!/bin/bash
set -e
export PATH="$HOME/.local/opt/node/bin:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT_DIR/backend"

# Load optional .env without hardcoding any proxy
if [ -f "$ROOT_DIR/.env" ]; then
  set -a
  source "$ROOT_DIR/.env"
  set +a
fi
if [ -f "$ROOT_DIR/backend/.env" ]; then
  set -a
  source "$ROOT_DIR/backend/.env"
  set +a
fi

export PORT="${PORT:-5679}"
cleanup() {
  if [ -n "${SERVER_PID:-}" ]; then
    kill "$SERVER_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

npx tsx src/index.ts &
SERVER_PID=$!
sleep 3
if command -v open >/dev/null 2>&1; then
  open "http://127.0.0.1:${PORT}" >/dev/null 2>&1 || true
fi
wait "$SERVER_PID"
