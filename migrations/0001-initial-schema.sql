-- LeadPilot production schema for a NEW, EMPTY database.
-- Generated from src/worker/db.ts: 61 statements.
-- Review this file before applying. Do not run against a database with data.

CREATE TABLE IF NOT EXISTS workspaces (
    workspace_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    industry TEXT NOT NULL DEFAULT 'education',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'suspended')),
    plan TEXT NOT NULL DEFAULT 'starter',
    created_by TEXT,
    stages TEXT,
    seeded_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER,
    mode TEXT NOT NULL DEFAULT 'real' CHECK (mode IN ('uninitialized', 'real', 'demo')),
    public_faq_enabled INTEGER NOT NULL DEFAULT 0 CHECK (public_faq_enabled IN (0, 1)),
    plan_status TEXT NOT NULL DEFAULT 'active' CHECK (plan_status IN ('active', 'past_due', 'cancelled'))
  );

CREATE TABLE IF NOT EXISTS companies (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    name TEXT NOT NULL,
    domain TEXT,
    industry TEXT,
    size TEXT,
    location TEXT,
    hue INTEGER NOT NULL DEFAULT 220 CHECK (hue BETWEEN 0 AND 359),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    -- Declared inline (not as a separate index) so a dump carries it inside
    -- CREATE TABLE: SQLite needs the parent key present before any insert that
    -- references it, and wrangler d1 export writes indexes after the data.
    UNIQUE (id, workspace_id),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  );

CREATE TABLE IF NOT EXISTS contacts (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    company_id TEXT,
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL DEFAULT '',
    email TEXT,
    phone TEXT,
    title TEXT,
    status TEXT NOT NULL DEFAULT 'lead' CHECK (status IN ('lead', 'active', 'customer', 'churned')),
    avatar_key TEXT,
    hue INTEGER NOT NULL DEFAULT 220 CHECK (hue BETWEEN 0 AND 359),
    last_activity_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE (id, workspace_id),
    FOREIGN KEY (company_id, workspace_id) REFERENCES companies(id, workspace_id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  );

CREATE TABLE IF NOT EXISTS deals (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    title TEXT NOT NULL,
    company_id TEXT,
    contact_id TEXT,
    value INTEGER NOT NULL DEFAULT 0 CHECK (value >= 0),
    stage TEXT NOT NULL DEFAULT 'lead',
    position REAL NOT NULL DEFAULT 0,
    close_date TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE (id, workspace_id),
    FOREIGN KEY (company_id, workspace_id) REFERENCES companies(id, workspace_id) ON DELETE RESTRICT,
    FOREIGN KEY (contact_id, workspace_id) REFERENCES contacts(id, workspace_id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  );

CREATE TABLE IF NOT EXISTS activities (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    body TEXT NOT NULL,
    contact_id TEXT,
    deal_id TEXT,
    company_id TEXT,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (contact_id, workspace_id) REFERENCES contacts(id, workspace_id) ON DELETE RESTRICT,
    FOREIGN KEY (deal_id, workspace_id) REFERENCES deals(id, workspace_id) ON DELETE RESTRICT,
    FOREIGN KEY (company_id, workspace_id) REFERENCES companies(id, workspace_id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  );

CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    title TEXT NOT NULL,
    due_at INTEGER,
    done_at INTEGER,
    contact_id TEXT,
    deal_id TEXT,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (contact_id, workspace_id) REFERENCES contacts(id, workspace_id) ON DELETE RESTRICT,
    FOREIGN KEY (deal_id, workspace_id) REFERENCES deals(id, workspace_id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  );

CREATE TABLE IF NOT EXISTS files (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    key TEXT NOT NULL,
    name TEXT NOT NULL,
    size INTEGER NOT NULL,
    mime TEXT NOT NULL,
    contact_id TEXT,
    deal_id TEXT,
    company_id TEXT,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (contact_id, workspace_id) REFERENCES contacts(id, workspace_id) ON DELETE RESTRICT,
    FOREIGN KEY (deal_id, workspace_id) REFERENCES deals(id, workspace_id) ON DELETE RESTRICT,
    FOREIGN KEY (company_id, workspace_id) REFERENCES companies(id, workspace_id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  );

CREATE TABLE IF NOT EXISTS counsellors (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    role TEXT NOT NULL DEFAULT 'Counsellor',
    target INTEGER NOT NULL DEFAULT 30 CHECK (target >= 0),
    hue INTEGER NOT NULL DEFAULT 220 CHECK (hue BETWEEN 0 AND 359),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    created_at INTEGER NOT NULL,
    UNIQUE (id, workspace_id),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  );

CREATE TABLE IF NOT EXISTS leads (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    student_name TEXT NOT NULL,
    parent_name TEXT,
    phone TEXT NOT NULL,
    email TEXT,
    city TEXT,
    grade TEXT,
    exam TEXT,
    category TEXT,
    custom_fields TEXT,
    course TEXT,
    course_id TEXT,
    source TEXT NOT NULL DEFAULT 'Website',
    stage TEXT NOT NULL DEFAULT 'new',
    counsellor_id TEXT,
    priority TEXT NOT NULL DEFAULT 'medium',
    notes TEXT,
    fee_value INTEGER NOT NULL DEFAULT 0 CHECK (fee_value >= 0),
    wa_consent INTEGER NOT NULL DEFAULT 0 CHECK (wa_consent IN (0, 1)),
    follow_up_at INTEGER,
    last_contact_at INTEGER,
    converted_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE (id, workspace_id),
    FOREIGN KEY (counsellor_id, workspace_id) REFERENCES counsellors(id, workspace_id) ON DELETE RESTRICT,
    FOREIGN KEY (course_id, workspace_id) REFERENCES courses(id, workspace_id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  );

CREATE TABLE IF NOT EXISTS lead_notes (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    lead_id TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'note',
    body TEXT NOT NULL,
    counsellor_id TEXT,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (lead_id, workspace_id) REFERENCES leads(id, workspace_id) ON DELETE CASCADE,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  );

CREATE TABLE IF NOT EXISTS followups (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    lead_id TEXT,
    counsellor_id TEXT,
    channel TEXT NOT NULL DEFAULT 'call',
    note TEXT,
    due_at INTEGER NOT NULL,
    done_at INTEGER,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (lead_id, workspace_id) REFERENCES leads(id, workspace_id) ON DELETE CASCADE,
    FOREIGN KEY (counsellor_id, workspace_id) REFERENCES counsellors(id, workspace_id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  );

CREATE TABLE IF NOT EXISTS kb_entries (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    category TEXT NOT NULL,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    keywords TEXT,
    status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('pending', 'approved', 'archived')),
    language TEXT NOT NULL DEFAULT 'en',
    source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'import')),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  );

CREATE TABLE IF NOT EXISTS faq_imports (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    filename TEXT NOT NULL,
    total INTEGER NOT NULL DEFAULT 0,
    inserted INTEGER NOT NULL DEFAULT 0,
    duplicates INTEGER NOT NULL DEFAULT 0,
    invalid INTEGER NOT NULL DEFAULT 0,
    report TEXT,
    created_by TEXT,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  );

CREATE TABLE IF NOT EXISTS wa_templates (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  );

CREATE TABLE IF NOT EXISTS wa_queue (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    lead_id TEXT,
    body TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued',
    created_at INTEGER NOT NULL,
    FOREIGN KEY (lead_id, workspace_id) REFERENCES leads(id, workspace_id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  );

CREATE TABLE IF NOT EXISTS courses (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    name TEXT NOT NULL,
    fee INTEGER NOT NULL DEFAULT 0 CHECK (fee >= 0),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    batch_timings TEXT,
    notes TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE (id, workspace_id),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  );

CREATE TABLE IF NOT EXISTS users (
    sub TEXT PRIMARY KEY,
    name TEXT,
    email TEXT,
    picture TEXT,
    email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0, 1)),
    platform_role TEXT NOT NULL DEFAULT 'none' CHECK (platform_role IN ('none', 'super_admin')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
    created_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL
  );

CREATE TABLE IF NOT EXISTS workspace_members (
    workspace_id TEXT NOT NULL,
    user_sub TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('business_admin', 'staff', 'viewer')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
    invited_by TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (workspace_id, user_sub),
    FOREIGN KEY (user_sub) REFERENCES users(sub) ON DELETE CASCADE,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  );

CREATE TABLE IF NOT EXISTS workspace_invites (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    email TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('business_admin', 'staff', 'viewer')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked')),
    invited_by TEXT,
    created_at INTEGER NOT NULL,
    accepted_at INTEGER,
    FOREIGN KEY (invited_by) REFERENCES users(sub) ON DELETE SET NULL,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  );

CREATE TABLE IF NOT EXISTS audit_log (
    id TEXT PRIMARY KEY,
    workspace_id TEXT,
    actor_sub TEXT NOT NULL,
    actor_email TEXT,
    action TEXT NOT NULL,
    target TEXT,
    detail TEXT,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE SET NULL
  );

CREATE TABLE IF NOT EXISTS whatsapp_accounts (
    workspace_id TEXT PRIMARY KEY,
    waba_id TEXT NOT NULL,
    phone_number_id TEXT NOT NULL,
    display_phone TEXT,
    token_cipher TEXT NOT NULL,
    token_iv TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'connected',
    connected_by TEXT,
    connected_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    last_error TEXT,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  );

CREATE TABLE IF NOT EXISTS wa_inbox (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    wa_message_id TEXT NOT NULL,
    from_phone TEXT,
    body TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'text',
    received_at INTEGER NOT NULL,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  );

CREATE TABLE IF NOT EXISTS usage_counters (
    workspace_id TEXT NOT NULL,
    metric TEXT NOT NULL,
    period TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (workspace_id, metric, period),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  );

CREATE TABLE IF NOT EXISTS billing_events (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    actor_sub TEXT NOT NULL,
    actor_email TEXT,
    action TEXT NOT NULL,
    detail TEXT,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  );

CREATE INDEX IF NOT EXISTS companies_owner ON companies(workspace_id, name);

CREATE INDEX IF NOT EXISTS contacts_owner ON contacts(workspace_id, last_activity_at DESC);

CREATE INDEX IF NOT EXISTS contacts_company ON contacts(workspace_id, company_id);

CREATE INDEX IF NOT EXISTS deals_owner ON deals(workspace_id, stage, position);

CREATE INDEX IF NOT EXISTS activities_owner ON activities(workspace_id, created_at DESC);

CREATE INDEX IF NOT EXISTS activities_contact ON activities(workspace_id, contact_id, created_at DESC);

CREATE INDEX IF NOT EXISTS activities_deal ON activities(workspace_id, deal_id, created_at DESC);

CREATE INDEX IF NOT EXISTS tasks_owner ON tasks(workspace_id, done_at, due_at);

CREATE INDEX IF NOT EXISTS files_owner ON files(workspace_id, created_at DESC);

CREATE INDEX IF NOT EXISTS counsellors_owner ON counsellors(workspace_id, name);

CREATE INDEX IF NOT EXISTS leads_owner ON leads(workspace_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS leads_stage ON leads(workspace_id, stage);

CREATE INDEX IF NOT EXISTS leads_counsellor ON leads(workspace_id, counsellor_id);

CREATE INDEX IF NOT EXISTS lead_notes_lead ON lead_notes(workspace_id, lead_id, created_at DESC);

CREATE INDEX IF NOT EXISTS followups_owner ON followups(workspace_id, done_at, due_at);

CREATE INDEX IF NOT EXISTS faq_imports_workspace ON faq_imports(workspace_id, created_at DESC);

CREATE INDEX IF NOT EXISTS courses_owner ON courses(workspace_id, name);

CREATE INDEX IF NOT EXISTS users_email ON users(email);

CREATE INDEX IF NOT EXISTS workspace_members_user ON workspace_members(user_sub, status);

CREATE INDEX IF NOT EXISTS workspace_invites_email ON workspace_invites(email, status);

CREATE UNIQUE INDEX IF NOT EXISTS workspace_invites_pending ON workspace_invites(workspace_id, email) WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS audit_log_workspace ON audit_log(workspace_id, created_at DESC);

CREATE INDEX IF NOT EXISTS audit_log_actor ON audit_log(actor_sub, created_at DESC);

CREATE INDEX IF NOT EXISTS whatsapp_accounts_phone ON whatsapp_accounts(phone_number_id);

CREATE UNIQUE INDEX IF NOT EXISTS wa_inbox_message ON wa_inbox(workspace_id, wa_message_id);

CREATE INDEX IF NOT EXISTS billing_events_workspace ON billing_events(workspace_id, created_at DESC);

ALTER TABLE wa_queue ADD COLUMN approved_at INTEGER;

ALTER TABLE wa_queue ADD COLUMN template_name TEXT;

ALTER TABLE workspaces ADD COLUMN contact_phone TEXT;

ALTER TABLE workspaces ADD COLUMN contact_email TEXT;

ALTER TABLE workspaces ADD COLUMN address TEXT;

ALTER TABLE workspaces ADD COLUMN timings TEXT;

ALTER TABLE workspaces ADD COLUMN onboarded_at INTEGER;

ALTER TABLE workspaces ADD COLUMN public_faq_slug TEXT;

ALTER TABLE wa_queue ADD COLUMN wa_message_id TEXT;

ALTER TABLE wa_queue ADD COLUMN sent_at INTEGER;

ALTER TABLE wa_queue ADD COLUMN error TEXT;

