import { now } from './db'

/**
 * Restores the admissions/FAQ half of a workspace from a JSON backup produced by
 * GET /api/workspace/backup. Tenant ids are always taken from the server-side
 * workspace, never from the file. CRM records (contacts, companies, deals,
 * tasks, activities, files) are not part of that backup and are left untouched.
 *
 * The schema uses composite RESTRICT foreign keys, so deletes run children
 * first and inserts run parents first. The whole restore is one D1 batch, which
 * is transactional: a constraint failure rolls the workspace back rather than
 * leaving it half-replaced.
 */
export type RestoreResult = { restored: Record<string, number> }

type Row = Record<string, unknown>

const TABLES = ['courses', 'counsellors', 'leads', 'leadNotes', 'followUps', 'kbEntries', 'waTemplates', 'waQueue'] as const

type TableKey = (typeof TABLES)[number]

// Children before parents: a lead's notes/follow-ups/queue rows must go before
// the lead, and leads must lose their course/counsellor links before those rows
// are deleted.
const DELETE_ORDER: TableKey[] = ['waQueue', 'followUps', 'leadNotes', 'leads', 'counsellors', 'courses', 'kbEntries', 'waTemplates']

// Parents before children, so every composite key resolves during insert.
const INSERT_ORDER: TableKey[] = ['courses', 'counsellors', 'leads', 'leadNotes', 'followUps', 'kbEntries', 'waTemplates', 'waQueue']

const COLUMNS: Record<TableKey, { table: string; columns: string[] }> = {
  courses: { table: 'courses', columns: ['id', 'name', 'fee', 'active', 'batch_timings', 'notes', 'created_at', 'updated_at'] },
  counsellors: { table: 'counsellors', columns: ['id', 'name', 'email', 'phone', 'role', 'target', 'hue', 'active', 'created_at'] },
  leads: {
    table: 'leads',
    columns: [
      'id',
      'student_name',
      'parent_name',
      'phone',
      'email',
      'city',
      'grade',
      'exam',
      'category',
      'custom_fields',
      'course',
      'course_id',
      'source',
      'stage',
      'counsellor_id',
      'priority',
      'notes',
      'fee_value',
      'wa_consent',
      'follow_up_at',
      'last_contact_at',
      'converted_at',
      'created_at',
      'updated_at',
    ],
  },
  leadNotes: { table: 'lead_notes', columns: ['id', 'lead_id', 'kind', 'body', 'counsellor_id', 'created_at'] },
  followUps: { table: 'followups', columns: ['id', 'lead_id', 'counsellor_id', 'channel', 'note', 'due_at', 'done_at', 'created_at'] },
  kbEntries: {
    table: 'kb_entries',
    columns: ['id', 'category', 'question', 'answer', 'keywords', 'status', 'language', 'source', 'created_at', 'updated_at'],
  },
  waTemplates: { table: 'wa_templates', columns: ['id', 'name', 'category', 'body', 'created_at'] },
  waQueue: {
    table: 'wa_queue',
    columns: ['id', 'lead_id', 'body', 'status', 'created_at', 'approved_at', 'template_name', 'wa_message_id', 'sent_at', 'error'],
  },
}

const MAX_ROWS_PER_TABLE = 5000

function text(value: unknown, max: number): string | null {
  if (value === null || value === undefined) return null
  const result = String(value).trim()
  return result ? result.slice(0, max) : null
}

function integer(value: unknown, fallback = 0): number {
  const number = Number(value)
  return Number.isFinite(number) ? Math.round(number) : fallback
}

/**
 * Reads a value by column name, falling back to the camelCase key. The backup
 * endpoint exports courses through mapCourse (batchTimings, createdAt, ...)
 * while every other section is a raw snake_case row, so both shapes must
 * restore without losing data.
 */
function read(row: Row, column: string): unknown {
  if (row[column] !== undefined) return row[column]
  return row[column.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase())]
}

function valueFor(table: TableKey, column: string, row: Row, t: number): unknown {
  if (column === 'id') return String(row.id).slice(0, 100)
  if (column === 'created_at') return integer(read(row, 'created_at'), t)
  if (column === 'updated_at') return integer(read(row, 'updated_at'), t)
  if (column === 'active') return read(row, 'active') === undefined ? 1 : Number(read(row, 'active')) ? 1 : 0
  if (column === 'wa_consent') return Number(read(row, 'wa_consent')) ? 1 : 0
  // Constraint-safe clamps: hue is 0..359 and money/quotas are non-negative.
  if (column === 'hue') return Math.min(359, Math.max(0, integer(read(row, 'hue'))))
  if (['fee', 'fee_value', 'target'].includes(column)) return Math.max(0, integer(read(row, column)))
  if (['due_at', 'done_at', 'follow_up_at', 'last_contact_at', 'converted_at', 'approved_at', 'sent_at'].includes(column)) {
    const value = read(row, column)
    return value === null || value === undefined || value === '' ? null : integer(value)
  }
  if (column === 'stage') return text(read(row, 'stage'), 40) ?? 'new'
  if (column === 'status') {
    const fallback = table === 'kbEntries' ? 'approved' : table === 'waQueue' ? 'queued' : ''
    const value = text(read(row, 'status'), 30) ?? fallback
    // An unrecognised FAQ state must never become public: it is reopened for
    // review instead of being rejected or approved blindly.
    if (table === 'kbEntries' && !['pending', 'approved', 'archived'].includes(value)) return 'pending'
    return value
  }
  if (column === 'source') {
    const value = text(read(row, 'source'), 40) ?? 'manual'
    return table === 'kbEntries' && !['manual', 'import'].includes(value) ? 'manual' : value
  }
  if (column === 'language') return text(read(row, 'language'), 8) ?? 'en'
  const limits: Record<string, number> = {
    student_name: 120,
    parent_name: 120,
    phone: 40,
    email: 320,
    city: 80,
    grade: 40,
    exam: 80,
    category: 80,
    custom_fields: 4000,
    course: 120,
    course_id: 100,
    counsellor_id: 100,
    lead_id: 100,
    priority: 20,
    notes: 4000,
    kind: 30,
    body: 4000,
    channel: 20,
    note: 2000,
    question: 300,
    answer: 4000,
    keywords: 500,
    name: 160,
    batch_timings: 200,
    role: 60,
    template_name: 120,
    wa_message_id: 200,
    error: 500,
  }
  return text(read(row, column), limits[column] ?? 500)
}

export async function restoreWorkspace(
  db: D1Database,
  workspaceId: string,
  backup: unknown,
): Promise<RestoreResult> {
  if (!backup || typeof backup !== 'object') throw new Error('invalid_backup')
  const data = backup as Record<string, unknown> & { version?: unknown; workspace?: { id?: unknown } }
  if (Number(data.version) !== 1) throw new Error('unsupported_backup_version')
  if (data.workspace?.id !== workspaceId) throw new Error('backup_workspace_mismatch')

  const t = now()
  const restored: Record<string, number> = {}
  const prepared = new Map<TableKey, Row[]>()

  for (const key of TABLES) {
    const rows = data[key]
    if (!Array.isArray(rows)) continue
    if (rows.length > MAX_ROWS_PER_TABLE) throw new Error(`too_many_rows:${key}`)
    const seen = new Set<string>()
    const cleanRows = rows.filter((row) => {
      if (!row || typeof row !== 'object') return false
      const id = (row as Row).id
      if (typeof id !== 'string' || !id.trim() || seen.has(id)) return false
      seen.add(id)
      return true
    }) as Row[]
    prepared.set(key, cleanRows)
    restored[key] = cleanRows.length
  }

  if (!prepared.size) throw new Error('empty_backup')

  const statements: D1PreparedStatement[] = []
  for (const key of DELETE_ORDER) {
    if (!prepared.has(key)) continue
    statements.push(db.prepare(`DELETE FROM ${COLUMNS[key].table} WHERE workspace_id = ?`).bind(workspaceId))
  }
  for (const key of INSERT_ORDER) {
    const rows = prepared.get(key)
    if (!rows) continue
    const { table, columns } = COLUMNS[key]
    const placeholders = `(${['workspace_id', ...columns].map(() => '?').join(', ')})`
    for (const row of rows) {
      statements.push(
        db
          .prepare(`INSERT INTO ${table} (workspace_id, ${columns.join(', ')}) VALUES ${placeholders}`)
          .bind(workspaceId, ...columns.map((column) => valueFor(key, column, row, t))),
      )
    }
  }

  // The size cap keeps the batch within D1 limits. One batch = one transaction,
  // so a foreign-key or CHECK failure cannot leave a partial restore.
  if (statements.length > 1000) throw new Error('backup_too_large')
  await db.batch(statements)
  return { restored }
}
