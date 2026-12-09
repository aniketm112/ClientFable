import { Hono } from 'hono'

import { ensureSchema, mapKbEntry } from '../db'
import { readJsonObject } from '../json-body'
import { clientIp, consumeRateLimit } from '../rate-limit'
import { planLimitProblem, recordPublicQuestion } from '../usage'
import { matchFaq, type MatchEntry } from '../faq-match'
import type { AppContext } from '../env'
import { industryProfile } from '../../shared/industries'

/**
 * Public, unauthenticated FAQ surface. A workspace is reachable only through an
 * explicitly enabled slug, and only approved entries are ever returned. No
 * session, internal note, lead or pending answer is exposed.
 */
export const publicFaq = new Hono<AppContext>()

// A visitor may be the first request in a fresh isolate, so the schema must be
// ready before any public query (there is no authenticated middleware here).
publicFaq.use('*', async (c, next) => {
  if (!c.env.DB) return c.json({ error: 'database_unavailable' }, 503)
  await ensureSchema(c.env.DB, c.env)
  await next()
})

type SiteRow = {
  workspace_id: string
  name: string
  industry: string
  contact_phone: string | null
  contact_email: string | null
  address: string | null
  timings: string | null
}

async function siteBySlug(db: D1Database, slug: string): Promise<SiteRow | null> {
  if (!/^[a-z0-9][a-z0-9-]{2,79}$/.test(slug)) return null
  const row = await db
    .prepare(
      `SELECT workspace_id, name, industry, contact_phone, contact_email, address, timings
       FROM workspaces
       WHERE public_faq_slug = ? AND public_faq_enabled = 1 AND status != 'suspended'`,
    )
    .bind(slug)
    .first<SiteRow>()
  return row ?? null
}

async function approvedEntries(db: D1Database, workspaceId: string, language: string): Promise<MatchEntry[]> {
  const rows = await db
    .prepare(
      `SELECT * FROM kb_entries
       WHERE workspace_id = ? AND status = 'approved' AND (? = '' OR language = ?)
       ORDER BY category, question`,
    )
    .bind(workspaceId, language, language)
    .all()
  return (rows.results as Record<string, unknown>[]).map((row) => {
    const entry = mapKbEntry(row)
    return { id: entry.id, category: entry.category, question: entry.question, answer: entry.answer, keywords: entry.keywords }
  })
}

function siteProfile(site: SiteRow) {
  const profile = industryProfile(site.industry)
  return {
    name: site.name,
    industry: profile.key,
    industryLabel: profile.label,
    terminology: profile.terminology,
    contact: { phone: site.contact_phone, email: site.contact_email, address: site.address, timings: site.timings },
  }
}

publicFaq.get('/faq/:slug', async (c) => {
  if (!c.env.DB) return c.json({ error: 'database_unavailable' }, 503)
  const db = c.env.DB
  const site = await siteBySlug(db, c.req.param('slug'))
  if (!site) return c.json({ error: 'not_found' }, 404)
  const entries = await approvedEntries(db, site.workspace_id, '')
  c.header('Cache-Control', 'public, max-age=60')
  return c.json({
    business: siteProfile(site),
    categories: [...new Set(entries.map((entry) => entry.category))],
    entries,
    total: entries.length,
  })
})

publicFaq.post('/faq/:slug/ask', async (c) => {
  if (!c.env.DB) return c.json({ error: 'database_unavailable' }, 503)
  const db = c.env.DB
  const slug = c.req.param('slug')
  // Best-effort per-isolate limit specific to the public chatbot. D1 is
  // deliberately not used for this: a hostile caller must not grow the DB.
  const limited = consumeRateLimit(`public-ask|${slug}|${clientIp(c.req.raw)}`, 20, 60_000)
  if (!limited.allowed) {
    c.header('Retry-After', String(limited.retryAfter))
    return c.json({ error: 'rate_limited', message: 'Too many questions. Please try again in a minute.' }, 429)
  }

  const site = await siteBySlug(db, slug)
  if (!site) return c.json({ error: 'not_found' }, 404)
  // A malformed, empty, oversized or non-JSON body is a 400/413/415 here, never
  // a 500 from a thrown JSON.parse.
  const parsed = await readJsonObject(c.req.raw)
  if (!parsed.ok) {
    c.header('Cache-Control', 'no-store')
    return c.json({ error: parsed.error, message: parsed.message }, parsed.status)
  }
  const input = parsed.value
  const question = typeof input.question === 'string' ? input.question.trim().slice(0, 500) : ''
  if (!question) return c.json({ error: 'question_required', message: 'Ask a question first.' }, 400)
  const language = typeof input.language === 'string' && /^[a-z]{2}$/.test(input.language) ? input.language : ''
  const plan = await db.prepare(`SELECT plan FROM workspaces WHERE workspace_id = ?`).bind(site.workspace_id).first<{ plan: string }>()
  const overLimit = await planLimitProblem(db, site.workspace_id, plan?.plan ?? 'starter', 'publicQuestions')
  if (overLimit) {
    // Never leak plan or billing details to an anonymous visitor.
    return c.json({ error: 'unavailable', message: 'This assistant is temporarily unavailable. Please contact the business directly.' }, 503)
  }
  const entries = await approvedEntries(db, site.workspace_id, language)
  const result = matchFaq(entries, question)
  await recordPublicQuestion(db, site.workspace_id)
  c.header('Cache-Control', 'no-store')
  return c.json({
    ...result,
    business: { name: site.name },
    contact: { phone: site.contact_phone, email: site.contact_email },
    // The public surface never claims a business fact it does not have.
    guidance: result.matched
      ? null
      : 'This has not been answered by the business yet. Please contact them directly and they can confirm.',
  })
})
