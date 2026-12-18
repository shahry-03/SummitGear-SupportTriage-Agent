#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_DIR"

if docker compose version >/dev/null 2>&1; then
  echo "[*] Stopping stack with Docker Compose v2..."
  docker compose down
elif command -v docker-compose >/dev/null 2>&1; then
  echo "[*] Stopping stack with docker-compose v1..."
  docker-compose down
else
  echo "[*] Stopping pure-Docker fallback containers..."
  docker rm -f summitgear-web summitgear-n8n summitgear-postgres summitgear-qdrant >/dev/null 2>&1 || true
fi

echo "[+] SummitGear stack stopped (persistent data volumes preserved)."
