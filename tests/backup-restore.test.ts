import { describe, expect, test } from 'bun:test'

import { restoreWorkspace } from '../src/worker/restore'

/**
 * Restore contract: every table in the backup is rewritten inside the
 * server-resolved workspace, and the values written must match the exported
 * file. These tests use a recording D1 stub so no database is touched.
 */

type Bound = { sql: string; params: unknown[] }

function recordingDb() {
  const statements: Bound[] = []
  const db = {
    prepare(sql: string) {
      const stmt = {
        bind(...params: unknown[]) {
          statements.push({ sql, params })
          return stmt
        },
        async run() {
          return { success: true }
        },
        async first() {
          return null
        },
        async all() {
          return { results: [] }
        },
      }
      return stmt
    },
    async batch(items: unknown[]) {
      return items
    },
  }
  return { db: db as unknown as D1Database, statements }
}

function insertFor(statements: Bound[], table: string): Bound {
  const found = statements.find((entry) => entry.sql.startsWith(`INSERT INTO ${table} `))
  if (!found) throw new Error(`no insert for ${table}`)
  return found
}

describe('backup restore', () => {
  test('restores the camelCase course shape the backup endpoint exports', async () => {
    const { db, statements } = recordingDb()
    const result = await restoreWorkspace(db, 'ws-1', {
      version: 1,
      workspace: { id: 'ws-1' },
      // Exactly what GET /api/workspace/backup writes for courses (mapCourse).
      courses: [
        {
          id: 'c1',
          name: 'NEET Crash Course',
          fee: 25000,
          active: true,
          batchTimings: 'Mon/Wed 6pm',
          notes: 'Ten seats',
          createdAt: 1_700_000_000_000,
          updatedAt: 1_700_000_100_000,
        },
      ],
    })

    expect(result.restored.courses).toBe(1)
    const insert = insertFor(statements, 'courses')
    // workspace_id, id, name, fee, active, batch_timings, notes, created_at, updated_at
    expect(insert.params).toEqual([
      'ws-1',
      'c1',
      'NEET Crash Course',
      25000,
      1,
      'Mon/Wed 6pm',
      'Ten seats',
      1_700_000_000_000,
      1_700_000_100_000,
    ])
  })

  test('restores raw snake_case rows unchanged', async () => {
    const { db, statements } = recordingDb()
    await restoreWorkspace(db, 'ws-1', {
      version: 1,
      workspace: { id: 'ws-1' },
      leads: [
        {
          id: 'l1',
          student_name: 'Asha Rao',
          phone: '+91 90000 00000',
          stage: 'contacted',
          wa_consent: 1,
          created_at: 1_700_000_000_000,
          updated_at: 1_700_000_050_000,
        },
      ],
    })

    const insert = insertFor(statements, 'leads')
    expect(insert.params[0]).toBe('ws-1')
    expect(insert.params[1]).toBe('l1')
    expect(insert.params[2]).toBe('Asha Rao')
    expect(insert.params).toContain(1_700_000_000_000)
    expect(insert.params).toContain(1_700_000_050_000)
  })

  test('deletes only inside the resolved workspace before inserting', async () => {
    const { db, statements } = recordingDb()
    await restoreWorkspace(db, 'ws-1', {
      version: 1,
      workspace: { id: 'ws-1' },
      kbEntries: [{ id: 'k1', category: 'Fees', question: 'Fee?', answer: 'Yes' }],
    })

    const deletes = statements.filter((entry) => entry.sql.startsWith('DELETE FROM'))
    expect(deletes.length).toBe(1)
    expect(deletes[0].sql).toBe('DELETE FROM kb_entries WHERE workspace_id = ?')
    expect(deletes[0].params).toEqual(['ws-1'])
  })

  test('deletes children before parents and inserts parents before children', async () => {
    const { db, statements } = recordingDb()
    await restoreWorkspace(db, 'ws-1', {
      version: 1,
      workspace: { id: 'ws-1' },
      courses: [{ id: 'c1', name: 'Course' }],
      counsellors: [{ id: 'k1', name: 'Counsellor' }],
      leads: [{ id: 'l1', student_name: 'Student', phone: '9999999999', course_id: 'c1', counsellor_id: 'k1' }],
      leadNotes: [{ id: 'n1', lead_id: 'l1', body: 'note' }],
      followUps: [{ id: 'f1', lead_id: 'l1', due_at: 1 }],
      waQueue: [{ id: 'q1', lead_id: 'l1', body: 'draft' }],
    })

    const steps = statements.map((entry) => `${entry.sql.startsWith('DELETE') ? 'D' : 'I'}:${entry.sql.split(' ')[2]}`)
    const lastDelete = steps.map((step) => step.startsWith('D:')).lastIndexOf(true)
    const firstInsert = steps.map((step) => step.startsWith('I:')).indexOf(true)

    expect(lastDelete).toBeLessThan(firstInsert)
    expect(steps.indexOf('D:wa_queue')).toBeLessThan(steps.indexOf('D:leads'))
    expect(steps.indexOf('D:lead_notes')).toBeLessThan(steps.indexOf('D:leads'))
    expect(steps.indexOf('I:courses')).toBeLessThan(steps.indexOf('I:leads'))
    expect(steps.indexOf('I:counsellors')).toBeLessThan(steps.indexOf('I:leads'))
    expect(steps.indexOf('I:leads')).toBeLessThan(steps.indexOf('I:lead_notes'))
    expect(steps.indexOf('I:leads')).toBeLessThan(steps.indexOf('I:wa_queue'))
  })

  test('clamps values the schema CHECK constraints would reject', async () => {
    const { db, statements } = recordingDb()
    await restoreWorkspace(db, 'ws-1', {
      version: 1,
      workspace: { id: 'ws-1' },
      counsellors: [
        { id: 'k1', name: 'Bright', hue: 999, target: -5 },
        { id: 'k2', name: 'Dark', hue: -40, target: 10 },
      ],
      kbEntries: [{ id: 'e1', category: 'Fees', question: 'Q?', answer: 'A', status: 'draft' }],
    })

    const inserts = statements.filter((entry) => entry.sql.startsWith('INSERT INTO counsellors'))
    // workspace_id, id, name, email, phone, role, target, hue, active, created_at
    expect(inserts[0].params[6]).toBe(0)
    expect(inserts[0].params[7]).toBe(359)
    expect(inserts[1].params[7]).toBe(0)

    const kb = statements.find((entry) => entry.sql.startsWith('INSERT INTO kb_entries'))
    // an unrecognised FAQ state is reopened for review, never published
    expect(kb?.params[6]).toBe('pending')
  })

  test('refuses a backup from another workspace', async () => {
    const { db } = recordingDb()
    await expect(
      restoreWorkspace(db, 'ws-1', { version: 1, workspace: { id: 'ws-2' }, courses: [] }),
    ).rejects.toThrow('backup_workspace_mismatch')
  })

  test('refuses an unknown backup version and an empty backup', async () => {
    const { db } = recordingDb()
    await expect(restoreWorkspace(db, 'ws-1', { version: 2, workspace: { id: 'ws-1' } })).rejects.toThrow(
      'unsupported_backup_version',
    )
    await expect(restoreWorkspace(db, 'ws-1', { version: 1, workspace: { id: 'ws-1' } })).rejects.toThrow('empty_backup')
  })
})
