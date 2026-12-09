/**
 * Turn a `wrangler d1 export` dump into a file that can be replayed into an
 * empty D1.
 *
 * Why this exists: wrangler's dump interleaves statements in table-creation
 * order, so an `INSERT INTO leads` can appear before `CREATE TABLE courses`, and
 * every `CREATE UNIQUE INDEX` comes after the data. SQLite raises
 * `no such table` / `foreign key mismatch` for that ordering, so the raw dump
 * cannot restore the database.
 *
 * The reorder is mechanical: all CREATE TABLE in dependency order, then all
 * indexes, then the INSERTs in the same dependency order. Parent keys declared
 * inline in CREATE TABLE (the six `UNIQUE (id, workspace_id)` keys) are already
 * available when the first row is written.
 *
 *   bun scripts/reorder-dump.ts leadpilot-20260101T021500Z.sql restore.sql
 *
 * Without an output path the reordered SQL is written to stdout.
 */
export type ReorderResult = { sql: string; warnings: string[] }

const CREATE_TABLE = /^CREATE TABLE (?:IF NOT EXISTS )?["`[]?([A-Za-z0-9_]+)/
const INSERT_INTO = /^INSERT INTO ["`[]?([A-Za-z0-9_]+)/
const REFERENCES = /REFERENCES\s+["`[]?([A-Za-z0-9_]+)/g

function tableName(statement: string): string {
  return CREATE_TABLE.exec(statement)?.[1] ?? ''
}

/** Dependency-first ordering with a stable tie-break (original create order). */
export function orderTables(statements: string[]): { order: string[]; warnings: string[] } {
  const warnings: string[] = []
  const names: string[] = []
  const deps = new Map<string, Set<string>>()
  for (const statement of statements) {
    const name = tableName(statement)
    if (!name) continue
    names.push(name)
    const refs = new Set([...statement.matchAll(REFERENCES)].map((match) => match[1]).filter(Boolean))
    refs.delete(name) // a self-reference needs no ordering
    deps.set(name, refs)
  }
  const known = new Set(names)
  for (const [name, refs] of deps) {
    for (const ref of refs) if (!known.has(ref)) warnings.push(`${name} references unknown table ${ref}`)
  }

  const order: string[] = []
  const placed = new Set<string>()
  let guard = names.length + 1
  while (order.length < names.length && guard > 0) {
    guard -= 1
    let progressed = false
    for (const name of names) {
      if (placed.has(name)) continue
      const refs = deps.get(name) ?? new Set<string>()
      const ready = [...refs].every((ref) => !known.has(ref) || placed.has(ref))
      if (!ready) continue
      order.push(name)
      placed.add(name)
      progressed = true
    }
    if (!progressed) {
      // A reference cycle (none exists today in the reviewed schema). Emit the
      // rest in creation order rather than dropping rows, and say so.
      const leftover = names.filter((name) => !placed.has(name))
      warnings.push(`reference cycle between ${leftover.join(', ')}; emitted in creation order`)
      order.push(...leftover)
      break
    }
  }
  return { order, warnings }
}

export function reorderDump(sql: string): ReorderResult {
  const lines = sql.split(/\r?\n/)
  const schema: string[] = []
  const indexes: string[] = []
  const data = new Map<string, string[]>()
  let pending: string[] | null = null

  for (const line of lines) {
    if (pending) {
      pending.push(line)
      if (/\);\s*$/.test(line)) {
        schema.push(pending.join('\n'))
        pending = null
      }
      continue
    }
    if (CREATE_TABLE.test(line)) {
      // Multi-line in a wrangler dump, but a hand-written dump may be one line.
      if (/\);\s*$/.test(line)) schema.push(line)
      else pending = [line]
      continue
    }
    if (/^CREATE (UNIQUE )?INDEX/i.test(line)) {
      indexes.push(line)
      continue
    }
    const insert = INSERT_INTO.exec(line)
    if (insert) {
      const list = data.get(insert[1]) ?? []
      list.push(line)
      data.set(insert[1], list)
      continue
    }
    // PRAGMA, comments, BEGIN/COMMIT and blank lines are rebuilt below.
  }
  if (pending) throw new Error('dump ends inside a CREATE TABLE statement')

  const { order, warnings } = orderTables(schema)
  const byName = new Map(schema.map((statement) => [tableName(statement), statement]))
  const orderedSchema = order.map((name) => byName.get(name) ?? '').filter(Boolean)

  const statements: string[] = ['PRAGMA defer_foreign_keys=TRUE;', '', '-- schema']
  for (const statement of orderedSchema) statements.push(`${statement};`)
  if (indexes.length) {
    statements.push('', '-- indexes')
    for (const index of indexes) statements.push(index.endsWith(';') ? index : `${index};`)
  }
  statements.push('', '-- data')
  for (const name of order) {
    for (const insert of data.get(name) ?? []) statements.push(insert)
  }
  // Data for a table the dump never created would be lost silently otherwise.
  for (const [name, rows] of data) {
    if (!byName.has(name)) {
      warnings.push(`kept ${rows.length} INSERT(s) for unknown table ${name}`)
      statements.push(...rows)
    }
  }
  return { sql: `${statements.join('\n')}\n`, warnings }
}

if (import.meta.main) {
  const input = process.argv[2]
  if (!input) {
    console.error('usage: bun scripts/reorder-dump.ts <dump.sql> [restore.sql]')
    process.exit(2)
  }
  const source = await Bun.file(input).text()
  const { sql: reordered, warnings } = reorderDump(source)
  for (const warning of warnings) console.error(`warning: ${warning}`)
  const output = process.argv[3]
  if (output) await Bun.write(output, reordered)
  else process.stdout.write(reordered)
  console.error(`reordered ${input}${output ? ` -> ${output}` : ''}`)
}
