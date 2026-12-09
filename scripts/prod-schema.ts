// Prints a production schema for a NEW, EMPTY D1 database as reviewable SQL.
// It does not connect to any database.
//
//   mkdir -p migrations
//   bun run scripts/prod-schema.ts > migrations/0001-initial-schema.sql
//
// Runtime migrations add missing columns one at a time, so the CREATE TABLE
// statements already contain most columns. This script drops the ALTERs whose
// column is already part of the CREATE TABLE, which is what makes the file
// applicable to an empty database in one pass.
//
// Review the file before applying it. DO NOT apply it without owner approval.
import { schemaSql } from '../src/worker/db'

const statements = schemaSql()
const creates = statements.filter((sql) => /^CREATE TABLE/i.test(sql.trim()))
const others = statements.filter((sql) => !/^CREATE TABLE/i.test(sql.trim()))

function columnExists(table: string, column: string): boolean {
  const create = creates.find((sql) => new RegExp(`^CREATE TABLE IF NOT EXISTS ${table}\\s`, 'i').test(sql.trim()))
  if (!create) return false
  return new RegExp(`(^|[\\s,(])${column}\\s`, 'i').test(create)
}

const neededAlters = others.filter((sql) => {
  const match = sql.trim().match(/^ALTER TABLE (\w+) ADD COLUMN (\w+)/i)
  if (!match) return !/^CREATE (TABLE|INDEX|UNIQUE INDEX)/i.test(sql.trim()) ? false : true
  return !columnExists(match[1], match[2])
})

const safe = [...creates, ...neededAlters]
process.stdout.write(`-- LeadPilot production schema for a NEW, EMPTY database.\n`)
process.stdout.write(`-- Generated from src/worker/db.ts: ${safe.length} statements.\n`)
process.stdout.write('-- Review this file before applying. Do not run against a database with data.\n\n')
for (const statement of safe) process.stdout.write(`${statement};\n\n`)
