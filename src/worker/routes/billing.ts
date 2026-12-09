import { Hono } from 'hono'

import { PLANS } from '../../shared/plans'
import { privateJson } from '../auth'
import type { AppContext } from '../env'
import { collectUsage } from '../usage'

/**
 * Read-only billing/entitlement view. No payment provider is connected, so this
 * never creates a charge, invoice or subscription. Plan changes are made by the
 * platform administrator.
 */
export const billing = new Hono<AppContext>()

billing.get('/billing', async (c) => {
  const db = c.get('db')
  const workspaceId = c.get('workspaceId')
  const row = await db.prepare(`SELECT plan FROM workspaces WHERE workspace_id = ?`).bind(workspaceId).first<{ plan: string }>()
  const summary = await collectUsage(db, workspaceId, row?.plan ?? 'starter')
  return privateJson(c, {
    ...summary,
    plans: Object.values(PLANS),
    notice:
      'Billing is not connected. Your plan and limits are enforced, but no payment can be taken. Ask the platform administrator to change plans.',
  })
})
