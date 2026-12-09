import { Hono } from 'hono'

import { privateJson } from '../auth'
import { id, mapKbEntry, now } from '../db'
import { matchFaq, type MatchEntry } from '../faq-match'
import { audit } from '../tenant'
import { planLimitProblem } from '../usage'
import type { AppContext } from '../env'

// The assistant answers only from this workspace's approved knowledge base.
// Matching is local (token/keyword overlap); no external AI provider is called
// and no answer is generated.
export const assistant = new Hono<AppContext>()

const STATUSES = new Set(['pending', 'approved', 'archived'])
const LANGUAGES = new Set(['en', 'hi', 'mr', 'ta', 'te', 'kn', 'bn', 'gu', 'pa', 'ml', 'other'])

type KbInput = {
  category?: string
  question?: string
  answer?: string
  keywords?: string | string[]
  language?: string
  status?: string
}

function cleanKeywords(value: string | string[] | undefined): string {
  const list = Array.isArray(value) ? value : (value ?? '').split(',')
  return [...new Set(list.map((word) => word.trim().toLowerCase()).filter((word) => word.length > 1))]
    .slice(0, 20)
    .join(', ')
}

function clean(input: KbInput) {
  return {
    category: input.category?.trim().slice(0, 60) ?? '',
    question: input.question?.trim().slice(0, 300) ?? '',
    answer: input.answer?.trim().slice(0, 4000) ?? '',
    keywords: cleanKeywords(input.keywords),
    language: LANGUAGES.has(input.language ?? '') ? (input.language as string) : 'en',
    status: STATUSES.has(input.status ?? '') ? (input.status as 'pending' | 'approved' | 'archived') : undefined,
  }
}

assistant.get('/kb', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const status = c.req.query('status') ?? ''
  const category = c.req.query('category') ?? ''
  const q = (c.req.query('q') ?? '').trim()
  const where = ['workspace_id = ?']
  const binds: unknown[] = [owner]
  if (STATUSES.has(status)) {
    where.push('status = ?')
    binds.push(status)
  }
  if (category) {
    where.push('category = ?')
    binds.push(category)
  }
  if (q) {
    where.push('(question LIKE ? OR answer LIKE ? OR keywords LIKE ?)')
    const like = `%${q.replace(/[%_]/g, '')}%`
    binds.push(like, like, like)
  }
  const rows = await db
    .prepare(`SELECT * FROM kb_entries WHERE ${where.join(' AND ')} ORDER BY status = 'pending' DESC, category, question`)
    .bind(...binds)
    .all()
  const items = (rows.results as Record<string, unknown>[]).map(mapKbEntry)
  return privateJson(c, {
    items,
    counts: {
      total: items.length,
      pending: items.filter((entry) => entry.status === 'pending').length,
      approved: items.filter((entry) => entry.status === 'approved').length,
      archived: items.filter((entry) => entry.status === 'archived').length,
    },
  })
})

assistant.post('/kb', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const body = clean(await c.req.json<KbInput>())
  if (!body.category || !body.question || !body.answer) return c.json({ error: 'Category, question and answer are all required.' }, 400)
  const planRow = await db.prepare(`SELECT plan FROM workspaces WHERE workspace_id = ?`).bind(owner).first<{ plan: string }>()
  const planProblem = await planLimitProblem(db, owner, planRow?.plan ?? 'starter', 'faq')
  if (planProblem) return c.json(planProblem, 402)
  const entryId = id()
  const t = now()
  const status = body.status === 'pending' ? 'pending' : 'approved'
  await db
    .prepare(
      `INSERT INTO kb_entries (id, workspace_id, category, question, answer, keywords, status, language, source, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?)`,
    )
    .bind(entryId, owner, body.category, body.question, body.answer, body.keywords, status, body.language, t, t)
    .run()
  await audit(db, {
    workspaceId: owner,
    actorSub: c.get('user').sub,
    actorEmail: c.get('email'),
    action: status === 'approved' ? 'faq.approved' : 'faq.created',
    target: entryId,
    detail: body.question,
  })
  const row = await db.prepare(`SELECT * FROM kb_entries WHERE workspace_id = ? AND id = ?`).bind(owner, entryId).first()
  return privateJson(c, { entry: mapKbEntry(row as Record<string, unknown>) }, 201)
})

assistant.patch('/kb/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const entryId = c.req.param('id')
  const input = await c.req.json<KbInput>()
  const existing = await db.prepare(`SELECT * FROM kb_entries WHERE workspace_id = ? AND id = ?`).bind(owner, entryId).first<Record<string, unknown>>()
  if (!existing) return c.json({ error: 'Not found.' }, 404)
  const body = clean({
    category: input.category ?? (existing.category as string),
    question: input.question ?? (existing.question as string),
    answer: input.answer ?? (existing.answer as string),
    keywords: input.keywords === undefined ? ((existing.keywords as string | null) ?? '') : input.keywords,
    language: input.language ?? (existing.language as string),
    status: input.status ?? (existing.status as string),
  })
  if (!body.category || !body.question || !body.answer) return c.json({ error: 'Category, question and answer are all required.' }, 400)
  const status = body.status ?? 'approved'
  await db
    .prepare(`UPDATE kb_entries SET category = ?, question = ?, answer = ?, keywords = ?, status = ?, language = ?, updated_at = ? WHERE workspace_id = ? AND id = ?`)
    .bind(body.category, body.question, body.answer, body.keywords, status, body.language, now(), owner, entryId)
    .run()
  const previous = (existing.status as string) ?? 'approved'
  if (status !== previous) {
    await audit(db, {
      workspaceId: owner,
      actorSub: c.get('user').sub,
      actorEmail: c.get('email'),
      action: status === 'approved' ? 'faq.approved' : status === 'archived' ? 'faq.archived' : 'faq.reopened',
      target: entryId,
      detail: `${previous} -> ${status}`,
    })
  }
  const row = await db.prepare(`SELECT * FROM kb_entries WHERE workspace_id = ? AND id = ?`).bind(owner, entryId).first()
  return privateJson(c, { entry: mapKbEntry(row as Record<string, unknown>) })
})

assistant.delete('/kb/:id', async (c) => {
  await c.get('db').prepare(`DELETE FROM kb_entries WHERE workspace_id = ? AND id = ?`).bind(c.get('workspaceId'), c.req.param('id')).run()
  return privateJson(c, { ok: true })
})

type ImportRow = { question?: unknown; answer?: unknown; category?: unknown; keywords?: unknown; language?: unknown }

/**
 * Bulk FAQ import. The browser parses the spreadsheet; the server validates
 * every row again, drops duplicates (inside the file and against existing
 * questions) and stores accepted rows as PENDING, so nothing becomes public
 * without a Business Admin's approval.
 */
assistant.post('/kb/import', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const input = await c.req.json<{ filename?: string; rows?: ImportRow[] }>()
  const rows = Array.isArray(input.rows) ? input.rows : []
  if (!rows.length) return c.json({ error: 'no_rows', message: 'Choose a file with at least one question and answer.' }, 400)
  if (rows.length > 2000) return c.json({ error: 'too_many_rows', message: 'Import at most 2,000 rows at a time.' }, 400)

  const existing = await db.prepare(`SELECT lower(question) AS question FROM kb_entries WHERE workspace_id = ?`).bind(owner).all<{ question: string }>()
  const seen = new Set((existing.results ?? []).map((row) => row.question))
  const errors: { row: number; question?: string; reason: string }[] = []
  const accepted: { question: string; answer: string; category: string; keywords: string; language: string }[] = []
  let duplicates = 0
  let invalid = 0

  rows.forEach((raw, index) => {
    const question = String(raw?.question ?? '').trim().slice(0, 300)
    const answer = String(raw?.answer ?? '').trim().slice(0, 4000)
    const category = String(raw?.category ?? '').trim().slice(0, 60) || 'General'
    const keywords = cleanKeywords(raw?.keywords as string | string[] | undefined)
    const language = LANGUAGES.has(String(raw?.language ?? '')) ? String(raw.language) : 'en'
    if (!question || !answer) {
      invalid += 1
      if (errors.length < 200) errors.push({ row: index + 1, question: question || undefined, reason: !question ? 'Missing question' : 'Missing answer' })
      return
    }
    const key = question.toLowerCase()
    if (seen.has(key)) {
      duplicates += 1
      if (errors.length < 200) errors.push({ row: index + 1, question, reason: 'Duplicate question' })
      return
    }
    seen.add(key)
    accepted.push({ question, answer, category, keywords, language })
  })

  const planRow = await db.prepare(`SELECT plan FROM workspaces WHERE workspace_id = ?`).bind(owner).first<{ plan: string }>()
  const planProblem = await planLimitProblem(db, owner, planRow?.plan ?? 'starter', 'faq', accepted.length)
  if (planProblem) return c.json(planProblem, 402)

  const importId = id()
  const t = now()
  const statements: D1PreparedStatement[] = accepted.map((row) =>
    db
      .prepare(
        `INSERT INTO kb_entries (id, workspace_id, category, question, answer, keywords, status, language, source, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, 'import', ?, ?)`,
      )
      .bind(id(), owner, row.category, row.question, row.answer, row.keywords, row.language, t, t),
  )
  for (let i = 0; i < statements.length; i += 30) await db.batch(statements.slice(i, i + 30))
  await db
    .prepare(
      `INSERT INTO faq_imports (id, workspace_id, filename, total, inserted, duplicates, invalid, report, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(importId, owner, (input.filename ?? 'faq-import').slice(0, 160), rows.length, accepted.length, duplicates, invalid, JSON.stringify(errors), c.get('user').sub, t)
    .run()
  await audit(db, {
    workspaceId: owner,
    actorSub: c.get('user').sub,
    actorEmail: c.get('email'),
    action: 'faq.imported',
    target: importId,
    detail: `${accepted.length} pending, ${duplicates} duplicates, ${invalid} invalid from ${input.filename ?? 'file'}`,
  })
  return privateJson(
    c,
    {
      importId,
      total: rows.length,
      inserted: accepted.length,
      duplicates,
      invalid,
      errors: errors.slice(0, 100),
      pending: true,
    },
    201,
  )
})

assistant.get('/kb/imports', async (c) => {
  const rows = await c
    .get('db')
    .prepare(`SELECT id, filename, total, inserted, duplicates, invalid, created_at FROM faq_imports WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 20`)
    .bind(c.get('workspaceId'))
    .all()
  return privateJson(c, {
    items: (rows.results as Record<string, unknown>[]).map((row) => ({
      id: row.id,
      filename: row.filename,
      total: Number(row.total),
      inserted: Number(row.inserted),
      duplicates: Number(row.duplicates),
      invalid: Number(row.invalid),
      createdAt: Number(row.created_at),
    })),
  })
})

// Internal assistant: approved entries only.
assistant.post('/ask', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const { question } = await c.req.json<{ question?: string }>()
  const query = question?.trim().slice(0, 500) ?? ''
  if (!query) return c.json({ error: 'Ask a question first.' }, 400)
  const rows = await db.prepare(`SELECT * FROM kb_entries WHERE workspace_id = ? AND status = 'approved'`).bind(owner).all()
  const entries: MatchEntry[] = (rows.results as Record<string, unknown>[]).map((row) => {
    const entry = mapKbEntry(row)
    return { id: entry.id, category: entry.category, question: entry.question, answer: entry.answer, keywords: entry.keywords }
  })
  return privateJson(c, matchFaq(entries, query))
})
