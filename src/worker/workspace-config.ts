import { industryProfile, stagesFor } from '../shared/industries'
import type { WorkspaceConfig } from '../shared/types'

type ConfigRow = { industry: string | null; stages: string | null }

/**
 * The single source of truth for how a workspace's CRM is presented. Industry
 * comes from the workspace row; stages may be overridden per workspace. Every
 * lead, analytics and UI decision that depends on "won" or "lost" reads it here.
 */
export async function loadConfig(db: D1Database, workspaceId: string): Promise<WorkspaceConfig> {
  const row = await db
    .prepare(`SELECT industry, stages FROM workspaces WHERE workspace_id = ?`)
    .bind(workspaceId)
    .first<ConfigRow>()
  const profile = industryProfile(row?.industry)
  return {
    industry: profile.key,
    industryLabel: profile.label,
    terminology: profile.terminology,
    labels: profile.labels,
    show: profile.show,
    fields: profile.fields,
    categories: profile.categories,
    sources: profile.sources,
    stages: stagesFor(profile.key, row?.stages),
    faqCategories: profile.faqCategories,
  }
}

export function wonStageKeys(config: WorkspaceConfig): string[] {
  return config.stages.filter((stage) => stage.kind === 'won').map((stage) => stage.key)
}

export function lostStageKeys(config: WorkspaceConfig): string[] {
  return config.stages.filter((stage) => stage.kind === 'lost').map((stage) => stage.key)
}

export function openStageKeys(config: WorkspaceConfig): string[] {
  return config.stages.filter((stage) => stage.kind === 'open').map((stage) => stage.key)
}

/** JSON array for `stage IN (SELECT value FROM json_each(?))`. */
export function stageKeysJson(keys: string[]): string {
  return JSON.stringify(keys)
}
