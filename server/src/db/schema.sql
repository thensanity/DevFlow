CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  api_key_hash TEXT,
  webhook_secret_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS jobs (
  id UUID PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  issue_key TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  source TEXT NOT NULL DEFAULT 'api',
  priority TEXT NOT NULL DEFAULT 'normal',
  attempts INT NOT NULL DEFAULT 0,
  max_attempts INT NOT NULL DEFAULT 3,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  claimed_at TIMESTAMPTZ,
  lease_expires_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  worker_id TEXT,
  progress JSONB NOT NULL DEFAULT '[]',
  result JSONB,
  webhook_event_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_jobs_tenant_status ON jobs(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_jobs_tenant_created ON jobs(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jobs_tenant_issue ON jobs(tenant_id, issue_key);

CREATE TABLE IF NOT EXISTS workers (
  machine_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  hostname TEXT NOT NULL DEFAULT 'unknown',
  version TEXT NOT NULL DEFAULT '1.0.0',
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  busy BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (tenant_id, machine_id)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id UUID PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT,
  issue_key TEXT,
  job_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_tenant_created ON audit_log(tenant_id, created_at DESC);

ALTER TABLE jobs ADD COLUMN IF NOT EXISTS preferred_worker_id TEXT;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS affinity_tags JSONB NOT NULL DEFAULT '[]';
ALTER TABLE workers ADD COLUMN IF NOT EXISTS tags JSONB NOT NULL DEFAULT '[]';
ALTER TABLE workers ADD COLUMN IF NOT EXISTS repo_path TEXT;
