import { Hono } from 'hono'

import { privateJson } from '../auth'
import { FOLLOWUP_SELECT, LEAD_SELECT, id, mapFollowUp, mapLead, mapLeadNote, now, parseCustomFields } from '../db'
import type { AppContext } from '../env'
import { loadConfig } from '../workspace-config'
import { planLimitProblem } from '../usage'
import type { WorkspaceConfig } from '../../shared/types'
import { LEAD_PRIORITIES, type LeadNoteKind } from '../../shared/types'
import type { IndustryField } from '../../shared/industries'

export const leads = new Hono<AppContext>()

const PAGE = 20
const PRIORITIES = new Set(LEAD_PRIORITIES)
const NOTE_KINDS = new Set<LeadNoteKind>(['note', 'call', 'whatsapp', 'email'])
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

const digitsOf = (phone: string) => phone.replace(/\D/g, '')
/** +91 98220 55555, 098220 55555 and 98220 55555 are the same number. */
const subscriberNumber = (phone: string) => digitsOf(phone).slice(-10)

/** Indian numbers arrive as +91 98220 11001, 098220..., or plain 10 digits. */
function phoneProblem(phone: string): string | null {
  const digits = digitsOf(phone)
  if (digits.length < 10 || digits.length > 13) return 'Enter a valid phone number (10–13 digits).'
  return null
}

async function duplicateLead(db: D1Database, owner: string, studentName: string, phone: string) {
  const rows = await db
    .prepare(`SELECT student_name, phone FROM leads WHERE workspace_id = ? AND lower(student_name) = lower(?)`)
    .bind(owner, studentName)
    .all<{ student_name: string; phone: string }>()
  const wanted = subscriberNumber(phone)
  return wanted.length === 10 && (rows.results ?? []).some((row) => subscriberNumber(String(row.phone)) === wanted)
}

async function counsellorExists(db: D1Database, owner: string, counsellorId: string | null | undefined) {
  if (!counsellorId) return true
  const row = await db.prepare(`SELECT id FROM counsellors WHERE workspace_id = ? AND id = ?`).bind(owner, counsellorId).first()
  return Boolean(row)
}

type CourseChoice = { courseId: string | null; course: string | null }

/**
 * Resolve a lead's course to a row in this workspace. A course selected by ID
 * must belong to the caller; its name becomes the display snapshot. Historical
 * free text is matched by name when possible and otherwise kept as-is so old
 * records keep showing what they always showed. An archived course can stay
 * selected on the lead that already uses it, but cannot be picked afresh.
 */
async function resolveCourse(
  db: D1Database,
  owner: string,
  input: { courseId?: string | null; course?: string | null },
  currentCourseId?: string | null,
): Promise<CourseChoice | { error: 'invalid_course' }> {
  const rawId = input.courseId?.trim() || ''
  if (rawId) {
    const row = await db
      .prepare(`SELECT id, name, active FROM courses WHERE workspace_id = ? AND id = ?`)
      .bind(owner, rawId)
      .first<{ id: string; name: string; active: number }>()
    if (!row) return { error: 'invalid_course' }
    if (!Number(row.active ?? 1) && row.id !== currentCourseId) return { error: 'invalid_course' }
    return { courseId: row.id, course: row.name }
  }
  const text = input.course?.trim().slice(0, 80) || null
  if (!text) return { courseId: null, course: null }
  const match = await db
    .prepare(`SELECT id, name FROM courses WHERE workspace_id = ? AND lower(name) = lower(?) LIMIT 1`)
    .bind(owner, text)
    .first<{ id: string; name: string }>()
  return match ? { courseId: match.id, course: match.name } : { courseId: null, course: text }
}

leads.get('/', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const q = (c.req.query('q') ?? '').trim()
  const stage = c.req.query('stage') ?? ''
  const source = c.req.query('source') ?? ''
  const counsellorId = c.req.query('counsellorId') ?? ''
  const priority = c.req.query('priority') ?? ''
  const course = c.req.query('course') ?? ''
  const page = Math.max(0, Number(c.req.query('page') ?? 0))
  const pageSize = Math.min(200, Math.max(1, Number(c.req.query('pageSize') ?? PAGE)))
  const sort =
    c.req.query('sort') === 'name'
      ? 'l.student_name ASC'
      : c.req.query('sort') === 'followup'
        ? 'l.follow_up_at IS NULL, l.follow_up_at ASC'
        : 'l.updated_at DESC'

  const where: string[] = ['l.workspace_id = ?']
  const binds: unknown[] = [owner]
  if (q) {
    const like = `%${q.replace(/[%_]/g, '')}%`
    where.push(`(l.student_name LIKE ? OR l.parent_name LIKE ? OR l.phone LIKE ? OR l.email LIKE ? OR l.course LIKE ? OR l.city LIKE ?)`)
    binds.push(like, like, like, like, like, like)
  }
  if (stage) {
    where.push('l.stage = ?')
    binds.push(stage)
  }
  if (source) {
    where.push('l.source = ?')
    binds.push(source)
  }
  if (course) {
    where.push('l.course = ?')
    binds.push(course)
  }
  if (counsellorId) {
    where.push('l.counsellor_id = ?')
    binds.push(counsellorId)
  }
  if (PRIORITIES.has(priority as never)) {
    where.push('l.priority = ?')
    binds.push(priority)
  }
  const clause = where.join(' AND ')
  const [rows, count] = await db.batch([
    db.prepare(`${LEAD_SELECT} WHERE ${clause} ORDER BY ${sort} LIMIT ? OFFSET ?`).bind(...binds, pageSize, page * pageSize),
    db.prepare(`SELECT COUNT(*) AS n FROM leads l WHERE ${clause}`).bind(...binds),
  ])
  return privateJson(c, {
    items: (rows.results as Record<string, unknown>[]).map(mapLead),
    total: Number((count.results[0] as { n: number }).n),
    page,
    pageSize,
  })
})

// Values for the filter selects, scoped to this institute's own records.
leads.get('/meta', async (c) => {
  const owner = c.get('workspaceId')
  // Filter values: current course names plus any historical snapshot still on
  // a lead, so records with a deleted course remain filterable.
  const rows = await c
    .get('db')
    .prepare(
      `SELECT name AS course FROM courses WHERE workspace_id = ? AND active = 1
       UNION
       SELECT DISTINCT course FROM leads WHERE workspace_id = ? AND course IS NOT NULL AND course != ''
       ORDER BY course`,
    )
    .bind(owner, owner)
    .all<{ course: string }>()
  return privateJson(c, { courses: (rows.results ?? []).map((row) => row.course) })
})

leads.get('/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const leadId = c.req.param('id')
  const [row, notes, followUps] = await db.batch([
    db.prepare(`${LEAD_SELECT} WHERE l.workspace_id = ? AND l.id = ?`).bind(owner, leadId),
    db
      .prepare(
        `SELECT n.*, co.name AS counsellor_name FROM lead_notes n
         LEFT JOIN counsellors co ON co.id = n.counsellor_id AND co.workspace_id = n.workspace_id
         WHERE n.workspace_id = ? AND n.lead_id = ? ORDER BY n.created_at DESC LIMIT 60`,
      )
      .bind(owner, leadId),
    db.prepare(`${FOLLOWUP_SELECT} WHERE f.workspace_id = ? AND f.lead_id = ? ORDER BY f.done_at IS NOT NULL, f.due_at ASC`).bind(owner, leadId),
  ])
  const lead = row.results[0]
  if (!lead) return c.json({ error: 'Not found.' }, 404)
  return privateJson(c, {
    lead: mapLead(lead as Record<string, unknown>),
    notes: (notes.results as Record<string, unknown>[]).map(mapLeadNote),
    followUps: (followUps.results as Record<string, unknown>[]).map(mapFollowUp),
  })
})

type LeadInput = {
  studentName?: string
  parentName?: string | null
  phone?: string
  email?: string | null
  city?: string | null
  grade?: string | null
  exam?: string | null
  category?: string | null
  customFields?: Record<string, unknown>
  course?: string | null
  courseId?: string | null
  source?: string
  stage?: string
  counsellorId?: string | null
  priority?: string
  notes?: string | null
  feeValue?: number
  followUpAt?: number | null
  waConsent?: boolean
}

/**
 * Coerces the industry's extra fields and rejects values the field cannot hold.
 * Unknown keys are dropped, so a client cannot stuff arbitrary data into the
 * record through custom_fields.
 */
function cleanCustomFields(
  fields: IndustryField[],
  input: Record<string, unknown> | undefined,
): { value: Record<string, string> } | { error: string } {
  const out: Record<string, string> = {}
  if (!input) return { value: out }
  for (const field of fields) {
    const raw = input[field.key]
    if (raw === undefined || raw === null) continue
    const text = String(raw).trim().slice(0, 200)
    if (!text) continue
    if (field.type === 'number' && !/^\d{1,12}(\.\d{1,2})?$/.test(text)) return { error: `${field.label} must be a number.` }
    if (field.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(text)) return { error: `${field.label} must be a valid date.` }
    if (field.type === 'select' && !field.options?.includes(text)) return { error: `Choose a valid ${field.label}.` }
    out[field.key] = text
  }
  return { value: out }
}

function stageFor(config: WorkspaceConfig, requested: string | undefined, fallback?: string | null): string {
  const keys = new Set(config.stages.map((stage) => stage.key))
  if (requested && keys.has(requested)) return requested
  // Keeping an existing stage is deliberate: a lead may still sit in a stage a
  // workspace later removed, and editing another field must not rewrite history.
  if (fallback && keys.has(fallback)) return fallback
  if (fallback) return fallback
  return config.stages[0]?.key ?? 'new'
}

function clean(input: LeadInput) {
  return {
    studentName: input.studentName?.trim().slice(0, 100) ?? '',
    parentName: input.parentName?.trim().slice(0, 100) || null,
    phone: input.phone?.trim().slice(0, 30) ?? '',
    email: input.email?.trim().slice(0, 160) || null,
    city: input.city?.trim().slice(0, 60) || null,
    grade: input.grade?.trim().slice(0, 40) || null,
    exam: input.exam?.trim().slice(0, 40) || null,
    category: input.category?.trim().slice(0, 60) || null,
    customFields: input.customFields ?? {},
    course: input.course?.trim().slice(0, 80) || null,
    courseId: input.courseId?.trim() || null,
    source: input.source?.trim().slice(0, 40) || 'Website',
    // Stage validity depends on the workspace pipeline and is checked in the
    // handler, which has the workspace config.
    stage: typeof input.stage === 'string' ? input.stage : '',
    priority: PRIORITIES.has(input.priority as never) ? (input.priority as string) : 'medium',
    notes: input.notes?.trim().slice(0, 2000) || null,
    feeValue: Math.max(0, Math.round(Number(input.feeValue) || 0)),
    counsellorId: input.counsellorId || null,
    followUpAt:
      typeof input.followUpAt === 'number' && Number.isFinite(input.followUpAt)
        ? input.followUpAt
        : input.followUpAt === null
          ? null
          : undefined,
    waConsent: Boolean(input.waConsent),
  }
}

leads.post('/', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const input = await c.req.json<LeadInput>()
  const body = clean(input)
  if (!body.studentName) return c.json({ error: 'Student name is required.' }, 400)
  if (!body.phone) return c.json({ error: 'Phone number is required.' }, 400)
  const phoneIssue = phoneProblem(body.phone)
  if (phoneIssue) return c.json({ error: 'invalid_phone', message: phoneIssue }, 400)
  if (body.email && !EMAIL.test(body.email)) return c.json({ error: 'invalid_email', message: 'Enter a valid email address.' }, 400)
  const config = await loadConfig(db, owner)
  const stage = stageFor(config, body.stage)
  if (body.category && !config.categories.includes(body.category)) {
    return c.json({ error: 'invalid_category', message: 'Choose a valid enquiry type.' }, 400)
  }
  const custom = cleanCustomFields(config.fields, body.customFields)
  if ('error' in custom) return c.json({ error: 'invalid_field', message: custom.error }, 400)
  const customJson = Object.keys(custom.value).length ? JSON.stringify(custom.value) : null
  if (!(await counsellorExists(db, owner, body.counsellorId))) return c.json({ error: 'That counsellor no longer exists.' }, 400)
  const course = await resolveCourse(db, owner, body)
  if ('error' in course) return c.json({ error: 'invalid_course', message: 'Choose a course from this workspace.' }, 400)
  const planRow = await db.prepare(`SELECT plan FROM workspaces WHERE workspace_id = ?`).bind(owner).first<{ plan: string }>()
  const planProblem = await planLimitProblem(db, owner, planRow?.plan ?? 'starter', 'leads')
  if (planProblem) return c.json(planProblem, 402)
  if (await duplicateLead(db, owner, body.studentName, body.phone)) {
    return c.json(
      {
        error: 'duplicate_enquiry',
        message: 'An enquiry for this student with the same phone number already exists. Edit that record instead.',
      },
      409,
    )
  }

  const leadId = id()
  const t = now()
  const outcome = config.stages.find((s) => s.key === stage)?.kind
  const convertedAt = outcome === 'won' ? t : null
  await db.batch([
    db
      .prepare(
        `INSERT INTO leads (id, workspace_id, student_name, parent_name, phone, email, city, grade, exam, category, custom_fields, course, course_id, source, stage, counsellor_id, priority, notes, fee_value, wa_consent, follow_up_at, last_contact_at, converted_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
      )
      .bind(
        leadId,
        owner,
        body.studentName,
        body.parentName,
        body.phone,
        body.email,
        body.city,
        body.grade,
        body.exam,
        body.category,
        customJson,
        course.course,
        course.courseId,
        body.source,
        stage,
        body.counsellorId,
        body.priority,
        body.notes,
        body.feeValue,
        body.waConsent ? 1 : 0,
        body.followUpAt ?? null,
        convertedAt,
        t,
        t,
      ),
    db
      .prepare(`INSERT INTO lead_notes (id, workspace_id, lead_id, kind, body, counsellor_id, created_at) VALUES (?, ?, ?, 'created', ?, ?, ?)`)
      .bind(id(), owner, leadId, `Enquiry added via ${body.source}`, body.counsellorId, t),
  ])
  const row = await db.prepare(`${LEAD_SELECT} WHERE l.workspace_id = ? AND l.id = ?`).bind(owner, leadId).first()
  return privateJson(c, { lead: mapLead(row as Record<string, unknown>) }, 201)
})

leads.patch('/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const leadId = c.req.param('id')
  const input = await c.req.json<LeadInput>()
  const existing = await db.prepare(`SELECT * FROM leads WHERE workspace_id = ? AND id = ?`).bind(owner, leadId).first<Record<string, unknown>>()
  if (!existing) return c.json({ error: 'Not found.' }, 404)
  const config = await loadConfig(db, owner)
  const stage = stageFor(config, typeof input.stage === 'string' ? input.stage : undefined, existing.stage as string)
  const currentCategory = (existing.category as string | null) ?? null
  const body = clean({
    studentName: input.studentName ?? (existing.student_name as string),
    parentName: input.parentName === undefined ? ((existing.parent_name as string | null) ?? '') : input.parentName,
    phone: input.phone ?? (existing.phone as string),
    email: input.email === undefined ? ((existing.email as string | null) ?? '') : input.email,
    city: input.city === undefined ? ((existing.city as string | null) ?? '') : input.city,
    grade: input.grade === undefined ? ((existing.grade as string | null) ?? '') : input.grade,
    exam: input.exam === undefined ? ((existing.exam as string | null) ?? '') : input.exam,
    category: input.category === undefined ? currentCategory : input.category,
    customFields: { ...parseCustomFields(existing.custom_fields), ...(input.customFields ?? {}) },
    course: input.course === undefined ? ((existing.course as string | null) ?? '') : input.course,
    source: input.source ?? (existing.source as string),
    stage,
    priority: input.priority ?? (existing.priority as string),
    notes: input.notes === undefined ? ((existing.notes as string | null) ?? '') : input.notes,
    feeValue: input.feeValue === undefined ? Number(existing.fee_value) : input.feeValue,
    counsellorId: input.counsellorId === undefined ? ((existing.counsellor_id as string | null) ?? '') : input.counsellorId,
    followUpAt: undefined,
    waConsent: input.waConsent === undefined ? Boolean(Number(existing.wa_consent ?? 0)) : input.waConsent,
  })
  if (!body.studentName) return c.json({ error: 'Student name is required.' }, 400)
  if (!body.phone) return c.json({ error: 'Phone number is required.' }, 400)
  const phoneIssue = phoneProblem(body.phone)
  if (phoneIssue) return c.json({ error: 'invalid_phone', message: phoneIssue }, 400)
  if (body.email && !EMAIL.test(body.email)) return c.json({ error: 'invalid_email', message: 'Enter a valid email address.' }, 400)
  if (!(await counsellorExists(db, owner, body.counsellorId))) return c.json({ error: 'That counsellor no longer exists.' }, 400)
  if (body.category && !config.categories.includes(body.category)) {
    return c.json({ error: 'invalid_category', message: 'Choose a valid enquiry type.' }, 400)
  }
  const custom = cleanCustomFields(config.fields, body.customFields)
  if ('error' in custom) return c.json({ error: 'invalid_field', message: custom.error }, 400)
  const customJson = Object.keys(custom.value).length ? JSON.stringify(custom.value) : null

  let courseId = (existing.course_id as string | null) ?? null
  let courseName = (existing.course as string | null) ?? null
  if (input.courseId !== undefined || input.course !== undefined) {
    const course = await resolveCourse(db, owner, input, courseId)
    if ('error' in course) return c.json({ error: 'invalid_course', message: 'Choose a course from this workspace.' }, 400)
    courseId = course.courseId
    courseName = course.course
  }

  const t = now()
  const outcome = config.stages.find((s) => s.key === stage)?.kind
  const convertedAt = outcome === 'won' ? ((existing.converted_at as number | null) ?? t) : null
  const followUpAt = input.followUpAt === undefined ? (existing.follow_up_at as number | null) : input.followUpAt
  const statements = [
    db
      .prepare(
        `UPDATE leads SET student_name = ?, parent_name = ?, phone = ?, email = ?, city = ?, grade = ?, exam = ?, category = ?, custom_fields = ?, course = ?, course_id = ?, source = ?, stage = ?, counsellor_id = ?, priority = ?, notes = ?, fee_value = ?, wa_consent = ?, follow_up_at = ?, converted_at = ?, updated_at = ?
         WHERE workspace_id = ? AND id = ?`,
      )
      .bind(
        body.studentName,
        body.parentName,
        body.phone,
        body.email,
        body.city,
        body.grade,
        body.exam,
        body.category,
        customJson,
        courseName,
        courseId,
        body.source,
        stage,
        body.counsellorId,
        body.priority,
        body.notes,
        body.feeValue,
        body.waConsent ? 1 : 0,
        followUpAt,
        convertedAt,
        t,
        owner,
        leadId,
      ),
  ]
  if (stage !== existing.stage) {
    const label = config.stages.find((s) => s.key === stage)?.label ?? stage
    statements.push(
      db
        .prepare(`INSERT INTO lead_notes (id, workspace_id, lead_id, kind, body, counsellor_id, created_at) VALUES (?, ?, ?, 'stage', ?, ?, ?)`)
        .bind(id(), owner, leadId, `Moved to ${label}`, body.counsellorId, t),
    )
  }
  if (input.counsellorId !== undefined && input.counsellorId !== (existing.counsellor_id as string | null)) {
    const newName = body.counsellorId
      ? (await db.prepare(`SELECT name FROM counsellors WHERE workspace_id = ? AND id = ?`).bind(owner, body.counsellorId).first<{ name: string }>())?.name
      : null
    statements.push(
      db
        .prepare(`INSERT INTO lead_notes (id, workspace_id, lead_id, kind, body, counsellor_id, created_at) VALUES (?, ?, ?, 'note', ?, ?, ?)`)
        .bind(id(), owner, leadId, newName ? `Assigned to ${newName}` : 'Counsellor unassigned', body.counsellorId, t),
    )
  }
  await db.batch(statements)
  const row = await db.prepare(`${LEAD_SELECT} WHERE l.workspace_id = ? AND l.id = ?`).bind(owner, leadId).first()
  return privateJson(c, { lead: mapLead(row as Record<string, unknown>) })
})

leads.delete('/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const leadId = c.req.param('id')
  const existing = await db.prepare(`SELECT id FROM leads WHERE workspace_id = ? AND id = ?`).bind(owner, leadId).first()
  if (!existing) return c.json({ error: 'Not found.' }, 404)
  await db.batch([
    db.prepare(`DELETE FROM lead_notes WHERE workspace_id = ? AND lead_id = ?`).bind(owner, leadId),
    db.prepare(`DELETE FROM followups WHERE workspace_id = ? AND lead_id = ?`).bind(owner, leadId),
    db.prepare(`UPDATE wa_queue SET lead_id = NULL WHERE workspace_id = ? AND lead_id = ?`).bind(owner, leadId),
    db.prepare(`DELETE FROM leads WHERE workspace_id = ? AND id = ?`).bind(owner, leadId),
  ])
  return privateJson(c, { ok: true })
})

// Counsellor notes on a lead: the record of calls, WhatsApp replies and
// meetings that admissions teams actually keep.
leads.post('/:id/notes', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const leadId = c.req.param('id')
  const input = await c.req.json<{ kind?: string; body?: string; counsellorId?: string | null }>()
  const body = input.body?.trim().slice(0, 2000)
  if (!body) return c.json({ error: 'Write something first.' }, 400)
  const lead = await db.prepare(`SELECT counsellor_id FROM leads WHERE workspace_id = ? AND id = ?`).bind(owner, leadId).first<{ counsellor_id: string | null }>()
  if (!lead) return c.json({ error: 'Not found.' }, 404)
  const kind = NOTE_KINDS.has(input.kind as LeadNoteKind) ? (input.kind as LeadNoteKind) : 'note'
  const noteId = id()
  const t = now()
  await db.batch([
    db
      .prepare(`INSERT INTO lead_notes (id, workspace_id, lead_id, kind, body, counsellor_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .bind(noteId, owner, leadId, kind, body, input.counsellorId || lead.counsellor_id, t),
    db.prepare(`UPDATE leads SET last_contact_at = ?, updated_at = ? WHERE workspace_id = ? AND id = ?`).bind(t, t, owner, leadId),
  ])
  const row = await db
    .prepare(
      `SELECT n.*, co.name AS counsellor_name FROM lead_notes n
       LEFT JOIN counsellors co ON co.id = n.counsellor_id AND co.workspace_id = n.workspace_id
       WHERE n.workspace_id = ? AND n.id = ?`,
    )
    .bind(owner, noteId)
    .first()
  return privateJson(c, { note: mapLeadNote(row as Record<string, unknown>) }, 201)
})

leads.delete('/:id/notes/:noteId', async (c) => {
  await c
    .get('db')
    .prepare(`DELETE FROM lead_notes WHERE workspace_id = ? AND lead_id = ? AND id = ? AND kind != 'created'`)
    .bind(c.get('workspaceId'), c.req.param('id'), c.req.param('noteId'))
    .run()
  return privateJson(c, { ok: true })
})
