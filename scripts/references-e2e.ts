// Endpoint-level checks for R-3 (workspace-scoped reference validation) and for
// the composite foreign keys that back it up.
//
// Runs against a disposable local dev server and disposable dev identities.
// Never point this at production: it creates and deletes test data.
//
//   npx wrangler dev --config wrangler.e2e.jsonc --port 8791 --local --persist-to .wrangler/e2e
//   BASE_URL=http://127.0.0.1:8791 bun scripts/references-e2e.ts
const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:8791'
let passed = 0
let failed = 0

function check(name: string, condition: unknown, detail?: unknown) {
  if (condition) {
    passed += 1
    console.log(`PASS ${name}`)
  } else {
    failed += 1
    console.log(`FAIL ${name}${detail === undefined ? '' : ` :: ${JSON.stringify(detail).slice(0, 400)}`}`)
  }
}

async function call(path: string, options: { sub?: string; method?: string; body?: unknown; workspace?: string } = {}) {
  const headers: Record<string, string> = { accept: 'application/json', origin: BASE }
  if (options.sub) headers['x-dev-user'] = options.sub
  if (options.workspace) headers['x-workspace-id'] = options.workspace
  if (options.body !== undefined) headers['content-type'] = 'application/json'
  const response = await fetch(`${BASE}${path}`, {
    method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  })
  const text = await response.text()
  let data: unknown = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = text
  }
  return { status: response.status, data: data as Record<string, any> }
}

async function upload(path: string, fields: Record<string, string>, sub: string) {
  const form = new FormData()
  form.set('file', new File([new Uint8Array([1, 2, 3, 4])], 'note.txt', { type: 'text/plain' }))
  for (const [key, value] of Object.entries(fields)) form.set(key, value)
  const response = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { origin: BASE, 'x-dev-user': sub },
    body: form,
  })
  const text = await response.text()
  let data: unknown = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = text
  }
  return { status: response.status, data: data as Record<string, any> }
}

function isInvalidReference(result: { status: number; data: Record<string, any> }, field: string) {
  return result.status === 400 && result.data?.error === 'invalid_reference' && result.data?.field === field
}

const suffix = Date.now().toString(36)
const userA = `rfa-${suffix}`
const userB = `rfb-${suffix}`
const digits = String(Date.now()).slice(-9)

const meA = await call('/api/me', { sub: userA })
const meB = await call('/api/me', { sub: userB })
const wsA = meA.data?.workspace?.id as string
const wsB = meB.data?.workspace?.id as string
check('two disposable identities get separate workspaces', Boolean(wsA) && Boolean(wsB) && wsA !== wsB, { wsA, wsB })

// The first authenticated request creates the throwaway schema; /api/health only
// reports readiness and never migrates.
const health = await call('/api/health')
check('health reports the disposable schema ready', health.status === 200 && health.data?.schema === 'ready', health.data)

await call('/api/setup/complete', { sub: userA, body: {} })
await call('/api/setup/complete', { sub: userB, body: {} })

// --- tenant B owns the records that A must never link -------------------------
const bCompany = await call('/api/companies', { sub: userB, body: { name: `B Co ${suffix}` } })
const bContact = await call('/api/contacts', { sub: userB, body: { firstName: 'Bea', companyId: bCompany.data?.company?.id } })
const bDeal = await call('/api/deals', { sub: userB, body: { title: 'B deal', companyId: bCompany.data?.company?.id } })
const bLead = await call('/api/leads', { sub: userB, body: { studentName: 'B Student', phone: `8${digits}` } })
const bCounsellor = await call('/api/counsellors', { sub: userB, body: { name: `B Counsellor ${suffix}` } })
check(
  'tenant B created its own records',
  [bCompany, bContact, bDeal, bLead, bCounsellor].every((result) => result.status === 201),
  [bCompany.status, bContact.status, bDeal.status, bLead.status, bCounsellor.status],
)
const bIds = {
  company: bCompany.data?.company?.id as string,
  contact: bContact.data?.contact?.id as string,
  deal: bDeal.data?.deal?.id as string,
  lead: bLead.data?.lead?.id as string,
  counsellor: bCounsellor.data?.counsellor?.id as string,
}

// --- tenant A owns the records used for the valid cases -----------------------
const aCompany = await call('/api/companies', { sub: userA, body: { name: `A Co ${suffix}` } })
const aCompanyId = aCompany.data?.company?.id as string
const aContact = await call('/api/contacts', { sub: userA, body: { firstName: 'Ava', companyId: aCompanyId } })
const aContactId = aContact.data?.contact?.id as string
const aContactWithCompany = await call('/api/contacts', { sub: userA, body: { firstName: 'Avery', companyId: aCompanyId } })
const aContactWithCompanyId = aContactWithCompany.data?.contact?.id as string
const aDeal = await call('/api/deals', { sub: userA, body: { title: 'A deal', companyId: aCompanyId, contactId: aContactId } })
const aDealId = aDeal.data?.deal?.id as string
const aCounsellor = await call('/api/counsellors', { sub: userA, body: { name: `A Counsellor ${suffix}` } })
const aCounsellorId = aCounsellor.data?.counsellor?.id as string
const aCourse = await call('/api/courses', { sub: userA, body: { name: `A Course ${suffix}`, fee: 1000 } })
const aCourseId = aCourse.data?.course?.id as string
const aLead = await call('/api/leads', {
  sub: userA,
  body: { studentName: 'A Student', phone: `7${digits}`, courseId: aCourseId, counsellorId: aCounsellorId },
})
const aLeadId = aLead.data?.lead?.id as string
check(
  'tenant A created its own records',
  Boolean(aCompanyId && aContactId && aDealId && aCounsellorId && aCourseId && aLeadId),
  { aCompany, aContact, aDeal, aCounsellor, aCourse, aLead },
)

// --- contacts -----------------------------------------------------------------
const contactForeign = await call('/api/contacts', { sub: userA, body: { firstName: 'Bad', companyId: bIds.company } })
check('POST contacts rejects a foreign company', isInvalidReference(contactForeign, 'company'), contactForeign.data)

const contactMissing = await call('/api/contacts', { sub: userA, body: { firstName: 'Bad', companyId: '00000000-0000-4000-8000-000000000000' } })
check('POST contacts rejects a nonexistent company', isInvalidReference(contactMissing, 'company'), contactMissing.data)

const contactBadType = await call('/api/contacts', { sub: userA, body: { firstName: 'Bad', companyId: 42 } })
check('POST contacts rejects a non-string companyId', contactBadType.status === 400, contactBadType.data)

const contactValid = await call('/api/contacts', { sub: userA, body: { firstName: 'Valid', companyId: aCompanyId } })
check('POST contacts accepts a same-workspace company', contactValid.status === 201 && contactValid.data?.contact?.companyId === aCompanyId, contactValid.data)

const contactPatch = await call(`/api/contacts/${aContactId}`, { sub: userA, method: 'PATCH', body: { companyId: bIds.company } })
check('PATCH contacts rejects a foreign company', isInvalidReference(contactPatch, 'company'), contactPatch.data)

const contactAfter = await call(`/api/contacts/${aContactId}`, { sub: userA })
check('PATCH was refused without changing the link', contactAfter.data?.contact?.companyId === aCompanyId, contactAfter.data?.contact)

const contactClear = await call(`/api/contacts/${aContactId}`, { sub: userA, method: 'PATCH', body: { companyId: null } })
check('PATCH contacts can clear the link', contactClear.status === 200 && contactClear.data?.contact?.companyId === null, contactClear.data)

// --- deals --------------------------------------------------------------------
const dealForeignCompany = await call('/api/deals', { sub: userA, body: { title: 'Bad', companyId: bIds.company } })
check('POST deals rejects a foreign company', isInvalidReference(dealForeignCompany, 'company'), dealForeignCompany.data)

const dealForeignContact = await call('/api/deals', { sub: userA, body: { title: 'Bad', contactId: bIds.contact } })
check('POST deals rejects a foreign contact', isInvalidReference(dealForeignContact, 'contact'), dealForeignContact.data)

const dealMixed = await call('/api/deals', { sub: userA, body: { title: 'Bad', companyId: aCompanyId, contactId: bIds.contact } })
check('POST deals checks both ids when both are supplied', isInvalidReference(dealMixed, 'contact'), dealMixed.data)

const dealValid = await call('/api/deals', { sub: userA, body: { title: 'Valid deal', companyId: aCompanyId, contactId: aContactId } })
check('POST deals accepts same-workspace references', dealValid.status === 201, dealValid.data)
const dealValidId = dealValid.data?.deal?.id as string

const dealPatch = await call(`/api/deals/${dealValidId}`, { sub: userA, method: 'PATCH', body: { contactId: bIds.contact } })
check('PATCH deals rejects a foreign contact', isInvalidReference(dealPatch, 'contact'), dealPatch.data)

const dealAfter = await call(`/api/deals/${dealValidId}`, { sub: userA })
check('the deal keeps its original contact after the refused patch', dealAfter.data?.deal?.contactId === aContactId, dealAfter.data?.deal)

// --- tasks --------------------------------------------------------------------
const taskForeignContact = await call('/api/tasks', { sub: userA, body: { title: 'Bad', contactId: bIds.contact } })
check('POST tasks rejects a foreign contact', isInvalidReference(taskForeignContact, 'contact'), taskForeignContact.data)

const taskForeignDeal = await call('/api/tasks', { sub: userA, body: { title: 'Bad', dealId: bIds.deal } })
check('POST tasks rejects a foreign deal', isInvalidReference(taskForeignDeal, 'deal'), taskForeignDeal.data)

const taskBoth = await call('/api/tasks', { sub: userA, body: { title: 'Bad', contactId: aContactId, dealId: bIds.deal } })
check('POST tasks checks both ids', isInvalidReference(taskBoth, 'deal'), taskBoth.data)

const taskValid = await call('/api/tasks', { sub: userA, body: { title: 'Valid task', contactId: aContactId, dealId: aDealId } })
check('POST tasks accepts same-workspace references', taskValid.status === 201, taskValid.data)
const taskId = taskValid.data?.task?.id as string

const taskPatch = await call(`/api/tasks/${taskId}`, { sub: userA, method: 'PATCH', body: { dealId: bIds.deal } })
check('PATCH tasks rejects a foreign deal', isInvalidReference(taskPatch, 'deal'), taskPatch.data)

// --- activities ---------------------------------------------------------------
const activityBothIds = await call('/api/activities', {
  sub: userA,
  body: { kind: 'note', body: 'Bad activity', contactId: aContactId, dealId: bIds.deal },
})
check('POST activities validates dealId even when contactId is valid', isInvalidReference(activityBothIds, 'deal'), activityBothIds.data)

const activityValid = await call('/api/activities', {
  sub: userA,
  body: { kind: 'note', body: 'Valid activity', contactId: aContactWithCompanyId, dealId: aDealId },
})
check(
  'POST activities accepts a same-workspace contact and deal',
  activityValid.status === 201 &&
    activityValid.data?.activity?.companyId === aCompanyId &&
    activityValid.data?.activity?.dealId === aDealId,
  activityValid.data,
)

const activityForeignContact = await call('/api/activities', { sub: userA, body: { body: 'Bad', contactId: bIds.contact } })
check('POST activities rejects a foreign contact', isInvalidReference(activityForeignContact, 'contact'), activityForeignContact.data)

// --- follow-ups ---------------------------------------------------------------
const followUpBadCounsellor = await call('/api/followups', {
  sub: userA,
  body: { leadId: aLeadId, counsellorId: bIds.counsellor, dueAt: Date.now() + 86_400_000 },
})
check('POST followups rejects a foreign counsellor', isInvalidReference(followUpBadCounsellor, 'counsellor'), followUpBadCounsellor.data)

const followUpBadLead = await call('/api/followups', {
  sub: userA,
  body: { leadId: bIds.lead, dueAt: Date.now() + 86_400_000 },
})
check('POST followups rejects a foreign lead', isInvalidReference(followUpBadLead, 'lead'), followUpBadLead.data)

const followUpValid = await call('/api/followups', {
  sub: userA,
  body: { leadId: aLeadId, counsellorId: aCounsellorId, dueAt: Date.now() + 86_400_000 },
})
check('POST followups accepts a same-workspace lead and counsellor', followUpValid.status === 201, followUpValid.data)

// --- files --------------------------------------------------------------------
const fileForeign = await upload('/api/files', { companyId: bIds.company }, userA)
check('POST files rejects a foreign company', isInvalidReference(fileForeign, 'company'), fileForeign.data)

const fileValid = await upload('/api/files', { companyId: aCompanyId }, userA)
check('POST files accepts a same-workspace company', fileValid.status === 201, fileValid.data)

// --- deletion behaviour matches the product ----------------------------------
const deleteCourse = await call(`/api/courses/${aCourseId}`, { sub: userA, method: 'DELETE' })
const leadAfterCourse = await call(`/api/leads/${aLeadId}`, { sub: userA })
check('a course can be deleted after its links are cleared', deleteCourse.status === 200, deleteCourse.data)
check(
  'the lead keeps the course-name snapshot and loses only the id',
  leadAfterCourse.data?.lead?.courseId === null && leadAfterCourse.data?.lead?.course === `A Course ${suffix}`,
  leadAfterCourse.data?.lead,
)

const deleteAssigned = await call(`/api/counsellors/${aCounsellorId}`, { sub: userA, method: 'DELETE' })
check('a counsellor with assigned leads is not deleted', deleteAssigned.status === 409 && deleteAssigned.data?.error === 'counsellor_has_leads', deleteAssigned.data)

const reassign = await call(`/api/leads/${aLeadId}`, { sub: userA, method: 'PATCH', body: { counsellorId: null } })
check('the lead can be reassigned', reassign.status === 200 && reassign.data?.lead?.counsellorId === null, reassign.data?.lead)

const deleteCounsellor = await call(`/api/counsellors/${aCounsellorId}`, { sub: userA, method: 'DELETE' })
check('the counsellor deletes once unassigned', deleteCounsellor.status === 200, deleteCounsellor.data)

const leadAfterCounsellor = await call(`/api/leads/${aLeadId}`, { sub: userA })
check('the lead survives with the assignment cleared', leadAfterCounsellor.data?.lead?.counsellorId === null, leadAfterCounsellor.data?.lead)

// --- backup, restore and clear under constraints ------------------------------
const backup = await call('/api/workspace/backup', { sub: userA })
check('backup includes the workspace id and lead rows', backup.status === 200 && backup.data?.workspace?.id === wsA && Array.isArray(backup.data?.leads), {
  status: backup.status,
  workspace: backup.data?.workspace?.id,
})

const probe = await call('/api/leads', { sub: userA, body: { studentName: `Restore probe ${suffix}`, phone: `6${digits}` } })
check('a probe lead is created before the restore', probe.status === 201, probe.data)

const restored = await call('/api/workspace/restore', {
  sub: userA,
  body: { backup: backup.data, confirm: meA.data?.workspace?.name },
})
check('restore succeeds with the composite keys in place', restored.status === 200 && restored.data?.ok === true, restored.data)

const probeAfter = await call(`/api/leads?q=${encodeURIComponent(`Restore probe ${suffix}`)}`, { sub: userA })
check('restore removed the lead that was not in the backup', Number(probeAfter.data?.total ?? -1) === 0, probeAfter.data)

const cleared = await call('/api/workspace/data', { sub: userA, method: 'DELETE' })
check('workspace clearing respects the child-first delete order', cleared.status === 200, cleared.data)
const emptyLeads = await call('/api/leads', { sub: userA })
check('no leads remain after clearing', Number(emptyLeads.data?.total ?? -1) === 0, emptyLeads.data)

const restoredCannotCrossTenant = await call('/api/workspace/restore', {
  sub: userB,
  body: { backup: backup.data, confirm: meB.data?.workspace?.name },
})
check('a backup cannot be restored into another workspace', restoredCannotCrossTenant.status === 400, restoredCannotCrossTenant.data)

// Demo seeding inserts parents first (courses, counsellors, then leads), which
// the composite keys require. The workspace is empty after the clear above.
const demo = await call('/api/workspace/demo', { sub: userA, body: {} })
check('demo seeding succeeds under the constraints', demo.status === 200, demo.data)
const demoLeads = await call('/api/leads', { sub: userA })
check('seeding created leads and notes', Number(demoLeads.data?.total ?? 0) > 0, demoLeads.data?.total)
const clearSeeded = await call('/api/workspace/data', { sub: userA, method: 'DELETE' })
check('clearing seeded data succeeds', clearSeeded.status === 200, clearSeeded.data)

// --- public chatbot: bad input is a client error, never a 500 -----------------
const faqOn = await call('/api/workspace/public-faq', { sub: userA, method: 'PATCH', body: { enabled: true } })
const faqSlug = faqOn.data?.slug as string
check('a workspace can enable its public FAQ', faqOn.status === 200 && Boolean(faqSlug), faqOn.data)

async function ask(body: BodyInit | null, contentType?: string) {
  const headers: Record<string, string> = {}
  if (contentType) headers['content-type'] = contentType
  const response = await fetch(`${BASE}/api/public/faq/${faqSlug}/ask`, { method: 'POST', headers, body })
  const text = await response.text()
  let data: unknown = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = text
  }
  return { status: response.status, data: data as Record<string, any>, cache: response.headers.get('cache-control'), raw: text }
}

const malformed = await ask('{"question":', 'application/json')
check('public ask: malformed JSON is 400 invalid_json', malformed.status === 400 && malformed.data?.error === 'invalid_json', malformed.data)
check('public ask: no internal detail leaks in the error', !/D1|sqlite|stack|at .*\.ts/i.test(malformed.raw), malformed.raw.slice(0, 200))

const emptyBody = await ask('', 'application/json')
check('public ask: an empty body is 400 body_required', emptyBody.status === 400 && emptyBody.data?.error === 'body_required', emptyBody.data)

const noType = await ask('   ')
check('public ask: a whitespace body without a content type is 400', noType.status === 400, noType.data)

const arrayBody = await ask('[]', 'application/json')
check('public ask: a non-object body is 400 invalid_body', arrayBody.status === 400 && arrayBody.data?.error === 'invalid_body', arrayBody.data)

const wrongType = await ask('{"question":"fees"}', 'text/plain')
check('public ask: a non-JSON content type is 415', wrongType.status === 415 && wrongType.data?.error === 'unsupported_content_type', wrongType.data)

const oversized = await ask(JSON.stringify({ question: 'x'.repeat(9000) }), 'application/json')
check('public ask: an oversized body is 413', oversized.status === 413 && oversized.data?.error === 'payload_too_large', oversized.data)

const missingQuestion = await ask('{}', 'application/json')
check('public ask: a missing question is 400 question_required', missingQuestion.status === 400 && missingQuestion.data?.error === 'question_required', missingQuestion.data)

const notAString = await ask('{"question":["fees"]}', 'application/json')
check('public ask: a non-string question is rejected, not coerced', notAString.status === 400, notAString.data)

const validAsk = await ask('{"question":"What are the fees?"}', 'application/json')
check('public ask: a valid question still works', validAsk.status === 200 && typeof validAsk.data?.matched === 'boolean', validAsk.data)
check('public ask: the answer is not cached', validAsk.cache === 'no-store', validAsk.cache)

const unknownSlug = await fetch(`${BASE}/api/public/faq/does-not-exist-xyz/ask`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: '{"question":"fees"}',
})
check('public ask: an unknown slug is 404 with no workspace data', unknownSlug.status === 404, await unknownSlug.text())

let sawRateLimit = false
for (let attempt = 0; attempt < 30 && !sawRateLimit; attempt += 1) {
  const burst = await ask('{"question":"fees"}', 'application/json')
  if (burst.status === 429) sawRateLimit = burst.data?.error === 'rate_limited'
}
check('public ask: the per-slug rate limit returns 429', sawRateLimit)

// --- security headers ---------------------------------------------------------
const statusResponse = await fetch(`${BASE}/api/auth/status`)
const requiredHeaders = ['x-content-type-options', 'x-frame-options', 'referrer-policy', 'permissions-policy']
check(
  'security headers are present on API responses',
  requiredHeaders.every((name) => Boolean(statusResponse.headers.get(name))),
  Object.fromEntries(requiredHeaders.map((name) => [name, statusResponse.headers.get(name)])),
)
check('API responses are not cached by default', statusResponse.headers.get('cache-control') === 'private, no-store', statusResponse.headers.get('cache-control'))

console.log(`\nREFERENCE E2E: ${passed} passed, ${failed} failed`)
if (failed) process.exit(1)
