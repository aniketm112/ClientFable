import { describe, expect, test } from 'bun:test'

import { firstInvalidReference, optionalId, type OptionalId, type ReferenceKind } from '../src/worker/references'

/**
 * The validator is the single guard every CRM write uses. It must treat a
 * foreign-workspace id and a nonexistent id identically (both "missing here"),
 * check every supplied id independently, and never coerce a bad type.
 */

type Rows = Record<string, Set<string>>

function fakeDb(rows: Rows) {
  return {
    prepare(sql: string) {
      const table = /FROM (\w+)/.exec(sql)?.[1] ?? ''
      return {
        bind(workspaceId: string, id: string) {
          return {
            async first() {
              const key = `${workspaceId}|${table}`
              return rows[key]?.has(id) ? { id } : null
            },
          }
        },
      }
    },
  } as unknown as D1Database
}

function rowsFor(workspace: string, table: string, ids: string[]): Rows {
  return { [`${workspace}|${table}`]: new Set(ids) }
}

describe('optionalId', () => {
  test('distinguishes "not supplied" from "clear"', () => {
    expect(optionalId(undefined)).toEqual({ ok: true, value: undefined })
    expect(optionalId(null)).toEqual({ ok: true, value: null })
  })

  test('treats blank and whitespace-only strings as a clear', () => {
    expect(optionalId('')).toEqual({ ok: true, value: null })
    expect(optionalId('   ')).toEqual({ ok: true, value: null })
  })

  test('trims a real id', () => {
    expect(optionalId('  company-1  ')).toEqual({ ok: true, value: 'company-1' })
  })

  test('rejects non-string values instead of coercing them', () => {
    expect(optionalId(42).ok).toBe(false)
    expect(optionalId({}).ok).toBe(false)
    expect(optionalId(['id']).ok).toBe(false)
  })

  test('rejects over-long ids', () => {
    expect(optionalId('x'.repeat(65)).ok).toBe(false)
  })
})

describe('firstInvalidReference', () => {
  test('accepts a same-workspace reference', async () => {
    const db = fakeDb(rowsFor('ws-a', 'companies', ['co-a']))
    expect(await firstInvalidReference(db, 'ws-a', [['company', 'co-a']])).toBeNull()
  })

  test('rejects a foreign-workspace id as missing', async () => {
    // co-b exists, but only in ws-b.
    const db = fakeDb(rowsFor('ws-b', 'companies', ['co-b']))
    expect(await firstInvalidReference(db, 'ws-a', [['company', 'co-b']])).toBe('company')
  })

  test('rejects a nonexistent id the same way', async () => {
    const db = fakeDb(rowsFor('ws-a', 'companies', ['co-a']))
    expect(await firstInvalidReference(db, 'ws-a', [['company', 'does-not-exist']])).toBe('company')
  })

  test('checks every supplied reference independently', async () => {
    const db = fakeDb({ ...rowsFor('ws-a', 'companies', ['co-a']), ...rowsFor('ws-a', 'contacts', ['ct-a']) })
    expect(
      await firstInvalidReference(db, 'ws-a', [
        ['company', 'co-a'],
        ['contact', 'ct-foreign'],
      ]),
    ).toBe('contact')
  })

  test('reports the first missing reference in the order given', async () => {
    const db = fakeDb(rowsFor('ws-a', 'companies', ['co-a']))
    const references: [ReferenceKind, OptionalId][] = [
      ['company', 'nope'],
      ['contact', 'also-nope'],
    ]
    expect(await firstInvalidReference(db, 'ws-a', references)).toBe('company')
  })

  test('skips clear and not-supplied values', async () => {
    const db = fakeDb({})
    expect(
      await firstInvalidReference(db, 'ws-a', [
        ['company', null],
        ['contact', undefined],
      ]),
    ).toBeNull()
  })

  test('a workspace id from another tenant cannot satisfy a reference', async () => {
    const db = fakeDb(rowsFor('ws-b', 'deals', ['deal-1']))
    expect(
      await firstInvalidReference(db, 'ws-a', [
        ['deal', 'deal-1'],
        ['lead', 'lead-1'],
      ]),
    ).toBe('deal')
  })
})
