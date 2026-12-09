import { planFor, type Plan, type UsageMetric } from '../shared/plans'

export type Usage = Record<UsageMetric, number>

export type UsageSummary = {
  plan: Plan
  period: string
  usage: Usage
  paymentsConnected: false
}

/** UTC billing period, e.g. 2026-12. Public question counters reset monthly. */
export function currentPeriod(at = Date.now()): string {
  const date = new Date(at)
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

export async function collectUsage(db: D1Database, workspaceId: string, planId: string, at = Date.now()): Promise<UsageSummary> {
  const period = currentPeriod(at)
  const [leads, seats, invites, faq, questions] = await db.batch([
    db.prepare(`SELECT COUNT(*) AS n FROM leads WHERE workspace_id = ?`).bind(workspaceId),
    db.prepare(`SELECT COUNT(*) AS n FROM workspace_members WHERE workspace_id = ? AND status = 'active'`).bind(workspaceId),
    db.prepare(`SELECT COUNT(*) AS n FROM workspace_invites WHERE workspace_id = ? AND status = 'pending'`).bind(workspaceId),
    db.prepare(`SELECT COUNT(*) AS n FROM kb_entries WHERE workspace_id = ? AND status != 'archived'`).bind(workspaceId),
    db
      .prepare(`SELECT count FROM usage_counters WHERE workspace_id = ? AND metric = 'publicQuestions' AND period = ?`)
      .bind(workspaceId, period),
  ])
  const count = (result: D1Result<unknown>) => Number((result.results?.[0] as { n?: number } | undefined)?.n ?? 0)
  return {
    plan: planFor(planId),
    period,
    usage: {
      leads: count(leads),
      seats: count(seats) + count(invites),
      faq: count(faq),
      publicQuestions: Number((questions.results?.[0] as { count?: number } | undefined)?.count ?? 0),
    },
    paymentsConnected: false,
  }
}

export type LimitProblem = {
  error: 'plan_limit'
  metric: UsageMetric
  limit: number
  used: number
  message: string
}

/**
 * Server-side entitlement check. Every creation path calls this; the browser is
 * never trusted to enforce a plan. `additional` reserves capacity for imports
 * and multi-seat changes.
 */
export async function planLimitProblem(
  db: D1Database,
  workspaceId: string,
  planId: string,
  metric: UsageMetric,
  additional = 1,
): Promise<LimitProblem | null> {
  const summary = await collectUsage(db, workspaceId, planId)
  const limit = summary.plan.limits[metric]
  const used = summary.usage[metric]
  if (used + additional <= limit) return null
  const labels: Record<UsageMetric, string> = {
    leads: 'enquiries',
    seats: 'team seats',
    faq: 'FAQ answers',
    publicQuestions: 'public chatbot questions this month',
  }
  return {
    error: 'plan_limit',
    metric,
    limit,
    used,
    message: `Your ${summary.plan.label} plan includes ${limit.toLocaleString('en-IN')} ${labels[metric]}. Remove unused records or ask the platform administrator to change your plan.`,
  }
}

/** Counters used for monthly public usage; safe to call on every answered ask. */
export async function recordPublicQuestion(db: D1Database, workspaceId: string, at = Date.now()): Promise<void> {
  const period = currentPeriod(at)
  await db
    .prepare(
      `INSERT INTO usage_counters (workspace_id, metric, period, count, updated_at)
       VALUES (?, 'publicQuestions', ?, 1, ?)
       ON CONFLICT(workspace_id, metric, period) DO UPDATE SET count = count + 1, updated_at = excluded.updated_at`,
    )
    .bind(workspaceId, period, at)
    .run()
}
