import { expect, test } from 'bun:test'

import { orderTables, reorderDump } from '../scripts/reorder-dump'

const DUMP = `PRAGMA defer_foreign_keys=TRUE;
CREATE TABLE leads (
    id TEXT PRIMARY KEY,
    course_id TEXT,
    FOREIGN KEY (course_id, workspace_id) REFERENCES courses(id, workspace_id) ON DELETE RESTRICT
);
INSERT INTO "leads" ("id","course_id") VALUES('l1','c1');
CREATE TABLE courses (
    id TEXT PRIMARY KEY,
    UNIQUE (id, workspace_id)
);
INSERT INTO "courses" ("id") VALUES('c1');
CREATE UNIQUE INDEX leads_tenant_key ON leads(id, workspace_id);
`

test('parents are emitted before children', () => {
  const { order } = orderTables([
    'CREATE TABLE leads (\n    FOREIGN KEY (id) REFERENCES courses(id)\n)',
    'CREATE TABLE courses (id TEXT)',
  ])
  expect(order).toEqual(['courses', 'leads'])
})

test('the reordered dump creates every table before any row, and parents first', () => {
  const { sql, warnings } = reorderDump(DUMP)
  expect(warnings).toEqual([])
  const courseCreate = sql.indexOf('CREATE TABLE courses')
  const leadCreate = sql.indexOf('CREATE TABLE leads')
  const index = sql.indexOf('CREATE UNIQUE INDEX')
  const firstInsert = sql.search(/^INSERT INTO/m)
  expect(courseCreate).toBeGreaterThan(-1)
  expect(leadCreate).toBeGreaterThan(-1)
  expect(courseCreate).toBeLessThan(firstInsert)
  expect(leadCreate).toBeLessThan(firstInsert)
  expect(index).toBeLessThan(firstInsert)
  expect(sql.indexOf('INSERT INTO "courses"')).toBeLessThan(sql.indexOf('INSERT INTO "leads"'))
  expect(sql.startsWith('PRAGMA defer_foreign_keys=TRUE;')).toBe(true)
})

test('statements are terminated and data is not dropped', () => {
  const { sql } = reorderDump(DUMP)
  expect(sql).toContain(');')
  expect(sql).toContain('CREATE UNIQUE INDEX leads_tenant_key ON leads(id, workspace_id);')
  expect(sql.match(/INSERT INTO/g)?.length).toBe(2)
})

test('a self-reference needs no ordering and an unknown parent is reported', () => {
  const self = reorderDump('CREATE TABLE nodes (\n    parent TEXT REFERENCES nodes(id),\n    id TEXT\n);\n')
  expect(self.warnings).toEqual([])
  expect(self.sql).toContain('CREATE TABLE nodes')

  const unknown = reorderDump('CREATE TABLE things (\n    x TEXT REFERENCES elsewhere(id)\n);\n')
  expect(unknown.warnings.join(' ')).toContain('unknown table elsewhere')
})

test('a reference cycle is reported instead of looping forever', () => {
  const { order, warnings } = orderTables([
    'CREATE TABLE a (\n    FOREIGN KEY (x) REFERENCES b(id)\n)',
    'CREATE TABLE b (\n    FOREIGN KEY (x) REFERENCES a(id)\n)',
  ])
  expect(order).toEqual(['a', 'b'])
  expect(warnings.join(' ')).toContain('reference cycle')
})

test('rows for a table that has no CREATE TABLE are kept and reported', () => {
  const { sql, warnings } = reorderDump('CREATE TABLE a (id TEXT);\nINSERT INTO "ghost" ("id") VALUES(\'g\');\n')
  expect(sql).toContain('INSERT INTO "ghost"')
  expect(warnings.join(' ')).toContain('unknown table ghost')
})
