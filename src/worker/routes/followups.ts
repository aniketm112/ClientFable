import { Hono } from 'hono'

import { privateJson } from '../auth'
import { FOLLOWUP_SELECT, id, mapFollowUp, now } from '../db'
import type { AppContext } from '../env'
import { firstInvalidReference, invalidReference, optionalId } from '../references'
import { FOLLOWUP_CHANNELS, type FollowUpChannel } from '../../shared/types'

export const followups = new Hono<AppContext>()

const CHANNELS = new Set<string>(FOLLOWUP_CHANNELS)

/** Keeps a lead's next follow-up date in step with its open tasks. */
async function syncLeadFollowUp(db: D1Database, owner: string, leadId: string | null) {
  if (!leadId) return
  const next = await db
    .prepare(`SELECT MIN(due_at) AS d FROM followups WHERE workspace_id = ? AND lead_id = ? AND done_at IS NULL`)
    .bind(owner, leadId)
    .first<{ d: number | null }>()
  await db.prepare(`UPDATE leads SET follow_up_at = ?, updated_at = ? WHERE workspace_id = ? AND id = ?`).bind(next?.d ?? null, now(), owner, leadId).run()
}

followups.get('/', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const scope = c.req.query('scope') ?? 'all'
  const counsellorId = c.req.query('counsellorId') ?? ''
  const leadId = c.req.query('leadId') ?? ''
  const where: string[] = ['f.workspace_id = ?']
  const binds: unknown[] = [owner]
  if (scope === 'open') where.push('f.done_at IS NULL')
  if (scope === 'done') where.push('f.done_at IS NOT NULL')
  if (scope === 'overdue') {
    where.push('f.done_at IS NULL AND f.due_at < ?')
    binds.push(now())
  }
  if (counsellorId) {
    where.push('f.counsellor_id = ?')
    binds.push(counsellorId)
  }
  if (leadId) {
    where.push('f.lead_id = ?')
    binds.push(leadId)
  }
  const rows = await db
    .prepare(`${FOLLOWUP_SELECT} WHERE ${where.join(' AND ')} ORDER BY f.done_at IS NOT NULL, f.due_at ASC LIMIT 300`)
    .bind(...binds)
    .all()
  return privateJson(c, { items: (rows.results as Record<string, unknown>[]).map(mapFollowUp) })
})

type FollowUpInput = {
  leadId?: string | null
  counsellorId?: string | null
  channel?: string
  note?: string | null
  dueAt?: number
  done?: boolean
}

async function validateLead(db: D1Database, owner: string, leadId: string | null | undefined) {
  if (!leadId) return null
  const lead = await db.prepare(`SELECT id, counsellor_id FROM leads WHERE workspace_id = ? AND id = ?`).bind(owner, leadId).first<{ id: string; counsellor_id: string | null }>()
  return lead ?? null
}

followups.post('/', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const input = await c.req.json<FollowUpInput>()
  const leadId = optionalId(input.leadId)
  if (!leadId.ok) return invalidReference(c, 'lead')
  if (!leadId.value) return c.json({ error: 'Choose a lead for this follow-up.' }, 400)
  const lead = await validateLead(db, owner, leadId.value)
  if (!lead) return invalidReference(c, 'lead')
  const counsellor = optionalId(input.counsellorId)
  if (!counsellor.ok) return invalidReference(c, 'counsellor')
  const invalid = await firstInvalidReference(db, owner, [['counsellor', counsellor.value]])
  if (invalid) return invalidReference(c, invalid)
  const dueAt = Number(input.dueAt)
  if (!Number.isFinite(dueAt) || dueAt <= 0) return c.json({ error: 'Choose a follow-up date.' }, 400)
  const channel = (CHANNELS.has(input.channel ?? '') ? input.channel : 'call') as FollowUpChannel
  const followUpId = id()
  await db
    .prepare(`INSERT INTO followups (id, workspace_id, lead_id, counsellor_id, channel, note, due_at, done_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`)
    .bind(followUpId, owner, lead.id, counsellor.value || lead.counsellor_id, channel, input.note?.trim().slice(0, 500) || null, dueAt, now())
    .run()
  await syncLeadFollowUp(db, owner, lead.id)
  const row = await db.prepare(`${FOLLOWUP_SELECT} WHERE f.workspace_id = ? AND f.id = ?`).bind(owner, followUpId).first()
  return privateJson(c, { followUp: mapFollowUp(row as Record<string, unknown>) }, 201)
})

followups.patch('/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const followUpId = c.req.param('id')
  const input = await c.req.json<FollowUpInput>()
  const existing = await db.prepare(`SELECT * FROM followups WHERE workspace_id = ? AND id = ?`).bind(owner, followUpId).first<Record<string, unknown>>()
  if (!existing) return c.json({ error: 'Not found.' }, 404)

  if (input.dueAt !== undefined) {
    const dueAt = Number(input.dueAt)
    if (!Number.isFinite(dueAt) || dueAt <= 0) return c.json({ error: 'Choose a valid follow-up date.' }, 400)
  }
  if (input.done !== undefined && typeof input.done !== 'boolean') return c.json({ error: 'Invalid completion state.' }, 400)

  const done = input.done === undefined ? Boolean(existing.done_at) : input.done
  await db
    .prepare(`UPDATE followups SET note = ?, channel = ?, due_at = ?, done_at = ? WHERE workspace_id = ? AND id = ?`)
    .bind(
      input.note === undefined ? (existing.note as string | null) : input.note?.trim().slice(0, 500) || null,
      CHANNELS.has(input.channel ?? '') ? input.channel : (existing.channel as string),
      input.dueAt === undefined ? Number(existing.due_at) : Number(input.dueAt),
      done ? ((existing.done_at as number | null) ?? now()) : null,
      owner,
      followUpId,
    )
    .run()
  await syncLeadFollowUp(db, owner, (existing.lead_id as string | null) ?? null)
  const row = await db.prepare(`${FOLLOWUP_SELECT} WHERE f.workspace_id = ? AND f.id = ?`).bind(owner, followUpId).first()
  return privateJson(c, { followUp: mapFollowUp(row as Record<string, unknown>) })
})

followups.delete('/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const followUpId = c.req.param('id')
  const existing = await db.prepare(`SELECT lead_id FROM followups WHERE workspace_id = ? AND id = ?`).bind(owner, followUpId).first<{ lead_id: string | null }>()
  if (!existing) return privateJson(c, { ok: true })
  await db.prepare(`DELETE FROM followups WHERE workspace_id = ? AND id = ?`).bind(owner, followUpId).run()
  await syncLeadFollowUp(db, owner, existing.lead_id)
  return privateJson(c, { ok: true })
})
