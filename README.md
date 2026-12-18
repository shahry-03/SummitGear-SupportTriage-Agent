# SummitGear SupportTriage Agent (`support-triage-agent/`)

A production-style **RAG + Human Handoff Support Triage System** built with **Docker**, **n8n**, **Qdrant Vector DB**, **Google Gemini (Free Tier)**, **Discord Webhooks**, and **PostgreSQL** — complete with a live Web Chat + Reliability Receipt Dashboard UI.

## Why This Stands Out in Client Demos (Loom)

1. **Grounded RAG Answers** — Answers are generated strictly from SummitGear's markdown knowledge base (`faq.md`, `returns_policy.md`, `shipping_policy.md`) indexed into **Qdrant**.
2. **Zero-Hallucination Guardrail** — If confidence drops below `70%`, no matching KB vectors are found, or a query falls out of scope, the agent refuses to guess and triggers escalation.
3. **Source Citation + RAG Evidence** — Every grounded reply cites the exact source filename(s) and exposes retrieved Qdrant cosine similarity snippets.
4. **Automated Human Handoff** — Generates a unique ticket (`#SG-XXXX-XXXX`), dispatches a rich **Discord Webhook** alert embed to support staff, and acknowledges the 2-hour SLA to the customer.
5. **Reliability Receipt Audit Log** — Every interaction is persisted in **PostgreSQL** (with automatic local `node:sqlite` fallback outside Docker), visible in real time in the dashboard with **one-click CSV export**.

---

## Architecture

```
+----------------------+       POST /api/chat       +------------------------------------+
|  Web Console (:3000) | -------------------------> |  n8n Workflow B: Support Triage    |
|  Chat UI + Dashboard | <------------------------- |  1. Embed query (gemini-embedding-001)|
+----------+-----------+     JSON + Ticket + Cites  |  2. Vector search (Qdrant Top-4)   |
           |                                        |  3. Gemini 2.5 Flash (JSON schema) |
           | GET/POST/DELETE /api/logs              |  4. Guardrail Gate (conf < 0.70)   |
           v                                        +---------+----------------+---------+
+----------------------+                                      |                |
|  PostgreSQL (:5433)  | <----------- Audit Receipt ----------+                |
|  (audit_logs table)  |                                                       v
+----------------------+                                            +-------------------+
                                                                    |  Discord Webhook  |
                                                                    |  Escalation Alert |
                                                                    +-------------------+
```

---

## Quick Start

### 1. Get Free API Keys (2 minutes)
- **Gemini API Key (Free Tier)**: Create a key at [Google AI Studio](https://aistudio.google.com/apikey).
- **Discord Webhook (Optional)**: In any Discord channel → *Edit Channel → Integrations → Webhooks → New Webhook → Copy Webhook URL*. (If left blank, escalation still generates tickets and audit receipts safely without failing.)

### 2. Configure Environment
```bash
cd support-triage-agent
cp .env.example .env
# Edit .env and set GEMINI_API_KEY=... and optionally DISCORD_WEBHOOK_URL=...
```

> **Note on Docker Compose:** If `docker compose` is not yet installed on Debian/Ubuntu, you can optionally install it via `sudo apt update && sudo apt install -y docker-compose-plugin`, **or** simply run `./scripts/start.sh` directly — it automatically falls back to native `docker` CLI commands if Compose isn't present.

### 3. Launch Infrastructure
```bash
./scripts/start.sh
```
Services started:
- **Chat UI & Reliability Console**: `http://localhost:3000`
- **n8n Workflow Engine**: `http://localhost:5678`
- **Qdrant Vector DB Dashboard**: `http://localhost:6333/dashboard`
- **PostgreSQL Audit DB**: `localhost:5433`

### 4. Import & Activate n8n Workflows
```bash
./scripts/import-workflows.sh
```
*(First time you visit `http://localhost:5678`, complete n8n's quick local owner-account setup if prompted.)*

### 5. Index Knowledge Base & Verify
- Open `http://localhost:3000` and click **Sync KB** in the top bar (wait for the green toast + Qdrant vector count badge), **or** run the automated CLI suite:
```bash
./scripts/test-agent.sh --ingest
```

---

## 2-Minute Loom Demo Script

1. **Show the Knowledge Base** — Click **KB Docs** in the top bar to show the 3 markdown files (`faq.md`, `returns_policy.md`, `shipping_policy.md`).
2. **Show Vector Sync** — Click **Sync KB** and highlight the **Qdrant KB** status pill updating with indexed vector chunks (plus open `http://localhost:6333/dashboard` briefly).
3. **Demo Grounded RAG + Citations** — Click prompt **1 ("Shipping time?")** and **2 ("Used sleeping bag return?")**. Expand **RAG Evidence** to show cosine similarity scores and cited filenames.
4. **Demo Human Handoff + Guardrail** — Click **3 ("Ship to Pakistan?")**, **4 ("Torn tent")**, and **5 ("Hallucination trap")**. Show:
   - Agent refuses to guess on missing product specs.
   - Escalation badge + Ticket ID `#SG-...` + **Discord alert** popping up in Discord.
5. **Show Reliability Receipt** — Point to the right-hand **KPI cards** (Auto-Resolved % vs Escalated), click a log row to inspect the full receipt drawer, and click **Export CSV** to prove client reporting readiness.

---

## Project Structure

```
support-triage-agent/
├── docker-compose.yml              # Qdrant + PostgreSQL + n8n + Web Console
├── .env.example                    # Gemini, Discord, and Postgres configuration
├── db/
│   └── init.sql                    # PostgreSQL audit_logs schema & indexes
├── knowledge/
│   ├── faq.md                      # Store FAQ & support hours
│   ├── returns_policy.md           # Returns, hygiene, & damage claims
│   └── shipping_policy.md          # Supported regions & expedited shipping
├── workflows/
│   ├── workflow_a_ingestion.json   # Workflow A: Read MD -> Chunk -> Gemini Embed -> Qdrant
│   └── workflow_b_triage.json      # Workflow B: Webhook -> RAG -> Gemini JSON -> Guardrail -> Discord + Log
├── web/
│   ├── Dockerfile
│   ├── package.json
│   ├── server.js                   # Static server, n8n proxy, healthcheck, PG/SQLite audit API & CSV export
│   └── public/
│       ├── index.html
│       ├── styles.css
│       └── app.js
└── scripts/
    ├── start.sh                    # Starts stack (Compose v2/v1 or pure-Docker fallback)
    ├── stop.sh                     # Stops containers cleanly
    ├── import-workflows.sh         # Imports & activates both n8n workflows via CLI
    └── test-agent.sh               # Runs all 5 Loom demo prompts end-to-end
```

---

## Troubleshooting

- **n8n returns 404 on `/webhook/chat` or `/webhook/ingest`**: Run `./scripts/import-workflows.sh`, or open `http://localhost:5678` and toggle both workflows **Active**.
- **Gemini returns 400 / 403**: Verify `GEMINI_API_KEY` in `.env` has no extra quotes or spaces, then run `./scripts/stop.sh && ./scripts/start.sh`.
- **Qdrant KB pill says `empty`**: Click **Sync KB** in `http://localhost:3000` (or run `./scripts/test-agent.sh --ingest`).
- **Docker permission denied**: Run `sudo usermod -aG docker "$USER"` and log out/in (or run `newgrp docker`).
