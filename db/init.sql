CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  ticket_id VARCHAR(32),
  session_id VARCHAR(128) NOT NULL,
  customer_email VARCHAR(255) DEFAULT 'guest@summitgear.example',
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  status VARCHAR(20) NOT NULL CHECK (status IN ('answered', 'escalated')),
  sources JSONB NOT NULL DEFAULT '[]'::jsonb,
  confidence REAL NOT NULL DEFAULT 0.0,
  top_retrieval_score REAL NOT NULL DEFAULT 0.0,
  handoff_reason TEXT DEFAULT '',
  discord_notified BOOLEAN NOT NULL DEFAULT FALSE,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  resolution_status VARCHAR(24) NOT NULL DEFAULT 'auto_resolved',
  resolution_notes TEXT DEFAULT '',
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_status ON audit_logs (status);
