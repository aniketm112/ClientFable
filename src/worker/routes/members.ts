import { Hono } from 'hono'

import { privateJson } from '../auth'
import { id, now } from '../db'
import type { AppContext } from '../env'
import { audit } from '../tenant'
import { planLimitProblem } from '../usage'
import type { WorkspaceInvite, WorkspaceMember, WorkspaceRole } from '../../shared/types'

export const members = new Hono<AppContext>()

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const ROLES = new Set<WorkspaceRole>(['business_admin', 'staff', 'viewer'])

function cleanRole(value: unknown): WorkspaceRole {
  return ROLES.has(value as WorkspaceRole) ? (value as WorkspaceRole) : 'staff'
}

async function activeAdminCount(db: D1Database, workspaceId: string): Promise<number> {
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM workspace_members WHERE workspace_id = ? AND role = 'business_admin' AND status = 'active'`)
    .bind(workspaceId)
    .first<{ n: number }>()
  return Number(row?.n ?? 0)
}

members.get('/', async (c) => {
  const db = c.get('db')
  const workspaceId = c.get('workspaceId')
  const [people, invites] = await db.batch([
    db
      .prepare(
        `SELECT m.user_sub, m.role, m.status, m.created_at, u.name, u.email
         FROM workspace_members m LEFT JOIN users u ON u.sub = m.user_sub
         WHERE m.workspace_id = ? ORDER BY m.role, u.name`,
      )
      .bind(workspaceId),
    db
      .prepare(
        `SELECT id, email, role, status, created_at FROM workspace_invites
         WHERE workspace_id = ? AND status = 'pending' ORDER BY created_at DESC`,
      )
      .bind(workspaceId),
  ])
  const items: WorkspaceMember[] = (people.results as Record<string, unknown>[]).map((row) => ({
    userSub: row.user_sub as string,
    name: (row.name as string | null) ?? null,
    email: (row.email as string | null) ?? null,
    role: cleanRole(row.role),
    status: (row.status as string) ?? 'active',
    createdAt: Number(row.created_at),
  }))
  const pending: WorkspaceInvite[] = (invites.results as Record<string, unknown>[]).map((row) => ({
    id: row.id as string,
    email: row.email as string,
    role: cleanRole(row.role),
    status: 'pending',
    createdAt: Number(row.created_at),
  }))
  return privateJson(c, { items, invites: pending })
})

// Invitations are matched server-side when the invited address signs in with a
// verified Freebuff account. No account is looked up or merged by email here.
members.post('/invite', async (c) => {
  const db = c.get('db')
  const workspaceId = c.get('workspaceId')
  const actor = c.get('user')
  const input = await c.req.json<{ email?: string; role?: string }>()
  const email = input.email?.trim().toLowerCase().slice(0, 320) ?? ''
  if (!EMAIL.test(email)) return c.json({ error: 'invalid_email', message: 'Enter a valid email address.' }, 400)
  const role = cleanRole(input.role)
  const existing = await db
    .prepare(`SELECT id FROM workspace_invites WHERE workspace_id = ? AND lower(email) = ? AND status = 'pending'`)
    .bind(workspaceId, email)
    .first<{ id: string }>()
  const t = now()
  if (existing) {
    await db.prepare(`UPDATE workspace_invites SET role = ?, created_at = ? WHERE id = ?`).bind(role, t, existing.id).run()
  } else {
    const workspace = await db.prepare(`SELECT plan FROM workspaces WHERE workspace_id = ?`).bind(workspaceId).first<{ plan: string }>()
    const planProblem = await planLimitProblem(db, workspaceId, workspace?.plan ?? 'starter', 'seats')
    if (planProblem) return c.json(planProblem, 402)
    await db
      .prepare(
        `INSERT INTO workspace_invites (id, workspace_id, email, role, status, invited_by, created_at)
         VALUES (?, ?, ?, ?, 'pending', ?, ?)`,
      )
      .bind(id(), workspaceId, email, role, actor.sub, t)
      .run()
  }
  await audit(db, {
    workspaceId,
    actorSub: actor.sub,
    actorEmail: c.get('email'),
    action: 'member.invited',
    target: email,
    detail: role,
  })
  const row = await db
    .prepare(`SELECT id, email, role, status, created_at FROM workspace_invites WHERE workspace_id = ? AND lower(email) = ? AND status = 'pending'`)
    .bind(workspaceId, email)
    .first<Record<string, unknown>>()
  return privateJson(
    c,
    {
      invite: row
        ? { id: row.id, email: row.email, role: cleanRole(row.role), status: 'pending', createdAt: Number(row.created_at) }
        : null,
    },
    201,
  )
})

members.patch('/:sub', async (c) => {
  const db = c.get('db')
  const workspaceId = c.get('workspaceId')
  const target = c.req.param('sub')
  const input = await c.req.json<{ role?: string }>()
  const role = cleanRole(input.role)
  const current = await db
    .prepare(`SELECT role, status FROM workspace_members WHERE workspace_id = ? AND user_sub = ?`)
    .bind(workspaceId, target)
    .first<{ role: string; status: string }>()
  if (!current) return c.json({ error: 'Not found.' }, 404)
  if (current.role === 'business_admin' && role !== 'business_admin' && (await activeAdminCount(db, workspaceId)) <= 1) {
    return c.json({ error: 'last_admin', message: 'A workspace needs at least one Business Admin.' }, 409)
  }
  await db
    .prepare(`UPDATE workspace_members SET role = ?, updated_at = ? WHERE workspace_id = ? AND user_sub = ?`)
    .bind(role, now(), workspaceId, target)
    .run()
  await audit(db, {
    workspaceId,
    actorSub: c.get('user').sub,
    actorEmail: c.get('email'),
    action: 'member.role_changed',
    target,
    detail: `${current.role} -> ${role}`,
  })
  return privateJson(c, { ok: true })
})

members.delete('/:sub', async (c) => {
  const db = c.get('db')
  const workspaceId = c.get('workspaceId')
  const target = c.req.param('sub')
  const current = await db
    .prepare(`SELECT role FROM workspace_members WHERE workspace_id = ? AND user_sub = ?`)
    .bind(workspaceId, target)
    .first<{ role: string }>()
  if (!current) return c.json({ error: 'Not found.' }, 404)
  if (current.role === 'business_admin' && (await activeAdminCount(db, workspaceId)) <= 1) {
    return c.json({ error: 'last_admin', message: 'A workspace needs at least one Business Admin.' }, 409)
  }
  await db.prepare(`DELETE FROM workspace_members WHERE workspace_id = ? AND user_sub = ?`).bind(workspaceId, target).run()
  await audit(db, {
    workspaceId,
    actorSub: c.get('user').sub,
    actorEmail: c.get('email'),
    action: 'member.removed',
    target,
  })
  return privateJson(c, { ok: true })
})

members.delete('/invites/:id', async (c) => {
  const db = c.get('db')
  const workspaceId = c.get('workspaceId')
  const inviteId = c.req.param('id')
  const row = await db
    .prepare(`SELECT email FROM workspace_invites WHERE id = ? AND workspace_id = ? AND status = 'pending'`)
    .bind(inviteId, workspaceId)
    .first<{ email: string }>()
  if (!row) return c.json({ error: 'Not found.' }, 404)
  await db.prepare(`UPDATE workspace_invites SET status = 'revoked' WHERE id = ? AND workspace_id = ?`).bind(inviteId, workspaceId).run()
  await audit(db, {
    workspaceId,
    actorSub: c.get('user').sub,
    actorEmail: c.get('email'),
    action: 'member.invite_revoked',
    target: row.email,
  })
  return privateJson(c, { ok: true })
})
