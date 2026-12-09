import type { MiddlewareHandler } from 'hono'
import type { FreebuffUser } from '@freebuff/auth'

import { authMode } from './auth'
import { id, now } from './db'
import type { AppContext } from './env'
import type { Permission, PlatformRole, WorkspaceRole } from '../shared/types'

// Every workspace-scoped capability the API knows about. Roles are fixed sets of
// these; a route guard names the one it needs, and the server decides. Browser
// state is never consulted for authorization.
export const PERMISSIONS = [
  'leads.read',
  'leads.write',
  'leads.delete',
  'followups.read',
  'followups.write',
  'counsellors.read',
  'counsellors.write',
  'courses.read',
  'courses.write',
  'kb.read',
  'kb.write',
  'whatsapp.read',
  'whatsapp.write',
  'insights.read',
  'records.read',
  'records.write',
  'files.read',
  'files.write',
  'settings.read',
  'settings.write',
  'members.manage',
  'data.export',
  'data.reset',
  'audit.read',
  'platform.manage',
] as const satisfies readonly Permission[]

const READ_ONLY = PERMISSIONS.filter((permission) => permission.endsWith('.read'))

export const ROLE_PERMISSIONS: Record<WorkspaceRole, ReadonlySet<Permission>> = {
  business_admin: new Set(PERMISSIONS.filter((permission) => permission !== 'platform.manage')),
  staff: new Set<Permission>([
    'leads.read',
    'leads.write',
    'followups.read',
    'followups.write',
    'counsellors.read',
    'courses.read',
    'kb.read',
    'whatsapp.read',
    'whatsapp.write',
    'insights.read',
    'records.read',
    'records.write',
    'files.read',
    'files.write',
    'settings.read',
    'audit.read',
  ]),
  // Platform staff who open a tenant they are not a member of get read-only
  // access; every such look is written to the audit log.
  viewer: new Set<Permission>(READ_ONLY),
}

export const WORKSPACE_ROLES: WorkspaceRole[] = ['business_admin', 'staff', 'viewer']

export function permissionsFor(role: WorkspaceRole): Permission[] {
  return [...ROLE_PERMISSIONS[role]]
}

export function hasPermission(role: WorkspaceRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission)
}

function adminList(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean)
}

type UserRow = {
  sub: string
  name: string | null
  email: string | null
  picture: string | null
  email_verified: number
  platform_role: string
  status: string
  created_at: number
  last_seen_at: number
}

/**
 * Decides the platform role for an account that already exists.
 *
 * The allow-list grants *and* revokes, but only while it is configured: if both
 * PLATFORM_ADMIN_SUBS and PLATFORM_ADMIN_EMAILS are empty, existing admins are
 * kept. Clearing both is an easy misconfiguration, and mass-demoting every
 * platform admin on the next request would lock the owner out of /platform.
 */
export function resolvePlatformRole(input: {
  existing: string | null | undefined
  wantsAdmin: boolean
  allowListConfigured: boolean
}): PlatformRole {
  if (input.wantsAdmin) return 'super_admin'
  if (input.allowListConfigured) return 'none'
  return input.existing === 'super_admin' ? 'super_admin' : 'none'
}

/**
 * Records the signed-in user and applies the explicitly configured platform
 * admin allow-list. The first account to sign in is never promoted: only a
 * matching PLATFORM_ADMIN_SUBS / PLATFORM_ADMIN_EMAILS entry grants the role.
 */
export async function ensureUser(
  db: D1Database,
  user: FreebuffUser,
  admins: { subs?: string; emails?: string },
): Promise<UserRow> {
  const existing = await db
    .prepare(`SELECT sub, name, email, picture, email_verified, platform_role, status, created_at, last_seen_at FROM users WHERE sub = ?`)
    .bind(user.sub)
    .first<UserRow>()
  const verified = user.email_verified === true
  const email = user.email?.trim().toLowerCase() || null
  const wantsAdmin =
    adminList(admins.subs).includes(user.sub.toLowerCase()) ||
    (verified && email !== null && adminList(admins.emails).includes(email))
  const t = now()
  if (!existing) {
    const role = wantsAdmin ? 'super_admin' : 'none'
    await db
      .prepare(
        `INSERT INTO users (sub, name, email, picture, email_verified, platform_role, status, created_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
      )
      .bind(user.sub, user.name ?? null, email, user.picture ?? null, verified ? 1 : 0, role, t, t)
      .run()
    await audit(db, {
      actorSub: user.sub,
      actorEmail: email,
      action: role === 'super_admin' ? 'platform.admin_bootstrapped' : 'user.created',
      target: user.sub,
    })
    return (await db.prepare(`SELECT * FROM users WHERE sub = ?`).bind(user.sub).first<UserRow>()) as UserRow
  }
  const allowListConfigured = adminList(admins.subs).length > 0 || adminList(admins.emails).length > 0
  const platformRole = resolvePlatformRole({ existing: existing.platform_role, wantsAdmin, allowListConfigured })
  await db
    .prepare(`UPDATE users SET name = ?, email = ?, picture = ?, email_verified = ?, platform_role = ?, last_seen_at = ? WHERE sub = ?`)
    .bind(user.name ?? existing.name, email ?? existing.email, user.picture ?? existing.picture, verified ? 1 : existing.email_verified, platformRole, t, user.sub)
    .run()
  if (existing.platform_role === 'super_admin' && platformRole !== 'super_admin') {
    // Revocation is audited so a lost admin sits in the same trail as a grant.
    await audit(db, {
      actorSub: user.sub,
      actorEmail: email ?? existing.email,
      action: 'platform.admin_revoked',
      target: user.sub,
      detail: 'no longer present in PLATFORM_ADMIN_SUBS / PLATFORM_ADMIN_EMAILS',
    })
  }
  return { ...existing, platform_role: platformRole, name: user.name ?? existing.name, email: email ?? existing.email, last_seen_at: t }
}

export async function audit(
  db: D1Database,
  entry: {
    workspaceId?: string | null
    actorSub: string
    actorEmail?: string | null
    action: string
    target?: string | null
    detail?: string | null
  },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO audit_log (id, workspace_id, actor_sub, actor_email, action, target, detail, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id(),
      entry.workspaceId ?? null,
      entry.actorSub,
      entry.actorEmail ?? null,
      entry.action,
      entry.target ?? null,
      entry.detail ? entry.detail.slice(0, 1000) : null,
      now(),
    )
    .run()
}

type MembershipRow = { workspace_id: string; role: string; status: string }

function normaliseRole(value: string): WorkspaceRole {
  return value === 'business_admin' || value === 'viewer' ? value : 'staff'
}

/** Turns pending invitations addressed to this verified email into memberships. */
async function acceptInvites(db: D1Database, user: UserRow): Promise<void> {
  if (!user.email || !Number(user.email_verified)) return
  const pending = await db
    .prepare(`SELECT id, workspace_id, role FROM workspace_invites WHERE lower(email) = lower(?) AND status = 'pending'`)
    .bind(user.email)
    .all<{ id: string; workspace_id: string; role: string }>()
  const rows = pending.results ?? []
  if (!rows.length) return
  const t = now()
  for (const invite of rows) {
    await db
      .prepare(
        `INSERT INTO workspace_members (workspace_id, user_sub, role, status, invited_by, created_at, updated_at)
         VALUES (?, ?, ?, 'active', NULL, ?, ?)
         ON CONFLICT(workspace_id, user_sub) DO UPDATE SET role = excluded.role, status = 'active', updated_at = excluded.updated_at`,
      )
      .bind(invite.workspace_id, user.sub, normaliseRole(invite.role), t, t)
      .run()
    await db.prepare(`UPDATE workspace_invites SET status = 'accepted', accepted_at = ? WHERE id = ?`).bind(t, invite.id).run()
    await audit(db, {
      workspaceId: invite.workspace_id,
      actorSub: user.sub,
      actorEmail: user.email,
      action: 'member.invite_accepted',
      target: user.sub,
    })
  }
}

async function provisionWorkspace(db: D1Database, user: UserRow): Promise<string> {
  const workspaceId = id()
  const t = now()
  const label = user.name?.trim() || user.email?.split('@')[0] || 'My business'
  await db.batch([
    db
      .prepare(
        `INSERT INTO workspaces (workspace_id, name, industry, status, plan, created_by, mode, created_at, updated_at)
         VALUES (?, ?, 'education', 'active', 'starter', ?, 'uninitialized', ?, ?)`,
      )
      .bind(workspaceId, label.slice(0, 60), user.sub, t, t),
    db
      .prepare(
        `INSERT INTO workspace_members (workspace_id, user_sub, role, status, created_at, updated_at)
         VALUES (?, ?, 'business_admin', 'active', ?, ?)`,
      )
      .bind(workspaceId, user.sub, t, t),
  ])
  await audit(db, { workspaceId, actorSub: user.sub, actorEmail: user.email, action: 'workspace.created', target: workspaceId })
  return workspaceId
}

type WorkspaceStatusRow = { workspace_id: string; status: string; industry: string }

/**
 * Resolves the tenant for this request on the server. A client may name a
 * workspace in x-workspace-id, but it is honoured only for a member (or a
 * read-only platform super admin, which is audited). Nobody can reach another
 * business by changing a header.
 */
export const withTenant: MiddlewareHandler<AppContext> = async (c, next) => {
  const db = c.get('db')
  const user = c.get('user')
  const stored = await ensureUser(db, user, { subs: c.env.PLATFORM_ADMIN_SUBS, emails: c.env.PLATFORM_ADMIN_EMAILS })
  if (stored.status === 'suspended') {
    return c.json({ error: 'account_suspended', message: 'This account is suspended. Contact the platform administrator.' }, 403)
  }
  await acceptInvites(db, stored)
  const platformRole: PlatformRole = stored.platform_role === 'super_admin' ? 'super_admin' : 'none'

  const requested = c.req.header('x-workspace-id')?.trim()
  let workspaceId: string | null = null
  let role: WorkspaceRole = 'viewer'
  let platformAccess = false

  if (requested) {
    const membership = await db
      .prepare(`SELECT workspace_id, role, status FROM workspace_members WHERE workspace_id = ? AND user_sub = ?`)
      .bind(requested, stored.sub)
      .first<MembershipRow>()
    if (membership && membership.status === 'active') {
      workspaceId = membership.workspace_id
      role = normaliseRole(membership.role)
    } else if (platformRole === 'super_admin') {
      const exists = await db.prepare(`SELECT workspace_id FROM workspaces WHERE workspace_id = ?`).bind(requested).first()
      if (!exists) return c.json({ error: 'workspace_not_found' }, 404)
      workspaceId = requested
      role = 'viewer'
      platformAccess = true
      await audit(db, {
        workspaceId,
        actorSub: stored.sub,
        actorEmail: stored.email,
        action: 'platform.workspace_accessed',
        target: workspaceId,
      })
    } else {
      return c.json({ error: 'forbidden', message: 'You do not have access to that workspace.' }, 403)
    }
  } else {
    // Prefer an active workspace, but never invent a new one just because the
    // user's only workspace is suspended: that request must be refused below,
    // not silently moved to empty data.
    const first = await db
      .prepare(
        `SELECT m.workspace_id, m.role FROM workspace_members m
         JOIN workspaces w ON w.workspace_id = m.workspace_id
         WHERE m.user_sub = ? AND m.status = 'active'
         ORDER BY (w.status = 'suspended'), m.created_at ASC LIMIT 1`,
      )
      .bind(stored.sub)
      .first<{ workspace_id: string; role: string }>()
    if (first) {
      workspaceId = first.workspace_id
      role = normaliseRole(first.role)
    } else if (platformRole === 'super_admin' || authMode(c.env, c.req.raw) === 'development') {
      // A platform admin always has a personal workspace for testing, and the
      // loopback development identity provisions one so the app runs locally.
      // A real signed-in account with no invitation gets nothing: controlled
      // onboarding means a Business Admin is created by the platform, never by
      // public sign-up.
      workspaceId = await provisionWorkspace(db, stored)
      role = 'business_admin'
    } else {
      return c.json(
        {
          error: 'workspace_pending',
          message: 'Your account is not attached to a business yet. Ask the platform administrator for an invitation.',
        },
        403,
      )
    }
  }

  const workspace = await db
    .prepare(`SELECT workspace_id, status, industry FROM workspaces WHERE workspace_id = ?`)
    .bind(workspaceId)
    .first<WorkspaceStatusRow>()
  if (!workspace) return c.json({ error: 'workspace_not_found' }, 404)
  if (workspace.status === 'suspended' && !platformAccess) {
    return c.json({ error: 'workspace_suspended', message: 'This workspace is suspended while billing or approval is resolved.' }, 403)
  }

  c.set('workspaceId', workspaceId)
  c.set('role', role)
  c.set('platformRole', platformRole)
  c.set('email', stored.email)
  c.set('platformAccess', platformAccess)
  await next()
}

/** Requires a capability for every request the guard covers. */
export function requirePermission(permission: Permission): MiddlewareHandler<AppContext> {
  return async (c, next) => {
    // Platform administration is granted by the explicit bootstrap list, not by
    // a workspace role. It never grants writes inside a tenant, which still runs
    // through the workspace role above (a platform visitor is a viewer).
    if (permission === 'platform.manage' && c.get('platformRole') === 'super_admin') return next()
    const role = c.get('role')
    if (!hasPermission(role, permission)) {
      return c.json({ error: 'forbidden', message: 'Your role does not allow this action.', permission }, 403)
    }
    await next()
  }
}

/**
 * Route-group guard: reads are open to any member, writes need `write`, deletes
 * additionally need `remove` when the group defines one.
 */
export function guard(options: { write: Permission; remove?: Permission }): MiddlewareHandler<AppContext> {
  return async (c, next) => {
    const method = c.req.method
    if (method === 'GET' || method === 'HEAD') return next()
    const needed = method === 'DELETE' && options.remove ? options.remove : options.write
    if (!hasPermission(c.get('role'), needed)) {
      return c.json({ error: 'forbidden', message: 'Your role does not allow this action.', permission: needed }, 403)
    }
    await next()
  }
}
