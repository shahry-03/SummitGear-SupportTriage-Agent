#!/usr/bin/env bash
set -euo pipefail

CONTAINER_NAME="${N8N_CONTAINER:-summitgear-n8n}"
N8N_HEALTH_URL="${N8N_HEALTH_URL:-http://localhost:5678/healthz}"

echo "[*] Waiting for n8n ($CONTAINER_NAME) to become ready..."
ready=0
for _ in $(seq 1 60); do
  if curl -fsS "$N8N_HEALTH_URL" >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 2
done

if [[ "$ready" -ne 1 ]]; then
  echo "[x] Timed out waiting for n8n at $N8N_HEALTH_URL"
  exit 1
fi

echo "[*] Importing workflows from /files/workflows into $CONTAINER_NAME..."
docker exec -u node "$CONTAINER_NAME" n8n import:workflow --separate --input=/files/workflows

echo "[*] Activating all imported workflows..."
docker exec -u node "$CONTAINER_NAME" n8n update:workflow --all --active=true

echo "[*] Restarting $CONTAINER_NAME to register production webhooks..."
docker restart "$CONTAINER_NAME" >/dev/null

echo "[*] Waiting for n8n to come back online..."
for _ in $(seq 1 45); do
  if curl -fsS "$N8N_HEALTH_URL" >/dev/null 2>&1; then
    echo "[+] Workflows imported, activated, and webhooks ready!"
    exit 0
  fi
  sleep 2
done

echo "[!] n8n restarted, verify readiness at http://localhost:5678"
