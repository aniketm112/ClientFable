import { Hono } from 'hono'

import { privateJson } from '../auth'
import { id, now } from '../db'
import type { AppContext } from '../env'
import { audit } from '../tenant'
import { WORKSPACE_INDUSTRIES, type WorkspaceIndustry } from '../../shared/types'
import { isPlanId } from '../../shared/plans'

// Platform Super Admin API. Access is granted by requirePermission('platform.manage')
// in index.ts, which only the explicitly bootstrapped platform role holds. Every
// list here spans all tenants, so each response is audited when it touches one
// business's records.
export const platform = new Hono<AppContext>()

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const INDUSTRIES = new Set(WORKSPACE_INDUSTRIES.map((entry) => entry.key))
const STATUSES = new Set(['active', 'pending', 'suspended'])

function industry(value: unknown): WorkspaceIndustry {
  return INDUSTRIES.has(value as WorkspaceIndustry) ? (value as WorkspaceIndustry) : 'education'
}

platform.get('/overview', async (c) => {
  const db = c.get('db')
  const [workspaces, users, leads, pending, suspended] = await db.batch([
    db.prepare(`SELECT COUNT(*) AS n FROM workspaces`),
    db.prepare(`SELECT COUNT(*) AS n FROM users WHERE status = 'active'`),
    db.prepare(`SELECT COUNT(*) AS n FROM leads`),
    db.prepare(`SELECT COUNT(*) AS n FROM workspaces WHERE status = 'pending'`),
    db.prepare(`SELECT COUNT(*) AS n FROM workspaces WHERE status = 'suspended'`),
  ])
  const count = (result: D1Result) => Number((result.results[0] as { n: number }).n)
  return privateJson(c, {
    workspaces: count(workspaces),
    activeWorkspaces: count(workspaces) - count(pending) - count(suspended),
    pendingWorkspaces: count(pending),
    suspendedWorkspaces: count(suspended),
    users: count(users),
    leads: count(leads),
    // Billing is not connected yet; nothing is reported as revenue.
    subscriptions: { active: 0, pastDue: 0, cancelled: 0, mrr: 0, billingConfigured: false },
  })
})

platform.get('/workspaces', async (c) => {
  const db = c.get('db')
  const q = (c.req.query('q') ?? '').trim()
  const status = c.req.query('status') ?? ''
  const where = ['1 = 1']
  const binds: unknown[] = []
  if (q) {
    where.push('w.name LIKE ?')
    binds.push(`%${q.replace(/[%_]/g, '')}%`)
  }
  if (STATUSES.has(status)) {
    where.push('w.status = ?')
    binds.push(status)
  }
  const rows = await db
    .prepare(
      `SELECT w.workspace_id, w.name, w.industry, w.status, w.plan, w.mode, w.created_at, w.updated_at,
         (SELECT COUNT(*) FROM workspace_members m WHERE m.workspace_id = w.workspace_id) AS members,
         (SELECT COUNT(*) FROM leads l WHERE l.workspace_id = w.workspace_id) AS leads,
         (SELECT COUNT(*) FROM workspace_invites i WHERE i.workspace_id = w.workspace_id AND i.status = 'pending') AS pending_invites
       FROM workspaces w WHERE ${where.join(' AND ')}
       ORDER BY w.created_at DESC LIMIT 200`,
    )
    .bind(...binds)
    .all<Record<string, unknown>>()
  return privateJson(c, {
    items: (rows.results ?? []).map((row) => ({
      id: row.workspace_id,
      name: row.name,
      industry: row.industry,
      status: row.status,
      plan: row.plan,
      mode: row.mode,
      members: Number(row.members ?? 0),
      leads: Number(row.leads ?? 0),
      pendingInvites: Number(row.pending_invites ?? 0),
      createdAt: Number(row.created_at),
      updatedAt: row.updated_at === null ? null : Number(row.updated_at),
    })),
  })
})

platform.post('/workspaces', async (c) => {
  const db = c.get('db')
  const actor = c.get('user')
  const input = await c.req.json<{ name?: string; industry?: string; adminEmail?: string }>()
  const name = input.name?.trim().slice(0, 60) ?? ''
  if (!name) return c.json({ error: 'name_required', message: 'Enter the business name.' }, 400)
  const adminEmail = input.adminEmail?.trim().toLowerCase().slice(0, 320) ?? ''
  if (adminEmail && !EMAIL.test(adminEmail)) return c.json({ error: 'invalid_email', message: 'Enter a valid admin email address.' }, 400)
  const workspaceId = id()
  const t = now()
  const statements = [
    db
      .prepare(
        `INSERT INTO workspaces (workspace_id, name, industry, status, plan, created_by, mode, created_at, updated_at)
         VALUES (?, ?, ?, 'active', 'starter', ?, 'uninitialized', ?, ?)`,
      )
      .bind(workspaceId, name, industry(input.industry), actor.sub, t, t),
  ]
  if (adminEmail) {
    statements.push(
      db
        .prepare(
          `INSERT INTO workspace_invites (id, workspace_id, email, role, status, invited_by, created_at)
           VALUES (?, ?, ?, 'business_admin', 'pending', ?, ?)`,
        )
        .bind(id(), workspaceId, adminEmail, actor.sub, t),
    )
  }
  await db.batch(statements)
  await audit(db, {
    workspaceId,
    actorSub: actor.sub,
    actorEmail: c.get('email'),
    action: 'platform.workspace_created',
    target: workspaceId,
    detail: `${name} (${industry(input.industry)})${adminEmail ? `, admin invite ${adminEmail}` : ''}`,
  })
  return privateJson(c, { workspace: { id: workspaceId, name }, invite: adminEmail ? { email: adminEmail, role: 'business_admin' } : null }, 201)
})

platform.patch('/workspaces/:id', async (c) => {
  const db = c.get('db')
  const actor = c.get('user')
  const workspaceId = c.req.param('id')
  const existing = await db
    .prepare(`SELECT name, industry, status, plan FROM workspaces WHERE workspace_id = ?`)
    .bind(workspaceId)
    .first<{ name: string; industry: string; status: string; plan: string }>()
  if (!existing) return c.json({ error: 'Not found.' }, 404)
  const input = await c.req.json<{ name?: string; industry?: string; status?: string; plan?: string }>()
  const name = input.name === undefined ? existing.name : input.name.trim().slice(0, 60)
  if (!name) return c.json({ error: 'name_required', message: 'Enter the business name.' }, 400)
  const status = input.status && STATUSES.has(input.status) ? input.status : existing.status
  const nextIndustry = input.industry === undefined ? existing.industry : industry(input.industry)
  if (input.plan !== undefined && !isPlanId(input.plan)) {
    return c.json({ error: 'invalid_plan', message: 'Choose Starter, Growth or Scale.' }, 400)
  }
  const plan = input.plan ?? existing.plan
  await db
    .prepare(`UPDATE workspaces SET name = ?, industry = ?, status = ?, plan = ?, updated_at = ? WHERE workspace_id = ?`)
    .bind(name, nextIndustry, status, plan, now(), workspaceId)
    .run()
  await audit(db, {
    workspaceId,
    actorSub: actor.sub,
    actorEmail: c.get('email'),
    action: status !== existing.status ? `platform.workspace_${status}` : 'platform.workspace_updated',
    target: workspaceId,
    detail: `name=${name}; industry=${nextIndustry}; plan=${plan}`,
  })
  if (plan !== existing.plan) {
    await db
      .prepare(`INSERT INTO billing_events (id, workspace_id, actor_sub, actor_email, action, detail, created_at) VALUES (?, ?, ?, ?, 'plan.changed', ?, ?)`)
      .bind(id(), workspaceId, actor.sub, c.get('email'), `${existing.plan} -> ${plan}`, now())
      .run()
  }
  return privateJson(c, { ok: true })
})

platform.get('/users', async (c) => {
  const db = c.get('db')
  const q = (c.req.query('q') ?? '').trim()
  const like = `%${q.replace(/[%_]/g, '')}%`
  const rows = await db
    .prepare(
      `SELECT u.sub, u.name, u.email, u.platform_role, u.status, u.created_at, u.last_seen_at,
         (SELECT COUNT(*) FROM workspace_members m WHERE m.user_sub = u.sub) AS memberships
       FROM users u
       WHERE (? = '' OR u.name LIKE ? OR u.email LIKE ?)
       ORDER BY u.created_at DESC LIMIT 200`,
    )
    .bind(q, like, like)
    .all<Record<string, unknown>>()
  return privateJson(c, {
    items: (rows.results ?? []).map((row) => ({
      sub: row.sub,
      name: row.name,
      email: row.email,
      platformRole: row.platform_role,
      status: row.status,
      memberships: Number(row.memberships ?? 0),
      createdAt: Number(row.created_at),
      lastSeenAt: Number(row.last_seen_at),
    })),
  })
})

platform.patch('/users/:sub', async (c) => {
  const db = c.get('db')
  const actor = c.get('user')
  const target = c.req.param('sub')
  const input = await c.req.json<{ status?: string; platformRole?: string }>()
  if (
    target === actor.sub &&
    ((input.status && input.status !== 'active') || (input.platformRole && input.platformRole !== 'super_admin'))
  ) {
    return c.json({ error: 'cannot_change_own_access', message: 'You cannot suspend or demote your own platform account.' }, 409)
  }
  const existing = await db.prepare(`SELECT status, platform_role FROM users WHERE sub = ?`).bind(target).first<{ status: string; platform_role: string }>()
  if (!existing) return c.json({ error: 'Not found.' }, 404)
  if (input.platformRole && (await isOnlySuperAdmin(db, target)) && input.platformRole !== 'super_admin') {
    return c.json({ error: 'last_platform_admin', message: 'At least one platform administrator must remain.' }, 409)
  }
  const status = input.status === 'active' || input.status === 'suspended' ? input.status : existing.status
  const platformRole = input.platformRole === 'super_admin' || input.platformRole === 'none' ? input.platformRole : existing.platform_role
  await db.prepare(`UPDATE users SET status = ?, platform_role = ? WHERE sub = ?`).bind(status, platformRole, target).run()
  await audit(db, {
    actorSub: actor.sub,
    actorEmail: c.get('email'),
    action: status !== existing.status ? `platform.user_${status}` : 'platform.user_updated',
    target,
    detail: `platform_role=${platformRole}`,
  })
  return privateJson(c, { ok: true })
})

async function isOnlySuperAdmin(db: D1Database, sub: string): Promise<boolean> {
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM users WHERE platform_role = 'super_admin' AND sub != ?`)
    .bind(sub)
    .first<{ n: number }>()
  return Number(row?.n ?? 0) === 0
}

platform.get('/audit', async (c) => {
  const db = c.get('db')
  const workspaceId = c.req.query('workspaceId') ?? ''
  const rows = await db
    .prepare(
      `SELECT id, workspace_id, actor_sub, actor_email, action, target, detail, created_at
       FROM audit_log WHERE (? = '' OR workspace_id = ?)
       ORDER BY created_at DESC LIMIT 200`,
    )
    .bind(workspaceId, workspaceId)
    .all<Record<string, unknown>>()
  return privateJson(c, {
    items: (rows.results ?? []).map((row) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      actorSub: row.actor_sub,
      actorEmail: row.actor_email,
      action: row.action,
      target: row.target,
      detail: row.detail,
      createdAt: Number(row.created_at),
    })),
  })
})
