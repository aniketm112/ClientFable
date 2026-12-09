import { Hono } from 'hono'

import { authMode, privateJson } from '../auth'
import { ACTIVITY_SELECT, TASK_SELECT, id, mapActivity, mapCourse, mapTask, now } from '../db'
import type { AppContext } from '../env'
import { clearWorkspace, seedWorkspace } from '../seed'
import { restoreWorkspace } from '../restore'
import { audit, permissionsFor } from '../tenant'
import { loadConfig } from '../workspace-config'
import { stagePipelineProblem, type StageDef } from '../../shared/industries'
import type {
  DealStage,
  Me,
  Overview,
  SetupState,
  WorkspaceIndustry,
  WorkspaceMembership,
  WorkspaceMode,
  WorkspaceProfile,
  WorkspaceStatus,
} from '../../shared/types'

export const workspace = new Hono<AppContext>()

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const DEFAULT_NAME = 'My institute'

type WorkspaceRow = {
  workspace_id: string
  name: string
  industry: string
  status: string
  plan: string
  seeded_at: number | null
  mode: string
  onboarded_at: number | null
  contact_phone: string | null
  contact_email: string | null
  address: string | null
  timings: string | null
  public_faq_slug: string | null
  public_faq_enabled: number
}

const INDUSTRIES = new Set<WorkspaceIndustry>([
  'education',
  'healthcare',
  'real_estate',
  'salon',
  'fitness',
  'automobile',
  'professional_services',
  'other',
])

function mapWorkspace(r: WorkspaceRow): WorkspaceProfile {
  const mode = (['uninitialized', 'real', 'demo'] as WorkspaceMode[]).includes(r.mode as WorkspaceMode) ? (r.mode as WorkspaceMode) : 'real'
  return {
    id: r.workspace_id,
    name: r.name,
    industry: INDUSTRIES.has(r.industry as WorkspaceIndustry) ? (r.industry as WorkspaceIndustry) : 'education',
    status: (['active', 'pending', 'suspended'] as WorkspaceStatus[]).includes(r.status as WorkspaceStatus)
      ? (r.status as WorkspaceStatus)
      : 'active',
    plan: r.plan ?? 'starter',
    seededAt: r.seeded_at === null ? null : Number(r.seeded_at),
    mode,
    onboardedAt: r.onboarded_at === null ? null : Number(r.onboarded_at),
    contactPhone: r.contact_phone ?? null,
    contactEmail: r.contact_email ?? null,
    address: r.address ?? null,
    timings: r.timings ?? null,
    publicFaqSlug: r.public_faq_slug ?? null,
    publicFaqEnabled: Number(r.public_faq_enabled ?? 0) === 1,
  }
}

const WORKSPACE_COLUMNS =
  'workspace_id, name, industry, status, plan, seeded_at, mode, onboarded_at, contact_phone, contact_email, address, timings, public_faq_slug, public_faq_enabled'

async function ensureWorkspace(db: D1Database, workspaceId: string, name: string) {
  const select = `SELECT ${WORKSPACE_COLUMNS} FROM workspaces WHERE workspace_id = ?`
  const row = await db.prepare(select).bind(workspaceId).first<WorkspaceRow>()
  if (row) return row
  // withTenant normally provisions this first; the fallback keeps older
  // workspaces readable. A new institute starts empty and uninitialised: no
  // sample data is ever inserted automatically.
  await db
    .prepare(`INSERT INTO workspaces (workspace_id, name, mode, created_at) VALUES (?, ?, 'uninitialized', ?)`)
    .bind(workspaceId, name, now())
    .run()
  return (await db.prepare(select).bind(workspaceId).first<WorkspaceRow>()) as WorkspaceRow
}

workspace.get('/me', async (c) => {
  const user = c.get('user')
  const db = c.get('db')
  const ws = await ensureWorkspace(db, c.get('workspaceId'), DEFAULT_NAME)
  const role = c.get('role')
  const memberships = await db
    .prepare(
      `SELECT w.workspace_id, w.name, w.industry, m.role
       FROM workspace_members m JOIN workspaces w ON w.workspace_id = m.workspace_id
       WHERE m.user_sub = ? AND m.status = 'active' AND w.status != 'suspended'
       ORDER BY m.created_at ASC`,
    )
    .bind(user.sub)
    .all<{ workspace_id: string; name: string; industry: string; role: string }>()
  const body: Me = {
    user: { sub: user.sub, name: user.name, email: user.email, picture: user.picture },
    workspace: mapWorkspace(ws),
    config: await loadConfig(db, ws.workspace_id),
    role,
    permissions: permissionsFor(role),
    platformRole: c.get('platformRole'),
    memberships: (memberships.results ?? []).map(
      (row): WorkspaceMembership => ({
        workspaceId: row.workspace_id,
        workspaceName: row.name,
        industry: INDUSTRIES.has(row.industry as WorkspaceIndustry) ? (row.industry as WorkspaceIndustry) : 'education',
        role: row.role === 'business_admin' || row.role === 'viewer' ? row.role : 'staff',
      }),
    ),
    capabilities: {
      database: true,
      files: Boolean(c.env.FILES),
      auth: authMode(c.env, c.req.raw) === 'freebuff' ? 'freebuff' : 'development',
    },
  }
  return privateJson(c, body)
})

workspace.patch('/workspace', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const input = await c.req.json<{
    name?: string
    contactPhone?: string | null
    contactEmail?: string | null
    address?: string | null
    timings?: string | null
  }>()
  const existing = await ensureWorkspace(db, owner, DEFAULT_NAME)
  const name = input.name === undefined ? existing.name : input.name.trim().slice(0, 60)
  if (!name) return c.json({ error: 'Institute name is required.' }, 400)
  const email = input.contactEmail === undefined ? existing.contact_email : (input.contactEmail?.trim() || null)
  if (email && !EMAIL.test(email)) return c.json({ error: 'invalid_email', message: 'Enter a valid contact email address.' }, 400)
  const phone = input.contactPhone === undefined ? existing.contact_phone : (input.contactPhone?.trim() || null)
  if (phone && phone.replace(/\D/g, '').length > 15) return c.json({ error: 'invalid_phone', message: 'Enter a valid contact phone number.' }, 400)
  const address = input.address === undefined ? existing.address : (input.address?.trim().slice(0, 300) || null)
  const timings = input.timings === undefined ? existing.timings : (input.timings?.trim().slice(0, 200) || null)
  await db
    .prepare(`UPDATE workspaces SET name = ?, contact_phone = ?, contact_email = ?, address = ?, timings = ?, updated_at = ? WHERE workspace_id = ?`)
    .bind(name, phone, email, address, timings, now(), owner)
    .run()
  if (name !== existing.name) {
    await audit(db, {
      workspaceId: owner,
      actorSub: c.get('user').sub,
      actorEmail: c.get('email'),
      action: 'workspace.renamed',
      target: owner,
      detail: `${existing.name} -> ${name}`,
    })
  }
  return privateJson(c, { ok: true })
})

// Industry selection. Changing it swaps terminology, fields, categories and the
// default pipeline. A custom pipeline is reset because its stages were chosen
// for the previous industry; the audit log records the change.
workspace.patch('/workspace/industry', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const input = await c.req.json<{ industry?: string }>()
  if (!INDUSTRIES.has(input.industry as WorkspaceIndustry)) {
    return c.json({ error: 'invalid_industry', message: 'Choose a supported industry.' }, 400)
  }
  const existing = await ensureWorkspace(db, owner, DEFAULT_NAME)
  if (existing.industry === input.industry) return privateJson(c, { config: await loadConfig(db, owner) })
  await db
    .prepare(`UPDATE workspaces SET industry = ?, stages = NULL, updated_at = ? WHERE workspace_id = ?`)
    .bind(input.industry, now(), owner)
    .run()
  await audit(db, {
    workspaceId: owner,
    actorSub: c.get('user').sub,
    actorEmail: c.get('email'),
    action: 'workspace.industry_changed',
    target: owner,
    detail: `${existing.industry} -> ${input.industry}; pipeline reset to the industry default`,
  })
  return privateJson(c, { config: await loadConfig(db, owner) })
})

// A workspace may customise its own pipeline. Existing leads keep their stage
// keys even if a stage is later removed, so history is never rewritten.
workspace.patch('/workspace/stages', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const input = await c.req.json<{ stages?: unknown }>()
  const problem = stagePipelineProblem(input.stages)
  if (problem) return c.json({ error: 'invalid_stages', message: problem }, 400)
  const stages: StageDef[] = (input.stages as StageDef[]).map((stage) => ({
    key: String(stage.key).trim().toLowerCase(),
    label: String(stage.label).trim().slice(0, 40),
    short: String(stage.short || stage.label).trim().slice(0, 12),
    kind: stage.kind,
  }))
  await db.prepare(`UPDATE workspaces SET stages = ?, updated_at = ? WHERE workspace_id = ?`).bind(JSON.stringify(stages), now(), owner).run()
  await audit(db, {
    workspaceId: owner,
    actorSub: c.get('user').sub,
    actorEmail: c.get('email'),
    action: 'workspace.pipeline_updated',
    target: owner,
    detail: stages.map((stage) => `${stage.key}:${stage.kind}`).join(', '),
  })
  return privateJson(c, { config: await loadConfig(db, owner) })
})

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
}

// Public FAQ page. Off by default: enabling is an explicit decision by a
// Business Admin, and the generated slug is unguessable enough to avoid
// enumerating businesses. Only approved answers are ever served from it.
workspace.patch('/workspace/public-faq', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const input = await c.req.json<{ enabled?: boolean }>()
  if (typeof input.enabled !== 'boolean') return c.json({ error: 'invalid_request', message: 'enabled must be true or false.' }, 400)
  const existing = await ensureWorkspace(db, owner, DEFAULT_NAME)
  let slug = existing.public_faq_slug
  if (input.enabled && !slug) {
    const base = slugify(existing.name) || 'faq'
    for (let attempt = 0; attempt < 6; attempt++) {
      const candidate = `${base}-${crypto.randomUUID().replace(/-/g, '').slice(0, 6)}`
      const clash = await db.prepare(`SELECT workspace_id FROM workspaces WHERE public_faq_slug = ?`).bind(candidate).first()
      if (!clash) {
        slug = candidate
        break
      }
    }
    if (!slug) return c.json({ error: 'slug_unavailable', message: 'Could not create a public link. Try again.' }, 500)
  }
  await db
    .prepare(`UPDATE workspaces SET public_faq_slug = ?, public_faq_enabled = ?, updated_at = ? WHERE workspace_id = ?`)
    .bind(slug, input.enabled ? 1 : 0, now(), owner)
    .run()
  await audit(db, {
    workspaceId: owner,
    actorSub: c.get('user').sub,
    actorEmail: c.get('email'),
    action: input.enabled ? 'faq.public_enabled' : 'faq.public_disabled',
    target: owner,
    detail: slug ?? 'no link generated',
  })
  return privateJson(c, { enabled: input.enabled, slug })
})

// Onboarding checklist: everything the institute needs before its first real enquiry.
workspace.get('/setup', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const ws = await ensureWorkspace(db, owner, DEFAULT_NAME)
  const [courses, counsellors, kb, leads] = await db.batch([
    db.prepare(`SELECT * FROM courses WHERE workspace_id = ? ORDER BY name`).bind(owner),
    db.prepare(`SELECT COUNT(*) AS n FROM counsellors WHERE workspace_id = ?`).bind(owner),
    db.prepare(`SELECT COUNT(*) AS n FROM kb_entries WHERE workspace_id = ?`).bind(owner),
    db.prepare(`SELECT COUNT(*) AS n FROM leads WHERE workspace_id = ?`).bind(owner),
  ])
  const body: SetupState = {
    workspace: mapWorkspace(ws as WorkspaceRow),
    courses: (courses.results as Record<string, unknown>[]).map(mapCourse),
    counts: {
      counsellors: Number((counsellors.results[0] as { n: number }).n),
      kb: Number((kb.results[0] as { n: number }).n),
      leads: Number((leads.results[0] as { n: number }).n),
    },
  }
  return privateJson(c, body)
})

workspace.post('/setup/complete', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const ws = await ensureWorkspace(db, owner, DEFAULT_NAME)
  if (!ws.name.trim() || ws.name === DEFAULT_NAME) {
    return c.json({ error: 'institute_name_required', message: 'Set your institute name before finishing setup.' }, 400)
  }
  const mode = ws.mode === 'uninitialized' ? 'real' : ws.mode
  await db.prepare(`UPDATE workspaces SET onboarded_at = ?, mode = ? WHERE workspace_id = ?`).bind(now(), mode, owner).run()
  return privateJson(c, { ok: true })
})

// Explicit opt-in to the fictional demo set, only for an empty workspace.
workspace.post('/workspace/demo', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  await ensureWorkspace(db, owner, DEFAULT_NAME)
  const [leads, contacts, kb] = await db.batch([
    db.prepare(`SELECT COUNT(*) AS n FROM leads WHERE workspace_id = ?`).bind(owner),
    db.prepare(`SELECT COUNT(*) AS n FROM contacts WHERE workspace_id = ?`).bind(owner),
    db.prepare(`SELECT COUNT(*) AS n FROM kb_entries WHERE workspace_id = ?`).bind(owner),
  ])
  const occupied =
    Number((leads.results[0] as { n: number }).n) + Number((contacts.results[0] as { n: number }).n) + Number((kb.results[0] as { n: number }).n) > 0
  if (occupied) {
    return c.json({ error: 'workspace_not_empty', message: 'This workspace already has data. Sample data is only offered to an empty workspace.' }, 409)
  }
  await seedWorkspace(db, owner)
  await db.prepare(`UPDATE workspaces SET mode = 'demo', onboarded_at = ? WHERE workspace_id = ?`).bind(now(), owner).run()
  return privateJson(c, { ok: true })
})

// Full owner-scoped JSON export, for backups before any destructive change.
workspace.get('/workspace/backup', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const ws = await ensureWorkspace(db, owner, DEFAULT_NAME)
  const [courses, counsellors, leads, leadNotes, followUps, kb, templates, queue] = await db.batch([
    db.prepare(`SELECT * FROM courses WHERE workspace_id = ? ORDER BY name`).bind(owner),
    db.prepare(`SELECT * FROM counsellors WHERE workspace_id = ? ORDER BY name`).bind(owner),
    db.prepare(`SELECT * FROM leads WHERE workspace_id = ? ORDER BY created_at`).bind(owner),
    db.prepare(`SELECT * FROM lead_notes WHERE workspace_id = ? ORDER BY created_at`).bind(owner),
    db.prepare(`SELECT * FROM followups WHERE workspace_id = ? ORDER BY created_at`).bind(owner),
    db.prepare(`SELECT * FROM kb_entries WHERE workspace_id = ? ORDER BY category, question`).bind(owner),
    db.prepare(`SELECT * FROM wa_templates WHERE workspace_id = ? ORDER BY name`).bind(owner),
    db.prepare(`SELECT * FROM wa_queue WHERE workspace_id = ? ORDER BY created_at`).bind(owner),
  ])
  c.header('Content-Disposition', `attachment; filename="leadpilot-backup-${new Date().toISOString().slice(0, 10)}.json"`)
  return privateJson(c, {
    version: 1,
    exportedAt: new Date().toISOString(),
    workspace: mapWorkspace(ws as WorkspaceRow),
    courses: (courses.results as Record<string, unknown>[]).map(mapCourse),
    counsellors: counsellors.results,
    leads: leads.results,
    leadNotes: leadNotes.results,
    followUps: followUps.results,
    kbEntries: kb.results,
    waTemplates: templates.results,
    waQueue: queue.results,
  })
})

// Explicit, owner-only restore from a backup file made by this workspace. The
// workspace id in the file must match the server-resolved tenant, and the
// caller must type the workspace name to confirm the replacement.
workspace.post('/workspace/restore', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const input = await c.req.json<{ backup?: unknown; confirm?: string }>()
  const ws = await db.prepare(`SELECT name FROM workspaces WHERE workspace_id = ?`).bind(owner).first<{ name: string }>()
  if (!ws) return c.json({ error: 'workspace_not_found' }, 404)
  if ((input.confirm ?? '').trim() !== ws.name) {
    return c.json({ error: 'confirmation_required', message: `Type the workspace name (${ws.name}) to confirm the restore.` }, 400)
  }
  try {
    const result = await restoreWorkspace(db, owner, input.backup)
    await audit(db, {
      workspaceId: owner,
      actorSub: c.get('user').sub,
      actorEmail: c.get('email'),
      action: 'workspace.restored',
      target: owner,
      detail: Object.entries(result.restored).map(([table, count]) => `${table}=${count}`).join('; '),
    })
    return privateJson(c, { ok: true, ...result })
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'restore_failed'
    const messages: Record<string, string> = {
      invalid_backup: 'That file is not a ClientFable backup.',
      unsupported_backup_version: 'This backup version is not supported.',
      backup_workspace_mismatch: 'This backup belongs to a different workspace.',
      empty_backup: 'The backup contains no restorable records.',
      backup_too_large: 'The backup is too large to restore in one step. Split it or contact support.',
    }
    const message = messages[reason] ?? (reason.startsWith('too_many_rows') ? 'The backup has too many rows for one table.' : 'The backup could not be restored.')
    return c.json({ error: 'restore_failed', reason, message }, 400)
  }
})

workspace.get('/courses', async (c) => {
  const rows = await c.get('db').prepare(`SELECT * FROM courses WHERE workspace_id = ? ORDER BY name`).bind(c.get('workspaceId')).all()
  return privateJson(c, { items: (rows.results as Record<string, unknown>[]).map(mapCourse) })
})

type CourseInput = {
  name?: string
  fee?: number | string
  active?: boolean | number
  batchTimings?: string | null
  notes?: string | null
}
function cleanCourse(input: CourseInput) {
  const name = input.name?.trim().slice(0, 80) ?? ''
  const fee = Math.max(0, Math.min(10_000_000, Math.round(Number(input.fee) || 0)))
  const active = input.active === undefined ? true : Boolean(Number(input.active))
  const batchTimings = input.batchTimings?.trim().slice(0, 200) || null
  const notes = input.notes?.trim().slice(0, 500) || null
  return { name, fee, active, batchTimings, notes }
}

workspace.post('/courses', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const body = cleanCourse(await c.req.json<CourseInput>())
  if (!body.name) return c.json({ error: 'Course name is required.' }, 400)
  const courseId = id()
  const t = now()
  await db
    .prepare(`INSERT INTO courses (id, workspace_id, name, fee, active, batch_timings, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(courseId, owner, body.name, body.fee, body.active ? 1 : 0, body.batchTimings, body.notes, t, t)
    .run()
  const row = await db.prepare(`SELECT * FROM courses WHERE workspace_id = ? AND id = ?`).bind(owner, courseId).first()
  return privateJson(c, { course: mapCourse(row as Record<string, unknown>) }, 201)
})

workspace.patch('/courses/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const courseId = c.req.param('id')
  const existing = await db.prepare(`SELECT * FROM courses WHERE workspace_id = ? AND id = ?`).bind(owner, courseId).first<Record<string, unknown>>()
  if (!existing) return c.json({ error: 'Not found.' }, 404)
  const input = await c.req.json<CourseInput>()
  const body = cleanCourse({
    name: input.name ?? (existing.name as string),
    fee: input.fee ?? Number(existing.fee),
    active: input.active === undefined ? Boolean(Number(existing.active ?? 1)) : input.active,
    batchTimings: input.batchTimings === undefined ? ((existing.batch_timings as string | null) ?? null) : input.batchTimings,
    notes: input.notes === undefined ? ((existing.notes as string | null) ?? null) : input.notes,
  })
  if (!body.name) return c.json({ error: 'Course name is required.' }, 400)
  const statements = [
    db
      .prepare(`UPDATE courses SET name = ?, fee = ?, active = ?, batch_timings = ?, notes = ?, updated_at = ? WHERE workspace_id = ? AND id = ?`)
      .bind(body.name, body.fee, body.active ? 1 : 0, body.batchTimings, body.notes, now(), owner, courseId),
  ]
  // Leads keep a name snapshot for display; a rename must not leave them showing
  // the old name. Only this workspace's leads, only those linked to this course.
  if (body.name !== (existing.name as string)) {
    statements.push(db.prepare(`UPDATE leads SET course = ? WHERE workspace_id = ? AND course_id = ?`).bind(body.name, owner, courseId))
  }
  await db.batch(statements)
  const row = await db.prepare(`SELECT * FROM courses WHERE workspace_id = ? AND id = ?`).bind(owner, courseId).first()
  return privateJson(c, { course: mapCourse(row as Record<string, unknown>) })
})

workspace.delete('/courses/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const courseId = c.req.param('id')
  const existing = await db.prepare(`SELECT id FROM courses WHERE workspace_id = ? AND id = ?`).bind(owner, courseId).first()
  if (!existing) return c.json({ error: 'Not found.' }, 404)
  // The course-name snapshot (`leads.course`) is kept, so display and exports
  // stay readable; only the link is cleared, which the RESTRICT foreign key
  // requires before the course row can be removed.
  await db.batch([
    db.prepare(`UPDATE leads SET course_id = NULL WHERE workspace_id = ? AND course_id = ?`).bind(owner, courseId),
    db.prepare(`DELETE FROM courses WHERE workspace_id = ? AND id = ?`).bind(owner, courseId),
  ])
  return privateJson(c, { ok: true })
})

workspace.post('/workspace/reset', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  await clearWorkspace(db, owner)
  await seedWorkspace(db, owner)
  return privateJson(c, { ok: true })
})

workspace.delete('/workspace/data', async (c) => {
  await clearWorkspace(c.get('db'), c.get('workspaceId'))
  return privateJson(c, { ok: true })
})

workspace.get('/overview', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const t = now()
  const startOfMonth = new Date(t)
  startOfMonth.setDate(1)
  startOfMonth.setHours(0, 0, 0, 0)
  const startOfLast = new Date(startOfMonth)
  startOfLast.setMonth(startOfLast.getMonth() - 1)
  const month = startOfMonth.toISOString().slice(0, 10)
  const lastMonth = startOfLast.toISOString().slice(0, 10)
  const sixMonths = new Date(startOfMonth)
  sixMonths.setMonth(sixMonths.getMonth() - 5)

  const [pipeline, wonThis, wonLast, openDeals, newContacts, tasksDue, stages, revenue, activity, tasks] = await db.batch([
    db.prepare(`SELECT COALESCE(SUM(value),0) AS v FROM deals WHERE workspace_id = ? AND stage NOT IN ('won','lost')`).bind(owner),
    db.prepare(`SELECT COALESCE(SUM(value),0) AS v FROM deals WHERE workspace_id = ? AND stage = 'won' AND close_date >= ?`).bind(owner, month),
    db.prepare(`SELECT COALESCE(SUM(value),0) AS v FROM deals WHERE workspace_id = ? AND stage = 'won' AND close_date >= ? AND close_date < ?`).bind(owner, lastMonth, month),
    db.prepare(`SELECT COUNT(*) AS n FROM deals WHERE workspace_id = ? AND stage NOT IN ('won','lost')`).bind(owner),
    db.prepare(`SELECT COUNT(*) AS n FROM contacts WHERE workspace_id = ? AND created_at >= ?`).bind(owner, t - 30 * 86_400_000),
    db.prepare(`SELECT COUNT(*) AS n FROM tasks WHERE workspace_id = ? AND done_at IS NULL AND due_at IS NOT NULL AND due_at <= ?`).bind(owner, t + 86_400_000),
    db.prepare(`SELECT stage, COUNT(*) AS n, COALESCE(SUM(value),0) AS v FROM deals WHERE workspace_id = ? GROUP BY stage`).bind(owner),
    db
      .prepare(
        `SELECT substr(close_date, 1, 7) AS ym, COALESCE(SUM(value),0) AS v FROM deals
         WHERE workspace_id = ? AND stage = 'won' AND close_date >= ? GROUP BY ym ORDER BY ym`,
      )
      .bind(owner, sixMonths.toISOString().slice(0, 10)),
    db.prepare(`${ACTIVITY_SELECT} WHERE a.workspace_id = ? ORDER BY a.created_at DESC LIMIT 8`).bind(owner),
    db.prepare(`${TASK_SELECT} WHERE t.workspace_id = ? AND t.done_at IS NULL ORDER BY t.due_at IS NULL, t.due_at ASC LIMIT 6`).bind(owner),
  ])

  const months: { label: string; value: number }[] = []
  const byMonth = new Map((revenue.results as { ym: string; v: number }[]).map((r) => [r.ym, Number(r.v)]))
  for (let i = 0; i < 6; i++) {
    const d = new Date(sixMonths)
    d.setMonth(d.getMonth() + i)
    const key = d.toISOString().slice(0, 7)
    months.push({ label: d.toLocaleString('en', { month: 'short' }), value: byMonth.get(key) ?? 0 })
  }

  const stageRows = stages.results as { stage: DealStage; n: number; v: number }[]
  const body: Overview = {
    kpis: {
      pipelineValue: Number((pipeline.results[0] as { v: number }).v),
      wonThisMonth: Number((wonThis.results[0] as { v: number }).v),
      wonLastMonth: Number((wonLast.results[0] as { v: number }).v),
      openDeals: Number((openDeals.results[0] as { n: number }).n),
      newContacts: Number((newContacts.results[0] as { n: number }).n),
      tasksDue: Number((tasksDue.results[0] as { n: number }).n),
    },
    revenueSeries: months,
    stageTotals: (['lead', 'qualified', 'proposal', 'negotiation', 'won', 'lost'] as DealStage[]).map((stage) => {
      const row = stageRows.find((r) => r.stage === stage)
      return { stage, count: Number(row?.n ?? 0), value: Number(row?.v ?? 0) }
    }),
    recentActivity: (activity.results as Record<string, unknown>[]).map(mapActivity),
    upcomingTasks: (tasks.results as Record<string, unknown>[]).map(mapTask),
  }
  return privateJson(c, body)
})

workspace.get('/search', async (c) => {
  const q = (c.req.query('q') ?? '').trim()
  if (q.length < 1) return privateJson(c, { contacts: [], companies: [], deals: [], leads: [] })
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const like = `%${q.replace(/[%_]/g, '')}%`
  const [contacts, companies, deals, leadRows] = await db.batch([
    db
      .prepare(
        `SELECT id, first_name, last_name, email, hue FROM contacts WHERE workspace_id = ? AND (first_name || ' ' || last_name LIKE ? OR email LIKE ?) ORDER BY last_activity_at DESC LIMIT 5`,
      )
      .bind(owner, like, like),
    db.prepare(`SELECT id, name, domain, hue FROM companies WHERE workspace_id = ? AND name LIKE ? ORDER BY name LIMIT 5`).bind(owner, like),
    db.prepare(`SELECT id, title, stage, value FROM deals WHERE workspace_id = ? AND title LIKE ? ORDER BY updated_at DESC LIMIT 5`).bind(owner, like),
    db
      .prepare(
        `SELECT id, student_name, phone, stage, course FROM leads WHERE workspace_id = ? AND (student_name LIKE ? OR parent_name LIKE ? OR phone LIKE ? OR course LIKE ?) ORDER BY updated_at DESC LIMIT 6`,
      )
      .bind(owner, like, like, like, like),
  ])
  return privateJson(c, {
    contacts: (contacts.results as Record<string, unknown>[]).map((r) => ({
      id: r.id,
      name: `${r.first_name} ${r.last_name}`.trim(),
      email: r.email,
      hue: r.hue,
    })),
    companies: companies.results,
    deals: deals.results,
    leads: (leadRows.results as Record<string, unknown>[]).map((r) => ({
      id: r.id,
      name: r.student_name,
      phone: r.phone,
      stage: r.stage,
      course: r.course,
    })),
  })
})
