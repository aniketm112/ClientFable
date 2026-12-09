import { expect, test } from 'bun:test'

import { INDUSTRY_PROFILES, industryProfile, stagePipelineProblem, stagesFor } from '../src/shared/industries'
import { WORKSPACE_INDUSTRIES } from '../src/shared/types'

test('every supported industry has a complete, usable profile', () => {
  for (const { key } of WORKSPACE_INDUSTRIES) {
    const profile = INDUSTRY_PROFILES[key]
    expect(profile.key).toBe(key)
    expect(profile.label.length).toBeGreaterThan(2)
    expect(profile.terminology.lead.length).toBeGreaterThan(0)
    expect(profile.categories.length).toBeGreaterThan(0)
    expect(profile.sources.length).toBeGreaterThan(0)
    expect(profile.stages.length).toBeGreaterThanOrEqual(2)
    expect(profile.stages.some((stage) => stage.kind === 'won')).toBe(true)
    expect(profile.stages.some((stage) => stage.kind === 'lost')).toBe(true)
    expect(new Set(profile.stages.map((stage) => stage.key)).size).toBe(profile.stages.length)
  }
})

test('an unknown industry still falls back to a working profile', () => {
  expect(industryProfile('not-a-real-industry').key).toBe('other')
})

test('workspace stages come from the override only when it is valid', () => {
  const custom = JSON.stringify([{ key: 'visit', label: 'Visit', short: 'Visit', kind: 'won' }, { key: 'dead', label: 'Dead', short: 'Dead', kind: 'lost' }])
  expect(stagesFor('healthcare', custom).map((stage) => stage.key)).toEqual(['visit', 'dead'])
  expect(stagesFor('healthcare', '{"broken":true}').some((stage) => stage.key === 'appointment_scheduled')).toBe(true)
  expect(stagesFor('healthcare', null).some((stage) => stage.key === 'appointment_scheduled')).toBe(true)
})

test('pipeline validation requires unique keys and a won and lost stage', () => {
  expect(stagePipelineProblem(null)).not.toBeNull()
  expect(stagePipelineProblem([{ key: 'one', label: 'One', kind: 'open' }, { key: 'two', label: 'Two', kind: 'open' }])).toContain('won')
  expect(stagePipelineProblem([{ key: 'one', label: 'One', kind: 'won' }, { key: 'one', label: 'Again', kind: 'lost' }])).toContain('Duplicate')
  expect(
    stagePipelineProblem([
      { key: 'one', label: 'One', short: 'One', kind: 'won' },
      { key: 'two', label: 'Two', short: 'Two', kind: 'lost' },
    ]),
  ).toBeNull()
})
