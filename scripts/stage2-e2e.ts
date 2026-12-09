// Local end-to-end + tenant-isolation + recovery drill for Stage 2.
// Runs against a disposable local dev server and disposable dev identities.
// Never point this at production: it creates and deletes test data.
const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:5182'
let passed = 0
let failed = 0

function check(name: string, condition: unknown, detail?: unknown) {
  if (condition) {
    passed += 1
    console.log(`PASS ${name}`)
  } else {
    failed += 1
    console.log(`FAIL ${name}${detail === undefined ? '' : ` :: ${JSON.stringify(detail).slice(0, 500)}`}`)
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
  let data: any = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = text
  }
  return { status: response.status, data, headers: response.headers }
}

const suffix = Date.now().toString(36)
const aUser = `s2a-${suffix}`
const bUser = `s2b-${suffix}`
const phone = `9${String(Date.now()).slice(-9)}`

const health = await call('/api/health')
check('health reports a ready database and auto migrations locally', health.status === 200 && health.data?.schema === 'ready' && health.data?.migrations === 'auto', health.data)

const aMe = await call('/api/me', { sub: aUser })
check('identity A gets its own workspace', aMe.status === 200 && Boolean(aMe.data?.workspace?.id), aMe.data)
const bMe = await call('/api/me', { sub: bUser })
check('identity B gets a different workspace', bMe.status === 200 && bMe.data?.workspace?.id !== aMe.data?.workspace?.id, bMe.data)
const aWs = aMe.data.workspace.id as string
const bWs = bMe.data.workspace.id as string

await call('/api/setup/complete', { sub: aUser, body: {} })
await call('/api/setup/complete', { sub: bUser, body: {} })

const aLead = await call('/api/leads', {
  sub: aUser,
  body: { studentName: `Stage Two ${suffix}`, phone, source: 'Website' },
})
check('A can create a lead', aLead.status === 201 || aLead.status === 200, aLead.data)
const leadId = aLead.data?.lead?.id ?? aLead.data?.id

const aLeads = await call('/api/leads', { sub: aUser })
check('A sees its lead', JSON.stringify(aLeads.data).includes(leadId), aLeads.data)
const bLeads = await call('/api/leads', { sub: bUser })
check('B cannot see A lead in its list', !JSON.stringify(bLeads.data).includes(leadId), bLeads.data)
const bReadsA = await call(`/api/leads/${leadId}`, { sub: bUser })
check('B gets 404 for A lead by id', bReadsA.status === 404, bReadsA)
const bHeaderA = await call('/api/leads', { sub: bUser, workspace: aWs })
check('B gets 403 when naming A workspace', bHeaderA.status === 403, bHeaderA)

const faq = await call('/api/assistant/kb', {
  sub: aUser,
  body: { category: 'Fees', question: `What is the fee ${suffix}?`, answer: `The fee is 1000 ${suffix}.`, status: 'approved' },
})
check('A can add an approved FAQ', faq.status === 201, faq.data)
const enable = await call('/api/workspace/public-faq', { sub: aUser, method: 'PATCH', body: { enabled: true } })
check('A can enable the public FAQ', enable.status === 200 && Boolean(enable.data?.slug), enable.data)
const slug = enable.data?.slug

const publicPage = await call(`/api/public/faq/${slug}`)
check('public FAQ shows approved answers only', publicPage.status === 200 && publicPage.data.total >= 1, publicPage.data)
const ask = await call(`/api/public/faq/${slug}/ask`, { body: { question: `What is the fee ${suffix}?` } })
check('public chatbot answers from the approved FAQ', ask.status === 200 && String(ask.data?.answer ?? '').includes(suffix), ask.data)
const publicB = await call(`/api/public/faq/${slug}`)
check('public page exposes no lead data', !JSON.stringify(publicB.data).includes(phone), publicB.data)

const billingA = await call('/api/billing', { sub: aUser })
check('billing reports plan, limits and usage', billingA.status === 200 && billingA.data?.plan?.id === 'starter' && billingA.data?.usage?.publicQuestions >= 1, billingA.data)
check('payments are explicitly not connected', billingA.data?.paymentsConnected === false, billingA.data)
const billingB = await call('/api/billing', { sub: bUser })
check('B usage is isolated from A', billingB.data?.usage?.leads === 0, billingB.data)

const backupResponse = await call('/api/workspace/backup', { sub: aUser })
const backup = backupResponse.data
check('backup contains the workspace and its lead', backupResponse.status === 200 && backup?.workspace?.id === aWs && backup.leads.some((lead: any) => lead.id === leadId), { status: backupResponse.status })
const backupB = (await call('/api/workspace/backup', { sub: bUser })).data

const clear = await call('/api/workspace/data', { sub: aUser, method: 'DELETE' })
check('A can clear its own workspace', clear.status === 200, clear.data)
check('lead is gone after clear', (await call(`/api/leads/${leadId}`, { sub: aUser })).status === 404)
const wrongConfirm = await call('/api/workspace/restore', { sub: aUser, body: { backup, confirm: 'not-the-name' } })
check('restore refuses without the exact workspace name', wrongConfirm.status === 400, wrongConfirm.data)
const crossRestore = await call('/api/workspace/restore', { sub: aUser, body: { backup: backupB, confirm: aMe.data.workspace.name } })
check('restore refuses another workspace backup', crossRestore.status === 400 && crossRestore.data?.reason === 'backup_workspace_mismatch', crossRestore.data)
const restored = await call('/api/workspace/restore', { sub: aUser, body: { backup, confirm: aMe.data.workspace.name } })
check('A can restore its own backup', restored.status === 200 && restored.data?.restored?.leads === 1, restored.data)
const afterRestore = await call(`/api/leads/${leadId}`, { sub: aUser })
check('restored lead is readable again', afterRestore.status === 200, afterRestore.data)
const restoredFaq = await call('/api/assistant/kb', { sub: aUser })
check('restored FAQ is readable again', JSON.stringify(restoredFaq.data).includes(suffix), restoredFaq.data)

const invite1 = await call('/api/members/invite', { sub: aUser, body: { email: `one-${suffix}@example.com`, role: 'staff' } })
const invite2 = await call('/api/members/invite', { sub: aUser, body: { email: `two-${suffix}@example.com`, role: 'staff' } })
const invite3 = await call('/api/members/invite', { sub: aUser, body: { email: `three-${suffix}@example.com`, role: 'staff' } })
check('starter seat limit allows the first two invites', invite1.status === 201 && invite2.status === 201, { invite1, invite2 })
check('starter seat limit rejects the fourth seat', invite3.status === 402 && invite3.data?.error === 'plan_limit', invite3.data)

const platformChange = await call(`/api/platform/workspaces/${aWs}`, { method: 'PATCH', body: { plan: 'growth' } })
check('platform admin can change a plan', platformChange.status === 200, platformChange.data)
const billingGrowth = await call('/api/billing', { sub: aUser })
check('plan change is reflected in billing', billingGrowth.data?.plan?.id === 'growth' && billingGrowth.data?.plan?.limits?.seats === 15, billingGrowth.data)
await call(`/api/platform/workspaces/${aWs}`, { method: 'PATCH', body: { plan: 'starter' } })

let limited = 0
let last: any = null
for (let i = 0; i < 25; i += 1) {
  last = await call(`/api/public/faq/${slug}/ask`, { body: { question: `What is the fee ${suffix}?` } })
  if (last.status === 429) limited += 1
}
check('public chatbot rate limit returns 429 under a burst', limited > 0, { limited, last })

console.log(`\nSTAGE 2 E2E: ${passed} passed, ${failed} failed`)
if (failed) process.exit(1)
