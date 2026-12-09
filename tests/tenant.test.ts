import { expect, test } from 'bun:test'

import { PERMISSIONS, ROLE_PERMISSIONS, hasPermission, permissionsFor } from '../src/worker/tenant'

test('permission list is unique and complete', () => {
  expect(new Set(PERMISSIONS).size).toBe(PERMISSIONS.length)
  expect(PERMISSIONS).toContain('platform.manage')
  expect(PERMISSIONS).toContain('data.reset')
})

test('business admin runs a workspace but never the platform', () => {
  for (const permission of PERMISSIONS) {
    if (permission === 'platform.manage') {
      expect(hasPermission('business_admin', permission)).toBe(false)
    } else {
      expect(hasPermission('business_admin', permission)).toBe(true)
    }
  }
  expect(permissionsFor('business_admin')).not.toContain('platform.manage')
})

test('staff cannot delete leads, change settings, manage members or export data', () => {
  expect(hasPermission('staff', 'leads.read')).toBe(true)
  expect(hasPermission('staff', 'leads.write')).toBe(true)
  expect(hasPermission('staff', 'leads.delete')).toBe(false)
  expect(hasPermission('staff', 'settings.write')).toBe(false)
  expect(hasPermission('staff', 'members.manage')).toBe(false)
  expect(hasPermission('staff', 'data.export')).toBe(false)
  expect(hasPermission('staff', 'data.reset')).toBe(false)
  expect(hasPermission('staff', 'courses.write')).toBe(false)
  expect(hasPermission('staff', 'platform.manage')).toBe(false)
})

test('viewer is read-only', () => {
  for (const permission of ROLE_PERMISSIONS.viewer) {
    expect(permission.endsWith('.read')).toBe(true)
  }
  expect(hasPermission('viewer', 'leads.write')).toBe(false)
  expect(hasPermission('viewer', 'leads.read')).toBe(true)
})
