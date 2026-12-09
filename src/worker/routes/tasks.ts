import { Hono } from 'hono'

import { privateJson } from '../auth'
import { TASK_SELECT, id, mapTask, now } from '../db'
import type { AppContext } from '../env'
import { firstInvalidReference, invalidReference, optionalId } from '../references'

export const tasks = new Hono<AppContext>()

tasks.get('/', async (c) => {
  const rows = await c
    .get('db')
    .prepare(`${TASK_SELECT} WHERE t.workspace_id = ? ORDER BY t.done_at IS NOT NULL, t.due_at IS NULL, t.due_at ASC, t.created_at DESC LIMIT 300`)
    .bind(c.get('workspaceId'))
    .all()
  return privateJson(c, { items: (rows.results as Record<string, unknown>[]).map(mapTask) })
})

type TaskInput = { title?: string; dueAt?: number | null; done?: boolean; contactId?: string | null; dealId?: string | null }

tasks.post('/', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const input = await c.req.json<TaskInput>()
  const contact = optionalId(input.contactId)
  const deal = optionalId(input.dealId)
  if (!contact.ok) return invalidReference(c, 'contact')
  if (!deal.ok) return invalidReference(c, 'deal')
  const title = input.title?.trim().slice(0, 160)
  if (!title) return c.json({ error: 'Title is required.' }, 400)
  const invalid = await firstInvalidReference(db, owner, [
    ['contact', contact.value],
    ['deal', deal.value],
  ])
  if (invalid) return invalidReference(c, invalid)
  const taskId = id()
  await db
    .prepare(`INSERT INTO tasks (id, workspace_id, title, due_at, done_at, contact_id, deal_id, created_at) VALUES (?, ?, ?, ?, NULL, ?, ?, ?)`)
    .bind(taskId, owner, title, input.dueAt ?? null, contact.value ?? null, deal.value ?? null, now())
    .run()
  const row = await db.prepare(`${TASK_SELECT} WHERE t.workspace_id = ? AND t.id = ?`).bind(owner, taskId).first()
  return privateJson(c, { task: mapTask(row as Record<string, unknown>) }, 201)
})

tasks.patch('/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const taskId = c.req.param('id')
  const input = await c.req.json<TaskInput>()
  const contact = optionalId(input.contactId)
  const deal = optionalId(input.dealId)
  if (!contact.ok) return invalidReference(c, 'contact')
  if (!deal.ok) return invalidReference(c, 'deal')
  const existing = await db.prepare(`SELECT * FROM tasks WHERE workspace_id = ? AND id = ?`).bind(owner, taskId).first<Record<string, unknown>>()
  if (!existing) return c.json({ error: 'Not found.' }, 404)
  const invalid = await firstInvalidReference(db, owner, [
    ['contact', contact.value],
    ['deal', deal.value],
  ])
  if (invalid) return invalidReference(c, invalid)
  const title = (input.title ?? (existing.title as string)).trim().slice(0, 160)
  if (!title) return c.json({ error: 'Title is required.' }, 400)
  const doneAt = input.done === undefined ? (existing.done_at as number | null) : input.done ? now() : null
  await db
    .prepare(`UPDATE tasks SET title = ?, due_at = ?, done_at = ?, contact_id = ?, deal_id = ? WHERE workspace_id = ? AND id = ?`)
    .bind(
      title,
      input.dueAt === undefined ? (existing.due_at as number | null) : input.dueAt,
      doneAt,
      contact.value === undefined ? (existing.contact_id as string | null) : contact.value,
      deal.value === undefined ? (existing.deal_id as string | null) : deal.value,
      owner,
      taskId,
    )
    .run()
  const row = await db.prepare(`${TASK_SELECT} WHERE t.workspace_id = ? AND t.id = ?`).bind(owner, taskId).first()
  return privateJson(c, { task: mapTask(row as Record<string, unknown>) })
})

tasks.delete('/:id', async (c) => {
  await c.get('db').prepare(`DELETE FROM tasks WHERE workspace_id = ? AND id = ?`).bind(c.get('workspaceId'), c.req.param('id')).run()
  return privateJson(c, { ok: true })
})
