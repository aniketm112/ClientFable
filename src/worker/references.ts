import type { Context } from 'hono'

import type { AppContext } from './env'

/**
 * Workspace-scoped reference validation.
 *
 * Every foreign id a client supplies (companyId, contactId, dealId, leadId,
 * counsellorId) is checked against the server-resolved workspace before it is
 * written. The table names come from a fixed map, never from user input, and
 * D1 composite foreign keys enforce the same rule at the storage layer.
 */
const REFERENCE_TABLES = {
  company: 'companies',
  contact: 'contacts',
  deal: 'deals',
  lead: 'leads',
  counsellor: 'counsellors',
} as const

export type ReferenceKind = keyof typeof REFERENCE_TABLES
export type OptionalId = string | null | undefined

export type ParsedId = { ok: true; value: OptionalId } | { ok: false }

/**
 * Normalises an optional id. `undefined` means "not supplied" (leave as is),
 * `null` or an empty/blank string means "clear", a string is trimmed. Non-string
 * values and over-long ids are rejected rather than coerced.
 */
export function optionalId(value: unknown): ParsedId {
  if (value === undefined) return { ok: true, value: undefined }
  if (value === null) return { ok: true, value: null }
  if (typeof value !== 'string') return { ok: false }
  const trimmed = value.trim()
  if (!trimmed) return { ok: true, value: null }
  if (trimmed.length > 64) return { ok: false }
  return { ok: true, value: trimmed }
}

/**
 * Returns the first supplied reference that does not exist in this workspace.
 * Every id is checked independently, including when several are supplied
 * together; a foreign id and a nonexistent id are both simply "missing here".
 */
export async function firstInvalidReference(
  db: D1Database,
  workspaceId: string,
  references: [ReferenceKind, OptionalId][],
): Promise<ReferenceKind | null> {
  for (const [kind, id] of references) {
    if (!id) continue
    const row = await db
      .prepare(`SELECT id FROM ${REFERENCE_TABLES[kind]} WHERE workspace_id = ? AND id = ?`)
      .bind(workspaceId, id)
      .first()
    if (!row) return kind
  }
  return null
}

/** The single 400 response every endpoint returns for a bad reference. */
export function invalidReference(c: Context<AppContext>, kind: ReferenceKind) {
  return c.json(
    {
      error: 'invalid_reference',
      field: kind,
      message: 'That record does not exist in this workspace.',
    },
    400,
  )
}
