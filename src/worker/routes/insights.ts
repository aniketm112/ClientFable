import { Hono } from 'hono'

import { privateJson } from '../auth'
import { COUNSELLOR_SELECT, FOLLOWUP_SELECT, LEAD_SELECT, mapCounsellor, mapFollowUp, mapLead, now } from '../db'
import type { AppContext } from '../env'
import type { LeadStage } from '../../shared/types'
import { loadConfig, lostStageKeys, openStageKeys, stageKeysJson, wonStageKeys } from '../workspace-config'
import type { StageDef } from '../../shared/industries'

// Dashboard and analytics aggregation. Workspace-scale data (hundreds of
// enquiries) is grouped in JS from one projection, which keeps the SQL simple.
export const insights = new Hono<AppContext>()

type LeadProjection = { stage: LeadStage; source: string; course: string | null; city: string | null; fee_value: number; created_at: number; converted_at: number | null }

const DAY = 86_400_000

async function loadLeads(db: D1Database, owner: string): Promise<LeadProjection[]> {
  const rows = await db
    .prepare(`SELECT stage, source, course, city, fee_value, created_at, converted_at FROM leads WHERE workspace_id = ?`)
    .bind(owner)
    .all<LeadProjection>()
  return rows.results.map((r) => ({ ...r, fee_value: Number(r.fee_value), created_at: Number(r.created_at) }))
}

function stageCounts(items: LeadProjection[], stages: StageDef[]) {
  return stages.map((s) => ({ stage: s.key, count: items.filter((item) => item.stage === s.key).length }))
}

function sourceBreakdown(items: LeadProjection[], won: Set<string>, lost: Set<string>) {
  const bySource = new Map<string, { count: number; converted: number; lost: number }>()
  for (const lead of items) {
    const row = bySource.get(lead.source) ?? { count: 0, converted: 0, lost: 0 }
    row.count++
    if (won.has(lead.stage)) row.converted++
    if (lost.has(lead.stage)) row.lost++
    bySource.set(lead.source, row)
  }
  return [...bySource.entries()]
    .map(([source, row]) => ({ source, ...row, rate: row.count ? row.converted / row.count : 0 }))
    .sort((a, b) => b.count - a.count)
}

function topCounts(items: LeadProjection[], key: 'course' | 'city') {
  const counts = new Map<string, number>()
  for (const lead of items) {
    const value = lead[key]
    if (!value) continue
    counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  return [...counts.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count)
}

insights.get('/dashboard', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const t = now()
  const config = await loadConfig(db, owner)
  const won = new Set(wonStageKeys(config))
  const lost = new Set(lostStageKeys(config))
  const openStages = new Set(openStageKeys(config))
  const [items, recent, upcoming, counsellorRows, openFollowUps, overdueFollowUps] = await Promise.all([
    loadLeads(db, owner),
    db.prepare(`${LEAD_SELECT} WHERE l.workspace_id = ? ORDER BY l.created_at DESC LIMIT 6`).bind(owner).all(),
    db
      .prepare(`${FOLLOWUP_SELECT} WHERE f.workspace_id = ? AND f.done_at IS NULL ORDER BY f.due_at ASC LIMIT 6`)
      .bind(owner)
      .all(),
    db
      .prepare(`${COUNSELLOR_SELECT} WHERE c.workspace_id = ? AND c.active = 1 ORDER BY converted_count DESC, c.name ASC LIMIT 5`)
      .bind(stageKeysJson([...won]), t, owner)
      .all(),
    db.prepare(`SELECT COUNT(*) AS n FROM followups WHERE workspace_id = ? AND done_at IS NULL`).bind(owner).first<{ n: number }>(),
    db.prepare(`SELECT COUNT(*) AS n FROM followups WHERE workspace_id = ? AND done_at IS NULL AND due_at < ?`).bind(owner, t).first<{ n: number }>(),
  ])

  const total = items.length
  const countStage = (stage: string) => (stage ? items.filter((i) => i.stage === stage).length : 0)
  const orderedOpen = config.stages.filter((stage) => stage.kind === 'open')
  const converted = items.filter((i) => won.has(i.stage)).length

  // Eight weekly buckets for the enquiry trend.
  const week = 7 * DAY
  const trendStart = t - week * 8
  const trend = Array.from({ length: 8 }, (_, i) => {
    const start = trendStart + i * week
    return {
      label: new Date(start).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
      leads: items.filter((lead) => lead.created_at >= start && lead.created_at < start + week).length,
      converted: items.filter((lead) => lead.converted_at !== null && lead.converted_at >= start && lead.converted_at < start + week).length,
    }
  })

  return privateJson(c, {
    kpis: {
      totalLeads: total,
      newLeads: countStage(orderedOpen[0]?.key ?? ''),
      contactedLeads: countStage(orderedOpen[1]?.key ?? ''),
      interestedLeads: countStage(orderedOpen[2]?.key ?? ''),
      convertedLeads: converted,
      pendingFollowUps: Number(openFollowUps?.n ?? 0),
      overdueFollowUps: Number(overdueFollowUps?.n ?? 0),
      conversionRate: total ? converted / total : 0,
      lostLeads: items.filter((i) => lost.has(i.stage)).length,
      pipelineValue: items.filter((i) => openStages.has(i.stage)).reduce((sum, i) => sum + i.fee_value, 0),
    },
    trend,
    funnel: stageCounts(items, config.stages),
    sources: sourceBreakdown(items, won, lost),
    counsellorPerformance: (counsellorRows.results as Record<string, unknown>[]).map((row) => {
      const counsellor = mapCounsellor(row)
      return {
        id: counsellor.id,
        name: counsellor.name,
        hue: counsellor.hue,
        leads: counsellor.leadCount,
        converted: counsellor.convertedCount,
        rate: counsellor.conversionRate,
        overdue: counsellor.overdueFollowUps,
      }
    }),
    recentLeads: (recent.results as Record<string, unknown>[]).map(mapLead),
    upcomingFollowUps: (upcoming.results as Record<string, unknown>[]).map(mapFollowUp),
  })
})

insights.get('/analytics', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const t = now()
  const config = await loadConfig(db, owner)
  const won = new Set(wonStageKeys(config))
  const lost = new Set(lostStageKeys(config))
  const openStages = new Set(openStageKeys(config))
  const [items, counsellorRows] = await Promise.all([
    loadLeads(db, owner),
    db
      .prepare(`${COUNSELLOR_SELECT} WHERE c.workspace_id = ? ORDER BY converted_count DESC, c.name ASC`)
      .bind(stageKeysJson([...won]), t, owner)
      .all(),
  ])

  const total = items.length
  const convertedItems = items.filter((i) => won.has(i.stage))
  const converted = convertedItems.length

  const start = new Date(t)
  start.setDate(1)
  start.setHours(0, 0, 0, 0)
  start.setMonth(start.getMonth() - 5)
  const monthly = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(start)
    d.setMonth(d.getMonth() + i)
    const key = `${d.getFullYear()}-${d.getMonth()}`
    const inMonth = (ts: number | null) => {
      if (ts === null) return false
      const date = new Date(ts)
      return `${date.getFullYear()}-${date.getMonth()}` === key
    }
    return {
      label: d.toLocaleDateString('en-IN', { month: 'short' }),
      leads: items.filter((item) => inMonth(item.created_at)).length,
      converted: convertedItems.filter((item) => inMonth(item.converted_at)).length,
    }
  })

  return privateJson(c, {
    totals: {
      leads: total,
      converted,
      lost: items.filter((i) => lost.has(i.stage)).length,
      conversionRate: total ? converted / total : 0,
      avgFee: converted ? Math.round(convertedItems.reduce((sum, i) => sum + i.fee_value, 0) / converted) : 0,
      pipelineValue: items.filter((i) => openStages.has(i.stage)).reduce((sum, i) => sum + i.fee_value, 0),
    },
    monthly,
    stages: stageCounts(items, config.stages),
    sources: sourceBreakdown(items, won, lost),
    counsellors: (counsellorRows.results as Record<string, unknown>[]).map((row) => {
      const counsellor = mapCounsellor(row)
      return {
        id: counsellor.id,
        name: counsellor.name,
        role: counsellor.role,
        hue: counsellor.hue,
        leads: counsellor.leadCount,
        converted: counsellor.convertedCount,
        rate: counsellor.conversionRate,
        openFollowUps: counsellor.openFollowUps,
        overdueFollowUps: counsellor.overdueFollowUps,
        target: counsellor.target,
      }
    }),
    courses: topCounts(items, 'course').slice(0, 6).map((row) => ({ course: row.value, count: row.count })),
    cities: topCounts(items, 'city').slice(0, 6).map((row) => ({ city: row.value, count: row.count })),
  })
})
