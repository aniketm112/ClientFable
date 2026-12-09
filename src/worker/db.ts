import type { MiddlewareHandler } from 'hono'

import type { AppContext } from './env'

// Schema lives with the Worker: D1 has no migration tool on Freebuff Sites, so
// tables are created on the first request of each isolate (cheap: one batch of
// IF NOT EXISTS statements). Add new statements at the end for new columns or
// tables; never edit existing ones in place once deployed.
const SCHEMA = [
  // workspace_id is the tenant key. It used to be named owner_sub and hold the
  // owner's user id; the migration below renames the column and adds membership
  // so several users can share one workspace.
  `CREATE TABLE IF NOT EXISTS workspaces (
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
  )`,
  `CREATE TABLE IF NOT EXISTS companies (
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
  )`,
  `CREATE INDEX IF NOT EXISTS companies_owner ON companies(workspace_id, name)`,
  `CREATE TABLE IF NOT EXISTS contacts (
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
  )`,
  `CREATE INDEX IF NOT EXISTS contacts_owner ON contacts(workspace_id, last_activity_at DESC)`,
  `CREATE INDEX IF NOT EXISTS contacts_company ON contacts(workspace_id, company_id)`,
  `CREATE TABLE IF NOT EXISTS deals (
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
  )`,
  `CREATE INDEX IF NOT EXISTS deals_owner ON deals(workspace_id, stage, position)`,
  `CREATE TABLE IF NOT EXISTS activities (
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
  )`,
  `CREATE INDEX IF NOT EXISTS activities_owner ON activities(workspace_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS activities_contact ON activities(workspace_id, contact_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS activities_deal ON activities(workspace_id, deal_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS tasks (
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
  )`,
  `CREATE INDEX IF NOT EXISTS tasks_owner ON tasks(workspace_id, done_at, due_at)`,
  `CREATE TABLE IF NOT EXISTS files (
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
  )`,
  `CREATE INDEX IF NOT EXISTS files_owner ON files(workspace_id, created_at DESC)`,
  // LeadPilot AI: admissions tables.
  `CREATE TABLE IF NOT EXISTS counsellors (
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
  )`,
  `CREATE INDEX IF NOT EXISTS counsellors_owner ON counsellors(workspace_id, name)`,
  `CREATE TABLE IF NOT EXISTS leads (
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
  )`,
  `CREATE INDEX IF NOT EXISTS leads_owner ON leads(workspace_id, updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS leads_stage ON leads(workspace_id, stage)`,
  `CREATE INDEX IF NOT EXISTS leads_counsellor ON leads(workspace_id, counsellor_id)`,
  `CREATE TABLE IF NOT EXISTS lead_notes (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    lead_id TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'note',
    body TEXT NOT NULL,
    counsellor_id TEXT,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (lead_id, workspace_id) REFERENCES leads(id, workspace_id) ON DELETE CASCADE,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS lead_notes_lead ON lead_notes(workspace_id, lead_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS followups (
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
  )`,
  `CREATE INDEX IF NOT EXISTS followups_owner ON followups(workspace_id, done_at, due_at)`,
  `CREATE TABLE IF NOT EXISTS kb_entries (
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
  )`,
  `CREATE TABLE IF NOT EXISTS faq_imports (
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
  )`,
  `CREATE INDEX IF NOT EXISTS faq_imports_workspace ON faq_imports(workspace_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS wa_templates (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS wa_queue (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    lead_id TEXT,
    body TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued',
    created_at INTEGER NOT NULL,
    FOREIGN KEY (lead_id, workspace_id) REFERENCES leads(id, workspace_id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS courses (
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
  )`,
  `CREATE INDEX IF NOT EXISTS courses_owner ON courses(workspace_id, name)`,
  // ---- Platform: users, memberships, invitations, audit log ----------------
  `CREATE TABLE IF NOT EXISTS users (
    sub TEXT PRIMARY KEY,
    name TEXT,
    email TEXT,
    picture TEXT,
    email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0, 1)),
    platform_role TEXT NOT NULL DEFAULT 'none' CHECK (platform_role IN ('none', 'super_admin')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
    created_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS users_email ON users(email)`,
  `CREATE TABLE IF NOT EXISTS workspace_members (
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
  )`,
  `CREATE INDEX IF NOT EXISTS workspace_members_user ON workspace_members(user_sub, status)`,
  `CREATE TABLE IF NOT EXISTS workspace_invites (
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
  )`,
  `CREATE INDEX IF NOT EXISTS workspace_invites_email ON workspace_invites(email, status)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS workspace_invites_pending ON workspace_invites(workspace_id, email) WHERE status = 'pending'`,
  `CREATE TABLE IF NOT EXISTS audit_log (
    id TEXT PRIMARY KEY,
    workspace_id TEXT,
    actor_sub TEXT NOT NULL,
    actor_email TEXT,
    action TEXT NOT NULL,
    target TEXT,
    detail TEXT,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE SET NULL
  )`,
  `CREATE INDEX IF NOT EXISTS audit_log_workspace ON audit_log(workspace_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS audit_log_actor ON audit_log(actor_sub, created_at DESC)`,
  // WhatsApp account connection (per business). The access token is stored only
  // as AES-GCM ciphertext; see src/worker/whatsapp-crypto.ts. Nothing is sent
  // until an owner explicitly enables sending.
  `CREATE TABLE IF NOT EXISTS whatsapp_accounts (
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
  )`,
  `CREATE INDEX IF NOT EXISTS whatsapp_accounts_phone ON whatsapp_accounts(phone_number_id)`,
  `CREATE TABLE IF NOT EXISTS wa_inbox (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    wa_message_id TEXT NOT NULL,
    from_phone TEXT,
    body TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'text',
    received_at INTEGER NOT NULL,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS wa_inbox_message ON wa_inbox(workspace_id, wa_message_id)`,
  // Entitlements: monthly public-question counters (leads/seats/FAQ are counted
  // live) and plan-change history for support and audit.
  `CREATE TABLE IF NOT EXISTS usage_counters (
    workspace_id TEXT NOT NULL,
    metric TEXT NOT NULL,
    period TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (workspace_id, metric, period),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS billing_events (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    actor_sub TEXT NOT NULL,
    actor_email TEXT,
    action TEXT NOT NULL,
    detail TEXT,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(workspace_id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS billing_events_workspace ON billing_events(workspace_id, created_at DESC)`,
]

// Columns added after the first release. CREATE TABLE IF NOT EXISTS cannot add a
// column to a table that already exists, so each one is applied only when the
// live table is missing it. Existing rows get the column default.
const COLUMN_MIGRATIONS: { table: string; column: string; sql: string }[] = [
  { table: 'leads', column: 'wa_consent', sql: `ALTER TABLE leads ADD COLUMN wa_consent INTEGER NOT NULL DEFAULT 0` },
  { table: 'wa_queue', column: 'approved_at', sql: `ALTER TABLE wa_queue ADD COLUMN approved_at INTEGER` },
  { table: 'wa_queue', column: 'template_name', sql: `ALTER TABLE wa_queue ADD COLUMN template_name TEXT` },
  { table: 'workspaces', column: 'contact_phone', sql: `ALTER TABLE workspaces ADD COLUMN contact_phone TEXT` },
  { table: 'workspaces', column: 'contact_email', sql: `ALTER TABLE workspaces ADD COLUMN contact_email TEXT` },
  { table: 'workspaces', column: 'address', sql: `ALTER TABLE workspaces ADD COLUMN address TEXT` },
  { table: 'workspaces', column: 'timings', sql: `ALTER TABLE workspaces ADD COLUMN timings TEXT` },
  { table: 'workspaces', column: 'mode', sql: `ALTER TABLE workspaces ADD COLUMN mode TEXT NOT NULL DEFAULT 'real'` },
  { table: 'workspaces', column: 'onboarded_at', sql: `ALTER TABLE workspaces ADD COLUMN onboarded_at INTEGER` },
  { table: 'leads', column: 'course_id', sql: `ALTER TABLE leads ADD COLUMN course_id TEXT` },
  { table: 'courses', column: 'active', sql: `ALTER TABLE courses ADD COLUMN active INTEGER NOT NULL DEFAULT 1` },
  { table: 'workspaces', column: 'industry', sql: `ALTER TABLE workspaces ADD COLUMN industry TEXT NOT NULL DEFAULT 'education'` },
  { table: 'workspaces', column: 'status', sql: `ALTER TABLE workspaces ADD COLUMN status TEXT NOT NULL DEFAULT 'active'` },
  { table: 'workspaces', column: 'plan', sql: `ALTER TABLE workspaces ADD COLUMN plan TEXT NOT NULL DEFAULT 'starter'` },
  { table: 'workspaces', column: 'created_by', sql: `ALTER TABLE workspaces ADD COLUMN created_by TEXT` },
  { table: 'workspaces', column: 'updated_at', sql: `ALTER TABLE workspaces ADD COLUMN updated_at INTEGER` },
  { table: 'workspaces', column: 'stages', sql: `ALTER TABLE workspaces ADD COLUMN stages TEXT` },
  { table: 'leads', column: 'category', sql: `ALTER TABLE leads ADD COLUMN category TEXT` },
  { table: 'leads', column: 'custom_fields', sql: `ALTER TABLE leads ADD COLUMN custom_fields TEXT` },
  { table: 'kb_entries', column: 'keywords', sql: `ALTER TABLE kb_entries ADD COLUMN keywords TEXT` },
  { table: 'kb_entries', column: 'status', sql: `ALTER TABLE kb_entries ADD COLUMN status TEXT NOT NULL DEFAULT 'approved'` },
  { table: 'kb_entries', column: 'language', sql: `ALTER TABLE kb_entries ADD COLUMN language TEXT NOT NULL DEFAULT 'en'` },
  { table: 'kb_entries', column: 'source', sql: `ALTER TABLE kb_entries ADD COLUMN source TEXT NOT NULL DEFAULT 'manual'` },
  { table: 'workspaces', column: 'public_faq_slug', sql: `ALTER TABLE workspaces ADD COLUMN public_faq_slug TEXT` },
  { table: 'workspaces', column: 'public_faq_enabled', sql: `ALTER TABLE workspaces ADD COLUMN public_faq_enabled INTEGER NOT NULL DEFAULT 0` },
  { table: 'wa_queue', column: 'wa_message_id', sql: `ALTER TABLE wa_queue ADD COLUMN wa_message_id TEXT` },
  { table: 'wa_queue', column: 'sent_at', sql: `ALTER TABLE wa_queue ADD COLUMN sent_at INTEGER` },
  { table: 'wa_queue', column: 'error', sql: `ALTER TABLE wa_queue ADD COLUMN error TEXT` },
  { table: 'workspaces', column: 'plan_status', sql: `ALTER TABLE workspaces ADD COLUMN plan_status TEXT NOT NULL DEFAULT 'active'` },
]

// The tenant column was called owner_sub in the first release and stored the
// owner's user id. It now stores a workspace id shared by every member. Rename
// it in place (SQLite keeps indexes and data) so existing tenants keep their
// records. Safe to re-run: it only acts when the old column is still there.
const TENANT_TABLES = [
  'workspaces',
  'companies',
  'contacts',
  'deals',
  'activities',
  'tasks',
  'files',
  'counsellors',
  'leads',
  'lead_notes',
  'followups',
  'kb_entries',
  'wa_templates',
  'wa_queue',
  'courses',
]

async function renameTenantColumns(db: D1Database) {
  for (const table of TENANT_TABLES) {
    const info = await db.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>()
    const columns = (info.results ?? []).map((column) => column.name)
    if (columns.includes('workspace_id') || !columns.includes('owner_sub')) continue
    await db.prepare(`ALTER TABLE ${table} RENAME COLUMN owner_sub TO workspace_id`).run()
  }
}

async function migrateColumns(db: D1Database) {
  await renameTenantColumns(db)
  for (const migration of COLUMN_MIGRATIONS) {
    const info = await db.prepare(`PRAGMA table_info(${migration.table})`).all<{ name: string }>()
    if ((info.results ?? []).some((column) => column.name === migration.column)) continue
    await db.prepare(migration.sql).run()
  }
  // Existing furnished workspaces are demo workspaces and count as onboarded; new
  // workspaces are inserted as 'uninitialized' and must complete setup themselves.
  await db.prepare(`UPDATE workspaces SET mode = 'demo' WHERE seeded_at IS NOT NULL AND mode = 'real'`).run()
  await db.prepare(`UPDATE workspaces SET onboarded_at = created_at WHERE seeded_at IS NOT NULL AND onboarded_at IS NULL`).run()
  // Link historical free-text courses to a matching course row, per owner.
  // The text stays as the display snapshot, so a missing match is harmless.
  await db
    .prepare(
      `UPDATE leads SET course_id = (
         SELECT c.id FROM courses c WHERE c.workspace_id = leads.workspace_id AND lower(c.name) = lower(leads.course) LIMIT 1
       )
       WHERE course_id IS NULL AND course IS NOT NULL AND course != ''`,
    )
    .run()
  await db.prepare(`CREATE INDEX IF NOT EXISTS leads_course ON leads(workspace_id, course_id)`).run()
  // Every workspace created before memberships existed belongs to the user whose
  // id was its tenant key. Give that user an explicit Business Admin membership.
  await db
    .prepare(
      `INSERT OR IGNORE INTO workspace_members (workspace_id, user_sub, role, status, created_at, updated_at)
       SELECT w.workspace_id, w.workspace_id, 'business_admin', 'active', w.created_at, w.created_at
       FROM workspaces w
       WHERE NOT EXISTS (SELECT 1 FROM workspace_members m WHERE m.workspace_id = w.workspace_id)`,
    )
    .run()
}

const ready = new WeakMap<D1Database, Promise<void>>()

/**
 * The exact statements ensureSchema applies, in order, for review and for a
 * controlled production migration. Intended for a brand-new database: the
 * column migrations are plain ALTER TABLE statements (SQLite has no
 * ADD COLUMN IF NOT EXISTS), while the runtime applies each one only when the
 * column is missing.
 */
export function schemaSql(): string[] {
  return [...SCHEMA, ...COLUMN_MIGRATIONS.map((migration) => migration.sql)]
}

export type SchemaEnv = { ENVIRONMENT?: string; SCHEMA_AUTO_MIGRATE?: string }

/**
 * Production never migrates from an application request. The reviewed SQL file
 * is applied deliberately, and the deploy must set ENVIRONMENT=production and
 * SCHEMA_AUTO_MIGRATE=false. Local development and tests keep auto-migration.
 */
export function schemaAutoMigrate(env: SchemaEnv): boolean {
  return env.ENVIRONMENT !== 'production' || env.SCHEMA_AUTO_MIGRATE === 'true'
}

/** Read-only readiness probe used by /api/health. Never migrates. */
export async function schemaReady(db: D1Database): Promise<boolean> {
  try {
    const row = await db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'workspaces'`).first()
    return Boolean(row)
  } catch {
    return false
  }
}

export function ensureSchema(db: D1Database, env?: SchemaEnv): Promise<void> {
  if (env && !schemaAutoMigrate(env)) return Promise.resolve()
  let pending = ready.get(db)
  if (!pending) {
    pending = db
      .batch(SCHEMA.map((sql) => db.prepare(sql)))
      .then(() => migrateColumns(db))
      .then(() => undefined)
      .catch((error) => {
        ready.delete(db)
        throw error
      })
    ready.set(db, pending)
  }
  return pending
}

/** Rejects early with a clear message when the database binding is missing. */
export const requireDb: MiddlewareHandler<AppContext> = async (c, next) => {
  const db = c.env.DB
  if (!db) {
    return c.json(
      { error: 'database_missing', message: 'No database is attached yet. Add D1 storage named DB and redeploy.' },
      503,
    )
  }
  await ensureSchema(db, c.env)
  c.set('db', db)
  await next()
}

export const id = () => crypto.randomUUID()
export const now = () => Date.now()

export function hueFor(text: string): number {
  let h = 0
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) % 360
  return h
}

type Row = Record<string, unknown>

export function mapCompany(r: Row) {
  return {
    id: r.id as string,
    name: r.name as string,
    domain: (r.domain as string | null) ?? null,
    industry: (r.industry as string | null) ?? null,
    size: (r.size as string | null) ?? null,
    location: (r.location as string | null) ?? null,
    hue: Number(r.hue ?? 220),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    ...(r.contact_count !== undefined ? { contactCount: Number(r.contact_count) } : {}),
    ...(r.deal_count !== undefined ? { dealCount: Number(r.deal_count) } : {}),
    ...(r.open_value !== undefined ? { openValue: Number(r.open_value ?? 0) } : {}),
  }
}

export function mapContact(r: Row) {
  return {
    id: r.id as string,
    companyId: (r.company_id as string | null) ?? null,
    companyName: (r.company_name as string | null) ?? null,
    firstName: r.first_name as string,
    lastName: (r.last_name as string) ?? '',
    email: (r.email as string | null) ?? null,
    phone: (r.phone as string | null) ?? null,
    title: (r.title as string | null) ?? null,
    status: r.status as 'lead' | 'active' | 'customer' | 'churned',
    avatarKey: (r.avatar_key as string | null) ?? null,
    hue: Number(r.hue ?? 220),
    lastActivityAt: Number(r.last_activity_at),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  }
}

export function mapDeal(r: Row) {
  return {
    id: r.id as string,
    title: r.title as string,
    companyId: (r.company_id as string | null) ?? null,
    companyName: (r.company_name as string | null) ?? null,
    contactId: (r.contact_id as string | null) ?? null,
    contactName: (r.contact_name as string | null) ?? null,
    contactHue: r.contact_hue === null || r.contact_hue === undefined ? null : Number(r.contact_hue),
    value: Number(r.value ?? 0),
    stage: r.stage as 'lead' | 'qualified' | 'proposal' | 'negotiation' | 'won' | 'lost',
    position: Number(r.position ?? 0),
    closeDate: (r.close_date as string | null) ?? null,
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  }
}

export function mapActivity(r: Row) {
  return {
    id: r.id as string,
    kind: r.kind as 'note' | 'call' | 'email' | 'meeting' | 'stage' | 'file' | 'created',
    body: r.body as string,
    contactId: (r.contact_id as string | null) ?? null,
    dealId: (r.deal_id as string | null) ?? null,
    companyId: (r.company_id as string | null) ?? null,
    contactName: (r.contact_name as string | null) ?? null,
    dealTitle: (r.deal_title as string | null) ?? null,
    createdAt: Number(r.created_at),
  }
}

export function mapTask(r: Row) {
  return {
    id: r.id as string,
    title: r.title as string,
    dueAt: r.due_at === null || r.due_at === undefined ? null : Number(r.due_at),
    doneAt: r.done_at === null || r.done_at === undefined ? null : Number(r.done_at),
    contactId: (r.contact_id as string | null) ?? null,
    dealId: (r.deal_id as string | null) ?? null,
    contactName: (r.contact_name as string | null) ?? null,
    dealTitle: (r.deal_title as string | null) ?? null,
    createdAt: Number(r.created_at),
  }
}

export function mapFile(r: Row) {
  return {
    id: r.id as string,
    name: r.name as string,
    size: Number(r.size),
    mime: r.mime as string,
    contactId: (r.contact_id as string | null) ?? null,
    dealId: (r.deal_id as string | null) ?? null,
    companyId: (r.company_id as string | null) ?? null,
    createdAt: Number(r.created_at),
  }
}

export const CONTACT_SELECT = `
  SELECT c.*, co.name AS company_name
  FROM contacts c LEFT JOIN companies co ON co.id = c.company_id AND co.workspace_id = c.workspace_id`

export const DEAL_SELECT = `
  SELECT d.*, co.name AS company_name,
    CASE WHEN ct.id IS NULL THEN NULL ELSE ct.first_name || ' ' || ct.last_name END AS contact_name,
    ct.hue AS contact_hue
  FROM deals d
  LEFT JOIN companies co ON co.id = d.company_id AND co.workspace_id = d.workspace_id
  LEFT JOIN contacts ct ON ct.id = d.contact_id AND ct.workspace_id = d.workspace_id`

export const ACTIVITY_SELECT = `
  SELECT a.*,
    CASE WHEN ct.id IS NULL THEN NULL ELSE ct.first_name || ' ' || ct.last_name END AS contact_name,
    d.title AS deal_title
  FROM activities a
  LEFT JOIN contacts ct ON ct.id = a.contact_id AND ct.workspace_id = a.workspace_id
  LEFT JOIN deals d ON d.id = a.deal_id AND d.workspace_id = a.workspace_id`

export const TASK_SELECT = `
  SELECT t.*,
    CASE WHEN ct.id IS NULL THEN NULL ELSE ct.first_name || ' ' || ct.last_name END AS contact_name,
    d.title AS deal_title
  FROM tasks t
  LEFT JOIN contacts ct ON ct.id = t.contact_id AND ct.workspace_id = t.workspace_id
  LEFT JOIN deals d ON d.id = t.deal_id AND d.workspace_id = t.workspace_id`

// ---- LeadPilot AI selectors ---------------------------------------------

export const LEAD_SELECT = `
  SELECT l.*, co.name AS counsellor_name, co.hue AS counsellor_hue,
    (SELECT COUNT(*) FROM followups f WHERE f.lead_id = l.id AND f.workspace_id = l.workspace_id AND f.done_at IS NULL) AS open_follow_ups,
    (SELECT MIN(f.due_at) FROM followups f WHERE f.lead_id = l.id AND f.workspace_id = l.workspace_id AND f.done_at IS NULL) AS next_follow_up
  FROM leads l
  LEFT JOIN counsellors co ON co.id = l.counsellor_id AND co.workspace_id = l.workspace_id`

export const COUNSELLOR_SELECT = `
  SELECT c.*,
    (SELECT COUNT(*) FROM leads l WHERE l.counsellor_id = c.id AND l.workspace_id = c.workspace_id) AS lead_count,
    (SELECT COUNT(*) FROM leads l WHERE l.counsellor_id = c.id AND l.workspace_id = c.workspace_id AND l.stage IN (SELECT value FROM json_each(?))) AS converted_count,
    (SELECT COUNT(*) FROM followups f WHERE f.counsellor_id = c.id AND f.workspace_id = c.workspace_id AND f.done_at IS NULL) AS open_follow_ups,
    (SELECT COUNT(*) FROM followups f WHERE f.counsellor_id = c.id AND f.workspace_id = c.workspace_id AND f.done_at IS NULL AND f.due_at < ?) AS overdue_follow_ups
  FROM counsellors c`

export const FOLLOWUP_SELECT = `
  SELECT f.*, l.student_name AS student_name, l.stage AS lead_stage, l.phone AS lead_phone,
    co.name AS counsellor_name
  FROM followups f
  LEFT JOIN leads l ON l.id = f.lead_id AND l.workspace_id = f.workspace_id
  LEFT JOIN counsellors co ON co.id = f.counsellor_id AND co.workspace_id = f.workspace_id`

export function parseCustomFields(value: unknown): Record<string, string> {
  if (typeof value !== 'string' || !value) return {}
  try {
    const parsed = JSON.parse(value) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const fields: Record<string, string> = {}
    for (const [key, raw] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof raw === 'string' || typeof raw === 'number') fields[key] = String(raw).slice(0, 500)
    }
    return fields
  } catch {
    return {}
  }
}

export function mapLead(r: Row) {
  return {
    id: r.id as string,
    studentName: r.student_name as string,
    parentName: (r.parent_name as string | null) ?? null,
    phone: r.phone as string,
    email: (r.email as string | null) ?? null,
    city: (r.city as string | null) ?? null,
    grade: (r.grade as string | null) ?? null,
    exam: (r.exam as string | null) ?? null,
    course: (r.course as string | null) ?? null,
    courseId: (r.course_id as string | null) ?? null,
    category: (r.category as string | null) ?? null,
    customFields: parseCustomFields(r.custom_fields),
    source: r.source as string,
    stage: r.stage as 'new' | 'contacted' | 'interested' | 'demo_scheduled' | 'demo_completed' | 'follow_up' | 'converted' | 'lost',
    counsellorId: (r.counsellor_id as string | null) ?? null,
    counsellorName: (r.counsellor_name as string | null) ?? null,
    counsellorHue: r.counsellor_hue === null || r.counsellor_hue === undefined ? null : Number(r.counsellor_hue),
    priority: r.priority as 'low' | 'medium' | 'high',
    notes: (r.notes as string | null) ?? null,
    feeValue: Number(r.fee_value ?? 0),
    waConsent: Boolean(Number(r.wa_consent ?? 0)),
    followUpAt: r.follow_up_at === null || r.follow_up_at === undefined ? null : Number(r.follow_up_at),
    lastContactAt: r.last_contact_at === null || r.last_contact_at === undefined ? null : Number(r.last_contact_at),
    convertedAt: r.converted_at === null || r.converted_at === undefined ? null : Number(r.converted_at),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    ...(r.open_follow_ups !== undefined ? { openFollowUps: Number(r.open_follow_ups) } : {}),
    ...(r.next_follow_up !== undefined
      ? { nextFollowUp: r.next_follow_up === null ? null : Number(r.next_follow_up) }
      : {}),
  }
}

export function mapCounsellor(r: Row) {
  const leads = Number(r.lead_count ?? 0)
  const converted = Number(r.converted_count ?? 0)
  return {
    id: r.id as string,
    name: r.name as string,
    email: (r.email as string | null) ?? null,
    phone: (r.phone as string | null) ?? null,
    role: r.role as string,
    target: Number(r.target ?? 0),
    hue: Number(r.hue ?? 220),
    active: Boolean(Number(r.active ?? 1)),
    createdAt: Number(r.created_at),
    leadCount: leads,
    convertedCount: converted,
    openFollowUps: Number(r.open_follow_ups ?? 0),
    overdueFollowUps: Number(r.overdue_follow_ups ?? 0),
    conversionRate: leads > 0 ? converted / leads : 0,
  }
}

export function mapFollowUp(r: Row) {
  return {
    id: r.id as string,
    leadId: (r.lead_id as string | null) ?? null,
    studentName: (r.student_name as string | null) ?? null,
    stage: (r.lead_stage as 'new' | null) ?? null,
    phone: (r.lead_phone as string | null) ?? null,
    counsellorId: (r.counsellor_id as string | null) ?? null,
    counsellorName: (r.counsellor_name as string | null) ?? null,
    channel: (r.channel as 'call' | 'whatsapp' | 'email' | 'in_person') ?? 'call',
    note: (r.note as string | null) ?? null,
    dueAt: Number(r.due_at),
    doneAt: r.done_at === null || r.done_at === undefined ? null : Number(r.done_at),
    createdAt: Number(r.created_at),
  }
}

export function mapLeadNote(r: Row) {
  return {
    id: r.id as string,
    leadId: r.lead_id as string,
    kind: r.kind as 'note' | 'call' | 'whatsapp' | 'email' | 'stage' | 'created',
    body: r.body as string,
    counsellorId: (r.counsellor_id as string | null) ?? null,
    counsellorName: (r.counsellor_name as string | null) ?? null,
    createdAt: Number(r.created_at),
  }
}

export function mapCourse(r: Row) {
  return {
    id: r.id as string,
    name: r.name as string,
    fee: Number(r.fee ?? 0),
    active: Boolean(Number(r.active ?? 1)),
    batchTimings: (r.batch_timings as string | null) ?? null,
    notes: (r.notes as string | null) ?? null,
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  }
}

export function mapKbEntry(r: Row) {
  return {
    id: r.id as string,
    category: r.category as string,
    question: r.question as string,
    answer: r.answer as string,
    keywords: String(r.keywords ?? '')
      .split(',')
      .map((word) => word.trim())
      .filter(Boolean)
      .slice(0, 20),
    status: (r.status === 'pending' || r.status === 'archived' ? r.status : 'approved') as 'pending' | 'approved' | 'archived',
    language: (r.language as string) ?? 'en',
    source: (r.source === 'import' ? 'import' : 'manual') as 'manual' | 'import',
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  }
}
