import { describe, expect, test } from 'bun:test'

import { PLANS, isPlanId, planFor } from '../src/shared/plans'
import { consumeRateLimit } from '../src/worker/rate-limit'
import { schemaAutoMigrate } from '../src/worker/db'
import { currentPeriod } from '../src/worker/usage'

describe('plans', () => {
  test('known plans expose every entitlement', () => {
    for (const plan of Object.values(PLANS)) {
      expect(plan.limits.leads).toBeGreaterThan(0)
      expect(plan.limits.seats).toBeGreaterThan(0)
      expect(plan.limits.faq).toBeGreaterThan(0)
      expect(plan.limits.publicQuestions).toBeGreaterThan(0)
    }
  })

  test('unknown or missing plan falls back to starter', () => {
    expect(planFor('enterprise').id).toBe('starter')
    expect(planFor(null).id).toBe('starter')
    expect(isPlanId('growth')).toBe(true)
    expect(isPlanId('Growth')).toBe(false)
  })
})

describe('rate limiter', () => {
  test('allows up to the limit and then reports retry seconds', () => {
    const key = `test-${crypto.randomUUID()}`
    expect(consumeRateLimit(key, 2, 60_000, 1_000).allowed).toBe(true)
    expect(consumeRateLimit(key, 2, 60_000, 1_000).allowed).toBe(true)
    const blocked = consumeRateLimit(key, 2, 60_000, 1_000)
    expect(blocked.allowed).toBe(false)
    if (!blocked.allowed) expect(blocked.retryAfter).toBeGreaterThan(0)
    expect(consumeRateLimit(key, 2, 60_000, 61_001).allowed).toBe(true)
  })
})

describe('schema migration safety', () => {
  test('production is locked unless explicitly overridden', () => {
    expect(schemaAutoMigrate({ ENVIRONMENT: 'production', SCHEMA_AUTO_MIGRATE: 'false' })).toBe(false)
    expect(schemaAutoMigrate({ ENVIRONMENT: 'production' })).toBe(false)
    expect(schemaAutoMigrate({ ENVIRONMENT: 'production', SCHEMA_AUTO_MIGRATE: 'true' })).toBe(true)
    expect(schemaAutoMigrate({})).toBe(true)
  })
})

describe('usage period', () => {
  test('uses a UTC month key', () => {
    expect(currentPeriod(Date.UTC(2026, 11, 7))).toBe('2026-12')
    expect(currentPeriod(Date.UTC(2027, 0, 1))).toBe('2027-01')
  })
})
