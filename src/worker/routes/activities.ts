import { Hono } from 'hono'

import { privateJson } from '../auth'
import { ACTIVITY_SELECT, id, mapActivity, now } from '../db'
import type { AppContext } from '../env'
import { firstInvalidReference, invalidReference, optionalId } from '../references'

export const activities = new Hono<AppContext>()

const KINDS = new Set(['note', 'call', 'email', 'meeting'])

activities.post('/', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const input = await c.req.json<{ kind?: string; body?: string; contactId?: string | null; dealId?: string | null }>()
  const contact = optionalId(input.contactId)
  const deal = optionalId(input.dealId)
  if (!contact.ok) return invalidReference(c, 'contact')
  if (!deal.ok) return invalidReference(c, 'deal')
  const body = input.body?.trim().slice(0, 2000)
  if (!body) return c.json({ error: 'Write something first.' }, 400)
  const kind = KINDS.has(input.kind ?? '') ? (input.kind as string) : 'note'
  // Both ids are validated even when supplied together; the old else-if left a
  // foreign dealId unchecked whenever a contactId was present.
  const invalid = await firstInvalidReference(db, owner, [
    ['contact', contact.value],
    ['deal', deal.value],
  ])
  if (invalid) return invalidReference(c, invalid)
  const t = now()
  const activityId = id()
  let companyId: string | null = null
  if (contact.value) {
    const row = await db
      .prepare(`SELECT company_id FROM contacts WHERE workspace_id = ? AND id = ?`)
      .bind(owner, contact.value)
      .first<{ company_id: string | null }>()
    companyId = row?.company_id ?? null
  } else if (deal.value) {
    const row = await db
      .prepare(`SELECT company_id FROM deals WHERE workspace_id = ? AND id = ?`)
      .bind(owner, deal.value)
      .first<{ company_id: string | null }>()
    companyId = row?.company_id ?? null
  }
  const statements = [
    db
      .prepare(`INSERT INTO activities (id, workspace_id, kind, body, contact_id, deal_id, company_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(activityId, owner, kind, body, contact.value ?? null, deal.value ?? null, companyId, t),
  ]
  if (contact.value) {
    statements.push(
      db.prepare(`UPDATE contacts SET last_activity_at = ? WHERE workspace_id = ? AND id = ?`).bind(t, owner, contact.value),
    )
  }
  await db.batch(statements)
  const row = await db.prepare(`${ACTIVITY_SELECT} WHERE a.workspace_id = ? AND a.id = ?`).bind(owner, activityId).first()
  return privateJson(c, { activity: mapActivity(row as Record<string, unknown>) }, 201)
})

activities.delete('/:id', async (c) => {
  await c.get('db').prepare(`DELETE FROM activities WHERE workspace_id = ? AND id = ?`).bind(c.get('workspaceId'), c.req.param('id')).run()
  return privateJson(c, { ok: true })
})
