# SummitGear SupportTriage AI

![Docker](https://img.shields.io/badge/Docker-Compose%20Ready-2496ED?style=flat-square&logo=docker&logoColor=white)
![n8n](https://img.shields.io/badge/n8n-Workflow%20Engine-EA4B71?style=flat-square&logo=n8n&logoColor=white)
![Qdrant](https://img.shields.io/badge/Qdrant-Vector%20DB-DC244C?style=flat-square)
![Gemini](https://img.shields.io/badge/Gemini-2.5%20Flash%20%2B%20Embeddings-4285F4?style=flat-square&logo=google&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16%20Audit%20Log-336791?style=flat-square&logo=postgresql&logoColor=white)

A production-engineered **RAG + Human Handoff Support Triage System** built with **Docker**, **n8n**, **Qdrant Vector DB**, **Google Gemini (Free Tier)**, **Discord Webhooks**, and **PostgreSQL 16**, featuring an executive **Alpine Command Center** UI for live support simulation, escalation management, and zero-downtime policy re-indexing.

---

## Business Impact & Client ROI

| Capability | What It Solves | Measurable Outcome |
| :--- | :--- | :--- |
| **Grounded RAG Auto-Resolution** | Answers repetitive shipping, return, warranty, and tracking questions strictly from company docs | ~5 minutes saved per auto-resolved ticket |
| **Zero-Hallucination Guardrail** | Refuses to guess when confidence `< 70%`, retrieval returns 0 hits, or a request is out of scope | Eliminates fabricated pricing, specs, or policy promises |
| **Verified Source Citations** | Links every answer directly to the exact policy filename (`faq.md`, `returns_policy.md`, `shipping_policy.md`) | Instant auditability for support leads |
| **Automated Human Handoff** | Generates ticket `#SG-XXXX-XXXX`, dispatches a rich Discord embed alert, and queues the ticket | Sub-second triage with 2-hour human SLA acknowledgment |
| **Live Policy Editor + Vector Sync** | Update or create `.md` policy docs right inside the UI and re-index Qdrant in one click | Non-technical staff can update AI knowledge safely |
| **Reliability Receipt & CSV Export** | Persists every interaction, score, latency, and human resolution note in PostgreSQL | Client-ready weekly/monthly deflection reporting |

---

## System Architecture

```mermaid
flowchart LR
    UI["Web Command Center (:3000)\nChat Simulator • Human Queue • KB Editor"] -->|POST /api/chat| N8N_B["n8n Workflow B\nSupport Triage Agent"]
    UI -->|PUT /api/knowledge + POST /api/ingest| N8N_A["n8n Workflow A\nKnowledge Ingestion"]
    N8N_A -->|Line-Boundary Chunks + RETRIEVAL_DOCUMENT| GEM["Google Gemini API\ngemini-embedding-001\ngemini-2.5-flash"]
    N8N_A -->|Upsert 3072-dim Cosine Vectors| QDRANT["Qdrant Vector DB (:6333)\nsummitgear_kb"]
    N8N_B -->|RETRIEVAL_QUERY + Top-4 Search| QDRANT
    N8N_B -->|Strict JSON Schema + Grounding Prompt| GEM
    N8N_B -->|Confidence >= 0.70 & In-Scope| LOG_OK["POST /api/logs\nAuto-Resolved"]
    N8N_B -->|Guardrail Triggered| DISC["Discord Webhook\nEscalation Embed"]
    N8N_B -->|Guardrail Triggered| LOG_ESC["POST /api/logs\nOpen Escalation"]
    LOG_OK --> PG["PostgreSQL 16 (:5433)\naudit_logs"]
    LOG_ESC --> PG
```

---

## Security & Engineering Highlights

- **Strict Structured Output (`responseSchema`)**: Gemini 2.5 Flash returns schema-enforced JSON (`answer`, `sources`, `confidence`, `needs_human`, `handoff_reason`) at `temperature: 0.1`.
- **Anti-Hallucination Citation Filter**: Workflow B filters LLM-returned `sources` against the actual filenames retrieved from Qdrant so the model can never invent a document name.
- **Conversational Greeting Fast-Path**: Simple greetings (`"hi"`, `"hello"`, `"thanks"`) are answered politely without triggering false human escalations, while all factual/policy questions stay strictly gated.
- **Clean Line-Boundary Chunking**: Workflow A preserves markdown `# Heading` context on every chunk and never slices mid-word.
- **Idempotent Re-Indexing & Safe File Editing**: `PUT /api/knowledge/:filename` strictly validates `.md` filenames (blocking path traversal), and Workflow A cleanly resets/rebuilds `summitgear_kb` on sync.
- **Resilient Postgres + SQLite Fallback**: The web server retries PostgreSQL on boot (10 attempts), auto-migrates new columns without dropping data, and falls back to Node's built-in `node:sqlite` outside Docker.

---

## Quick Start

### 1. Add Your Free API Keys
1. Get a free **Gemini API Key** from [Google AI Studio](https://aistudio.google.com/apikey).
2. *(Optional)* Create a **Discord Webhook** in any support channel (*Channel Settings → Integrations → Webhooks*).

```bash
cd support-triage-agent
cp .env.example .env
# Edit .env and set GEMINI_API_KEY=... and DISCORD_WEBHOOK_URL=...
```

### 2. Launch the Docker Stack
```bash
./scripts/start.sh
```
*(Works with Docker Compose v2, `docker-compose` v1, or pure Docker CLI fallback.)*

### 3. Import & Activate Workflows
```bash
./scripts/import-workflows.sh
```

### 4. Index Knowledge Base & Test
- Open **`http://localhost:3000`** and click **`Sync KB`** in the top bar, **or** run:
```bash
./scripts/test-agent.sh --ingest
```

---

## Project Structure

```
support-triage-agent/
├── docker-compose.yml              # Qdrant + PostgreSQL 16 + n8n + Web Console
├── .env.example                    # Gemini, Discord, and Postgres env template
├── db/
│   └── init.sql                    # PostgreSQL audit_logs schema & indexes
├── docs/
│   └── LOOM_SCRIPT.md              # 2.5-minute Upwork Loom walkthrough script
├── knowledge/
│   ├── faq.md                      # Store FAQ & support hours
│   ├── returns_policy.md           # Returns, hygiene rules, & damage claims
│   └── shipping_policy.md          # Supported regions & expedited shipping
├── workflows/
│   ├── workflow_a_ingestion.json   # Workflow A: Read MD -> Clean Chunk -> Gemini Embed -> Qdrant
│   └── workflow_b_triage.json      # Workflow B: Webhook -> RAG -> Gemini JSON -> Guardrail -> Discord + Log
├── web/
│   ├── Dockerfile
│   ├── package.json
│   ├── server.js                   # Proxy, Healthcheck, PG/SQLite Audit API, Human Queue PATCH, KB Editor, Qdrant Inspector
│   └── public/
│       ├── index.html              # Alpine Command Center UI
│       ├── styles.css
│       └── app.js
└── scripts/
    ├── start.sh                    # Starts full stack
    ├── stop.sh                     # Stops containers cleanly
    ├── import-workflows.sh         # Imports & activates n8n workflows idempotently
    └── test-agent.sh               # Runs 5 Loom demo prompts via CLI
```
