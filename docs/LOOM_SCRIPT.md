# SummitGear SupportTriage AI — 2.5-Minute Upwork Loom Demo Script

> **Goal:** Show the client in 150 seconds that you don't just drag-and-drop "toy n8n workflows" — you engineer **production-ready, zero-hallucination AI support systems** with observability, human handoff, and DevOps reliability.

---

## Pre-Recording Checklist (30 seconds before hitting Record)
1. Open **`http://localhost:3000`** in a clean browser window (1280×720 or 1440×900).
2. Confirm all 3 header pills are green: **`n8n: online`**, **`Qdrant KB: 3 chunks`** (or `4 chunks`), **`DB: postgres`**.
3. Click **Clear** on the Reliability Log so the KPIs start fresh at `0`.
4. Have your **Discord** channel open in another tab/window (and optionally **`http://localhost:5678`** open to Workflow B) so you can switch tabs smoothly.

---

## Timestamped Walkthrough

### 0:00 – 0:20 | The Hook & Architecture
> *"Hey [Client Name], instead of just sending a proposal, I built a working prototype of the exact Support Triage Agent you described — deployed with Docker, n8n, Qdrant Vector DB, Gemini 2.5 Flash, Discord escalation alerts, and a live PostgreSQL reliability dashboard."*
- Point to the green status pills in the top Alpine header (`n8n: online`, `Qdrant KB`, `DB: postgres`).

### 0:20 – 0:50 | Grounded RAG + Verified Citations
> *"First, let's test repeat customer questions — shipping times and return hygiene rules."*
1. Click **`Shipping Time (RAG)`** (*"How long does shipping take?"*).
2. Click **`Policy Precision`** (*"Can I return a used sleeping bag?"*).
3. Hover/point to **`✓ Verified Grounded Answer`**, **`100%` confidence**, and the clickable **`faq.md`** / **`returns_policy.md`** source tags.
4. Expand **`RAG Evidence & Pipeline Trace`** on one message to show the 5-step execution pipeline (`Embed → Qdrant → Gemini JSON → Guardrail → Audit Log`) and cosine similarity scores.

### 0:50 – 1:35 | Zero-Hallucination Guardrail + Discord + Human Queue
> *"Now here's what separates production AI from a demo: what happens when a customer asks something out-of-scope, files a damage claim, or asks for a product spec that isn't in your docs?"*
1. Click **`Out-of-Scope Guardrail`** (*"Do you ship to Pakistan?"*) or **`Damage Claim + Handoff`** (*"My tent arrived torn, what do I do?"*).
2. Click **`Hallucination Trap`** (*"What is the exact packed weight of the SummitPro 4-Season Tent?"*).
3. Highlight:
   - The AI **refuses to guess**, issues a ticket (`#SG-...`), and promises a 2-hour human follow-up.
   - Switch briefly to **Discord** to show the formatted **Escalation Alert Embed** with Ticket ID, Customer Email, Question, and Handoff Reason.
4. Switch to the **`Human Queue`** tab (notice the live red counter badge!), type a quick note like *"Sent prepaid return & damage photo upload link"*, and click **`Mark Resolved`**.

### 1:35 – 2:05 | Live Policy Editor & One-Click Vector Re-Index
> *"And your team doesn't need to touch code to update answers."*
1. Click the **`Knowledge Base`** tab (or click a source tag like `faq.md` directly from the chat).
2. Add a quick line (e.g., `- Military discount: 15% off with verified ID.`) and click **`Save & Re-Index Qdrant`**.
3. Show the **Live Qdrant Indexed Chunks** drawer updating immediately, then ask *"Do you offer a military discount?"* in chat to prove the agent picks up the new policy in seconds.

### 2:05 – 2:30 | Reliability Receipt & Under the Hood
1. Click back to **`Reliability Log`** — point out the **KPI cards**, **Auto-Resolved Deflection % bar**, **Est. Time Saved**, and click **`Export CSV`** to show client-ready reporting.
2. Briefly flash **`http://localhost:5678`** (Workflow B) so they see the clean n8n orchestration behind it.
> *"Everything runs in Docker so we can deploy this directly onto your cloud or connect it to Zendesk/Intercom/Shopify/Slack in a few days. Happy to walk through how we'd tailor it to your exact inbox — let's chat!"*
