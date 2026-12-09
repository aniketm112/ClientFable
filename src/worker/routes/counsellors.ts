import { Hono } from 'hono'

import { privateJson } from '../auth'
import { COUNSELLOR_SELECT, hueFor, id, mapCounsellor, now } from '../db'
import type { AppContext } from '../env'
import { loadConfig, stageKeysJson, wonStageKeys } from '../workspace-config'

export const counsellors = new Hono<AppContext>()

counsellors.get('/', async (c) => {
  const owner = c.get('workspaceId')
  const config = await loadConfig(c.get('db'), owner)
  const rows = await c
    .get('db')
    .prepare(`${COUNSELLOR_SELECT} WHERE c.workspace_id = ? ORDER BY c.active DESC, converted_count DESC, c.name ASC`)
    .bind(stageKeysJson(wonStageKeys(config)), now(), owner)
    .all()
  return privateJson(c, { items: (rows.results as Record<string, unknown>[]).map(mapCounsellor) })
})

type CounsellorInput = {
  name?: string
  email?: string | null
  phone?: string | null
  role?: string
  target?: number
  active?: boolean
}

function clean(input: CounsellorInput) {
  return {
    name: input.name?.trim().slice(0, 80) ?? '',
    email: input.email?.trim().slice(0, 160) || null,
    phone: input.phone?.trim().slice(0, 30) || null,
    role: input.role?.trim().slice(0, 60) || 'Counsellor',
    target: Math.max(0, Math.min(500, Math.round(Number(input.target) || 0))),
    active: input.active === undefined ? true : Boolean(input.active),
  }
}

counsellors.post('/', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const body = clean(await c.req.json<CounsellorInput>())
  if (!body.name) return c.json({ error: 'Name is required.' }, 400)
  const counsellorId = id()
  await db
    .prepare(`INSERT INTO counsellors (id, workspace_id, name, email, phone, role, target, hue, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(counsellorId, owner, body.name, body.email, body.phone, body.role, body.target || 30, hueFor(body.name), body.active ? 1 : 0, now())
    .run()
  const config = await loadConfig(db, owner)
  const row = await db
    .prepare(`${COUNSELLOR_SELECT} WHERE c.workspace_id = ? AND c.id = ?`)
    .bind(stageKeysJson(wonStageKeys(config)), now(), owner, counsellorId)
    .first()
  return privateJson(c, { counsellor: mapCounsellor(row as Record<string, unknown>) }, 201)
})

counsellors.patch('/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const counsellorId = c.req.param('id')
  const input = await c.req.json<CounsellorInput>()
  const existing = await db.prepare(`SELECT * FROM counsellors WHERE workspace_id = ? AND id = ?`).bind(owner, counsellorId).first<Record<string, unknown>>()
  if (!existing) return c.json({ error: 'Not found.' }, 404)
  const body = clean({
    name: input.name ?? (existing.name as string),
    email: input.email === undefined ? (existing.email as string | null) : input.email,
    phone: input.phone === undefined ? (existing.phone as string | null) : input.phone,
    role: input.role ?? (existing.role as string),
    target: input.target === undefined ? Number(existing.target) : input.target,
    active: input.active === undefined ? Boolean(Number(existing.active)) : input.active,
  })
  if (!body.name) return c.json({ error: 'Name is required.' }, 400)
  await db
    .prepare(`UPDATE counsellors SET name = ?, email = ?, phone = ?, role = ?, target = ?, active = ? WHERE workspace_id = ? AND id = ?`)
    .bind(body.name, body.email, body.phone, body.role, body.target, body.active ? 1 : 0, owner, counsellorId)
    .run()
  const config = await loadConfig(db, owner)
  const row = await db
    .prepare(`${COUNSELLOR_SELECT} WHERE c.workspace_id = ? AND c.id = ?`)
    .bind(stageKeysJson(wonStageKeys(config)), now(), owner, counsellorId)
    .first()
  return privateJson(c, { counsellor: mapCounsellor(row as Record<string, unknown>) })
})

counsellors.delete('/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const counsellorId = c.req.param('id')
  const existing = await db.prepare(`SELECT id FROM counsellors WHERE workspace_id = ? AND id = ?`).bind(owner, counsellorId).first()
  if (!existing) return privateJson(c, { ok: true })
  // Removing someone who still owns enquiries would quietly orphan the
  // follow-up work, so the team must reassign first.
  const assigned = await db
    .prepare(`SELECT COUNT(*) AS n FROM leads WHERE workspace_id = ? AND counsellor_id = ?`)
    .bind(owner, counsellorId)
    .first<{ n: number }>()
  const leadCount = Number(assigned?.n ?? 0)
  if (leadCount > 0) {
    return c.json(
      {
        error: 'counsellor_has_leads',
        message: `Reassign this counsellor's ${leadCount} enquir${leadCount === 1 ? 'y' : 'ies'} before removing them.`,
      },
      409,
    )
  }
  await db.batch([
    // Leads are reassigned before deletion (the guard above), so only follow-up
    // links remain to clear before the row can go.
    db.prepare(`UPDATE followups SET counsellor_id = NULL WHERE workspace_id = ? AND counsellor_id = ?`).bind(owner, counsellorId),
    db.prepare(`DELETE FROM counsellors WHERE workspace_id = ? AND id = ?`).bind(owner, counsellorId),
  ])
  return privateJson(c, { ok: true })
})
