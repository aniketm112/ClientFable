// Production preflight: proves the reviewed SQL file matches the runtime schema,
// applies cleanly to a new empty database, and enforces the documented
// constraints. Uses an in-memory database only.
import { readFileSync } from 'node:fs'
import { Database } from 'bun:sqlite'

import { schemaSql } from '../src/worker/db'

const path = 'migrations/0001-initial-schema.sql'
const file = readFileSync(path, 'utf8')
const fileStatements = file
  .replace(/^--.*$/gm, '')
  .split(/;\s*(?:\r?\n\s*){2,}/)
  .map((sql) => sql.trim())
  .filter(Boolean)
const runtimeStatements = schemaSql().map((sql) => sql.trim())
const normalize = (sql: string) => sql.replace(/\s+/g, ' ').trim()

// The file intentionally omits ALTERs whose column is already in CREATE TABLE.
// Those are exactly the runtime ALTERs not present in the reviewed file.
const fileSet = new Set(fileStatements.map(normalize))
const runtimeSet = new Set(runtimeStatements.map(normalize))
const missingFromFile = runtimeStatements.filter((sql) => !fileSet.has(normalize(sql)))
const extraInFile = fileStatements.filter((sql) => !runtimeSet.has(normalize(sql)))
const omittedAlters = missingFromFile.filter((sql) => /^ALTER TABLE .* ADD COLUMN /i.test(sql))
const otherMissing = missingFromFile.filter((sql) => !/^ALTER TABLE .* ADD COLUMN /i.test(sql))

let failures = 0
function check(name: string, ok: boolean, detail?: unknown) {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail !== undefined ? ` :: ${JSON.stringify(detail).slice(0, 300)}` : ''}`)
  if (!ok) failures += 1
}
function info(name: string, value: unknown) {
  console.log(`INFO ${name}: ${JSON.stringify(value)}`)
}

check('every migration statement exists in the runtime schema', extraInFile.length === 0, extraInFile)
check('only duplicate-column ALTERs are omitted', otherMissing.length === 0, otherMissing)
check('no duplicate statements in the file', fileSet.size === fileStatements.length, {
  statements: fileStatements.length,
  unique: fileSet.size,
})
check(
  'file statements = runtime statements minus omitted duplicate-column ALTERs',
  fileStatements.length === runtimeStatements.length - omittedAlters.length,
  { file: fileStatements.length, runtime: runtimeStatements.length, omitted: omittedAlters.length },
)
check('file has the reviewed 61 statements', fileStatements.length === 61, fileStatements.length)

const db = new Database(':memory:')
db.exec('PRAGMA foreign_keys = ON')
db.exec(file)

const tables = db.query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as {
  name: string
}[]
const indexes = db
  .query("SELECT name, tbl_name, sql FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%' ORDER BY name")
  .all() as { name: string; tbl_name: string; sql: string | null }[]
const views = db.query("SELECT count(*) AS n FROM sqlite_master WHERE type IN ('view','trigger')").get() as { n: number }

check('24 tables created', tables.length === 24, tables.map((table) => table.name))
// 26 named indexes; the six parent keys live inside CREATE TABLE as UNIQUE
// constraints, which SQLite backs with auto-indexes (excluded from this count).
check('26 named indexes created', indexes.length === 26, indexes.length)
check('no views or triggers', Number(views.n) === 0, views)

type FkRow = { id: number; table: string; from: string; to: string; on_delete: string }
const fks: (FkRow & { child: string })[] = []
for (const table of tables) {
  const rows = db.query(`PRAGMA foreign_key_list(${table.name})`).all() as FkRow[]
  for (const row of rows) fks.push({ ...row, child: table.name })
}
const groups = new Map<string, (FkRow & { child: string })[]>()
for (const fk of fks) {
  const key = `${fk.child}#${fk.id}`
  groups.set(key, [...(groups.get(key) ?? []), fk])
}
// pragma_foreign_key_list returns one row per key column, so a composite
// constraint is two rows with the same id. Count constraints by grouping.
const constraints = [...groups.values()]
const composite = constraints.filter((group) => group.length > 1)
const compositeSetNull = composite.filter((group) => group.some((fk) => fk.on_delete === 'SET NULL'))

info('foreign key columns', fks.length)
info('foreign key constraints', constraints.length)
info('composite foreign keys', composite.length)
check('41 foreign key constraints are declared', constraints.length === 41, constraints.length)
check('all 17 cross-record references are composite (id, workspace_id)', composite.length === 17, composite.length)
check('no composite key uses SET NULL', compositeSetNull.length === 0, compositeSetNull.map((group) => group[0]?.child))

const singleWorkspaceFks = constraints.filter(
  (group) => group.length === 1 && group[0]?.from === 'workspace_id' && group[0]?.to === 'workspace_id',
)
const workspaceCascade = singleWorkspaceFks.filter((group) => group[0]?.on_delete === 'CASCADE')
const auditFk = singleWorkspaceFks.find((group) => group[0]?.child === 'audit_log')
// `workspaces` owns the key; every other table holding workspace_id must reference it.
const workspaceColumnTables = tables.filter(
  (table) =>
    table.name !== 'workspaces' &&
    (db.query(`PRAGMA table_info(${table.name})`).all() as { name: string }[]).some((column) => column.name === 'workspace_id'),
).length
check('every table with a workspace_id references workspaces once', singleWorkspaceFks.length === workspaceColumnTables, {
  fks: singleWorkspaceFks.length,
  tables: workspaceColumnTables,
})
check(
  'tenant rows cascade with the workspace, audit history does not',
  workspaceCascade.length === singleWorkspaceFks.length - 1 && auditFk?.[0]?.on_delete === 'SET NULL',
  { cascade: workspaceCascade.length, audit: auditFk?.[0]?.on_delete },
)

// The parent key must be UNIQUE on (id, workspace_id). It is declared inline so
// an exported dump carries it inside CREATE TABLE; `wrangler d1 export` writes
// standalone indexes after the data, and SQLite refuses a referencing insert
// when the parent key index does not exist yet.
const parentTables = ['companies', 'contacts', 'deals', 'leads', 'counsellors', 'courses']
function hasUniqueParentKey(table: string): boolean {
  const list = db.query(`PRAGMA index_list(${table})`).all() as { name: string; unique: number }[]
  return list.some((entry) => {
    if (!entry.unique) return false
    const columns = (db.query(`PRAGMA index_info(${entry.name})`).all() as { name: string }[]).map((column) => column.name)
    return columns.length === 2 && columns[0] === 'id' && columns[1] === 'workspace_id'
  })
}
const missingParentKeys = parentTables.filter((table) => !hasUniqueParentKey(table))
check('six composite parent keys are unique on (id, workspace_id)', missingParentKeys.length === 0, missingParentKeys)

const checksInSchema = tables.filter((table) =>
  String((db.query(`SELECT sql FROM sqlite_master WHERE type='table' AND name = ?`).get(table.name) as { sql: string }).sql).includes('CHECK'),
)
check('CHECK constraints are present on 11 tables', checksInSchema.length === 11, checksInSchema.map((table) => table.name))

function expectSqlError(name: string, sql: string) {
  try {
    db.exec(sql)
    check(name, false, 'statement unexpectedly succeeded')
  } catch (error) {
    check(name, error instanceof Error && /constraint failed|FOREIGN KEY|CHECK/i.test(error.message), error instanceof Error ? error.message : error)
  }
}

// Two tenants with one company each.
db.exec(`INSERT INTO workspaces (workspace_id, name, created_at) VALUES ('ws-a', 'A', 1), ('ws-b', 'B', 1)`)
db.exec(`INSERT INTO companies (id, workspace_id, name, created_at, updated_at) VALUES ('co-a', 'ws-a', 'A Co', 1, 1), ('co-b', 'ws-b', 'B Co', 1, 1)`)
db.exec(
  `INSERT INTO contacts (id, workspace_id, first_name, last_activity_at, created_at, updated_at)
   VALUES ('ct-a', 'ws-a', 'A', 1, 1, 1), ('ct-b', 'ws-b', 'B', 1, 1, 1)`,
)

expectSqlError('a contact cannot reference another workspace company', `UPDATE contacts SET company_id = 'co-b' WHERE id = 'ct-a'`)
expectSqlError('a company cannot be guessed into a foreign tenant', `UPDATE contacts SET company_id = 'missing' WHERE id = 'ct-a'`)
db.exec(`UPDATE contacts SET company_id = 'co-a' WHERE id = 'ct-a'`)
check('a same-workspace company reference is accepted', true)

expectSqlError('hue outside 0..359 is rejected', `UPDATE companies SET hue = 400 WHERE id = 'co-a'`)
expectSqlError('a negative deal value is rejected', `INSERT INTO deals (id, workspace_id, title, value, created_at, updated_at) VALUES ('d-bad', 'ws-a', 'x', -1, 1, 1)`)
expectSqlError('an unknown workspace id is rejected', `INSERT INTO companies (id, workspace_id, name, created_at, updated_at) VALUES ('co-x', 'ws-x', 'X', 1, 1)`)

// Deletion semantics: RESTRICT until the link is cleared, CASCADE for owned rows.
db.exec(`INSERT INTO courses (id, workspace_id, name, created_at, updated_at) VALUES ('cr-a', 'ws-a', 'Course', 1, 1)`)
db.exec(
  `INSERT INTO leads (id, workspace_id, student_name, phone, course, course_id, created_at, updated_at)
   VALUES ('l-a', 'ws-a', 'Student', '9999999999', 'Course', 'cr-a', 1, 1)`,
)
expectSqlError('a referenced course cannot be deleted', `DELETE FROM courses WHERE id = 'cr-a'`)
db.exec(`UPDATE leads SET course_id = NULL WHERE id = 'l-a'`)
db.exec(`DELETE FROM courses WHERE id = 'cr-a'`)
check('the course deletes after the link is cleared and the name snapshot stays', true)
const snapshot = db.query(`SELECT course FROM leads WHERE id = 'l-a'`).get() as { course: string }
check('the course-name snapshot survives course deletion', snapshot.course === 'Course', snapshot)

db.exec(`INSERT INTO lead_notes (id, workspace_id, lead_id, body, created_at) VALUES ('n-a', 'ws-a', 'l-a', 'note', 1)`)
db.exec(`DELETE FROM leads WHERE id = 'l-a'`)
const notes = db.query('SELECT count(*) AS n FROM lead_notes').get() as { n: number }
check('deleting a lead cascades its notes', Number(notes.n) === 0, notes)

const forbidden = runtimeStatements.filter((sql) => /^\s*(DROP|DELETE|UPDATE|INSERT|TRUNCATE)\b/i.test(sql))
check('no destructive or data statements', forbidden.length === 0, forbidden)

console.log(`\nSCHEMA PREFLIGHT: ${failures} failure(s)`)
if (failures) process.exit(1)
