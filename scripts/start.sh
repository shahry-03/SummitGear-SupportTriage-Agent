#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_DIR"

if [[ ! -f .env ]]; then
  cp .env.example .env
  echo "[!] Created .env from .env.example."
  echo "    Edit .env and set GEMINI_API_KEY (free at https://aistudio.google.com/apikey) before running ingestion or chat."
fi

set -a
# shellcheck disable=SC1091
source .env
set +a

if [[ -z "${GEMINI_API_KEY:-}" || "${GEMINI_API_KEY:-}" == "your_gemini_api_key_here" ]]; then
  echo "[!] Warning: GEMINI_API_KEY is not configured in .env yet."
  echo "    Infrastructure will start, but Gemini embeddings/LLM calls will fail until you add a real key and restart."
fi

if ! docker info >/dev/null 2>&1; then
  echo "[x] Docker daemon is not reachable. Start Docker (e.g., sudo systemctl start docker) and ensure your user has permission."
  exit 1
fi

if docker compose version >/dev/null 2>&1; then
  echo "[*] Starting stack with Docker Compose v2..."
  docker compose up -d --build
elif command -v docker-compose >/dev/null 2>&1; then
  echo "[*] Starting stack with docker-compose v1..."
  docker-compose up -d --build
else
  echo "[*] docker-compose plugin not found — starting stack with pure Docker CLI fallback..."
  PG_USER="${POSTGRES_USER:-summitgear}"
  PG_PASS="${POSTGRES_PASSWORD:-summitgear123}"
  PG_DB="${POSTGRES_DB:-summitgear}"

  docker network inspect summitgear-net >/dev/null 2>&1 || docker network create summitgear-net >/dev/null
  docker volume create summitgear_qdrant_data >/dev/null
  docker volume create summitgear_postgres_data >/dev/null
  docker volume create summitgear_n8n_data >/dev/null

  docker rm -f summitgear-qdrant summitgear-postgres summitgear-n8n summitgear-web >/dev/null 2>&1 || true

  echo "    -> Starting Qdrant (summitgear-qdrant)..."
  docker run -d \
    --name summitgear-qdrant \
    --network summitgear-net \
    --restart unless-stopped \
    -p 6333:6333 \
    -v summitgear_qdrant_data:/qdrant/storage \
    qdrant/qdrant:latest >/dev/null

  echo "    -> Starting PostgreSQL (summitgear-postgres)..."
  docker run -d \
    --name summitgear-postgres \
    --network summitgear-net \
    --restart unless-stopped \
    -p 5433:5432 \
    -e POSTGRES_USER="$PG_USER" \
    -e POSTGRES_PASSWORD="$PG_PASS" \
    -e POSTGRES_DB="$PG_DB" \
    -v summitgear_postgres_data:/var/lib/postgresql/data \
    -v "$PROJECT_DIR/db/init.sql:/docker-entrypoint-initdb.d/init.sql:ro" \
    postgres:16-alpine >/dev/null

  echo "    -> Waiting for PostgreSQL readiness..."
  for _ in $(seq 1 30); do
    if docker exec summitgear-postgres pg_isready -U "$PG_USER" -d "$PG_DB" >/dev/null 2>&1; then
      break
    fi
    sleep 1
  done

  echo "    -> Starting n8n (summitgear-n8n)..."
  docker run -d \
    --name summitgear-n8n \
    --network summitgear-net \
    --restart unless-stopped \
    -p 5678:5678 \
    -e N8N_HOST=localhost \
    -e N8N_PORT=5678 \
    -e N8N_PROTOCOL=http \
    -e WEBHOOK_URL=http://localhost:5678/ \
    -e N8N_WEBHOOK_URL=http://localhost:5678/ \
    -e "N8N_RESTRICT_FILE_ACCESS_TO=/files/knowledge;/home/node/.n8n-files" \
    -e N8N_SECURE_COOKIE=false \
    -e N8N_BLOCK_ENV_ACCESS_IN_NODE=false \
    -e N8N_ENFORCE_SETTINGS_FILE_PERMISSIONS=true \
    -e GENERIC_TIMEZONE=UTC \
    -e GEMINI_API_KEY="${GEMINI_API_KEY:-}" \
    -e GEMINI_CHAT_MODEL="${GEMINI_CHAT_MODEL:-gemini-2.5-flash}" \
    -e GEMINI_EMBED_MODEL="${GEMINI_EMBED_MODEL:-gemini-embedding-001}" \
    -e DISCORD_WEBHOOK_URL="${DISCORD_WEBHOOK_URL:-}" \
    -e QDRANT_URL=http://qdrant:6333 \
    -e AUDIT_API_URL=http://web:3000/api/logs \
    -v summitgear_n8n_data:/home/node/.n8n \
    -v "$PROJECT_DIR/knowledge:/files/knowledge:ro" \
    -v "$PROJECT_DIR/workflows:/files/workflows:ro" \
    --network-alias n8n \
    docker.n8n.io/n8nio/n8n:latest >/dev/null

  # Ensure network aliases match service hostnames in workflow URLs
  docker network disconnect summitgear-net summitgear-qdrant >/dev/null 2>&1 || true
  docker network connect --alias qdrant summitgear-net summitgear-qdrant
  docker network disconnect summitgear-net summitgear-postgres >/dev/null 2>&1 || true
  docker network connect --alias postgres summitgear-net summitgear-postgres

  echo "    -> Building & starting Web Console (summitgear-web)..."
  docker build -t summitgear-web "$PROJECT_DIR/web" >/dev/null
  docker run -d \
    --name summitgear-web \
    --network summitgear-net \
    --network-alias web \
    --restart unless-stopped \
    -p 3000:3000 \
    -e PORT=3000 \
    -e "DATABASE_URL=postgres://${PG_USER}:${PG_PASS}@postgres:5432/${PG_DB}" \
    -e N8N_URL=http://n8n:5678 \
    -e N8N_CHAT_WEBHOOK_URL=http://n8n:5678/webhook/chat \
    -e N8N_INGEST_WEBHOOK_URL=http://n8n:5678/webhook/ingest \
    -e QDRANT_URL=http://qdrant:6333 \
    -e KNOWLEDGE_DIR=/files/knowledge \
    -v "$PROJECT_DIR/knowledge:/files/knowledge:ro" \
    summitgear-web >/dev/null
fi

echo ""
echo "[+] SummitGear SupportTriage Agent is starting up!"
echo "    Chat + Reliability UI : http://localhost:3000"
echo "    n8n Orchestrator      : http://localhost:5678"
echo "    Qdrant Dashboard      : http://localhost:6333/dashboard"
echo ""
echo "Next steps (first-time setup):"
echo "  1. Import & activate workflows: ./scripts/import-workflows.sh"
echo "  2. Open http://localhost:3000 and click 'Sync KB' (or run ./scripts/test-agent.sh --ingest)"
