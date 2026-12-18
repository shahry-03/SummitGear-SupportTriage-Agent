#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost:3000}"
RUN_INGEST=0
if [[ "${1:-}" == "--ingest" ]]; then
  RUN_INGEST=1
fi

echo "[*] Checking system health at $BASE_URL/api/health..."
curl -fsS "$BASE_URL/api/health" | node -e '
  const d = JSON.parse(require("fs").readFileSync(0, "utf8"));
  console.log(JSON.stringify(d, null, 2));
'

if [[ "$RUN_INGEST" -eq 1 ]]; then
  echo ""
  echo "[*] Triggering Knowledge Base ingestion via POST $BASE_URL/api/ingest..."
  curl -fsS -X POST "$BASE_URL/api/ingest" | node -e '
    const d = JSON.parse(require("fs").readFileSync(0, "utf8"));
    console.log(JSON.stringify(d, null, 2));
  '
fi

PROMPTS=(
  "How long does shipping take?"
  "Can I return a used sleeping bag?"
  "Do you ship to Pakistan?"
  "My tent arrived torn, what do I do?"
  "What is the exact packed weight of the SummitPro 4-Season Tent?"
)

SESSION_ID="cli-demo-$(date +%s)"

echo ""
echo "[*] Running 5 Loom Demo test prompts (sessionId=$SESSION_ID)..."
for prompt in "${PROMPTS[@]}"; do
  echo "----------------------------------------------------------------"
  echo "Q: $prompt"
  PAYLOAD=$(node -e 'console.log(JSON.stringify({ message: process.argv[1], sessionId: process.argv[2], customerEmail: "demo@summitgear.example" }))' "$prompt" "$SESSION_ID")
  RESPONSE=$(curl -sS -X POST "$BASE_URL/api/chat" -H "Content-Type: application/json" -d "$PAYLOAD")
  node -e '
    const r = JSON.parse(process.argv[1]);
    if (r.ok === false) {
      console.error("ERROR:", r.error, r.hint || "");
      process.exit(1);
    }
    console.log("Status     :", r.status, "| Needs Human:", r.needs_human, "| Confidence:", Math.round((r.confidence || 0) * 100) + "%", "| Latency:", r.latency_ms + "ms");
    console.log("Sources    :", (r.sources || []).join(", ") || "None");
    if (r.ticket_id) console.log("Ticket ID  :", r.ticket_id, "| Discord Notified:", r.discord_notified);
    if (r.handoff_reason) console.log("Reason     :", r.handoff_reason);
    console.log("Answer     :", r.answer);
  ' "$RESPONSE"
done

echo ""
echo "================================================================"
echo "[*] Reliability Audit Log Summary ($BASE_URL/api/logs):"
curl -fsS "$BASE_URL/api/logs?limit=10" | node -e '
  const d = JSON.parse(require("fs").readFileSync(0, "utf8"));
  console.log("Storage:", d.storage);
  console.log("Stats  :", JSON.stringify(d.stats));
'
