import { Hono } from 'hono'

import { authMode, getAuth, requireUser } from './auth'
import { ensureSchema, requireDb, schemaAutoMigrate, schemaReady } from './db'
import type { AppContext, Env } from './env'
import { guard, requirePermission, withTenant } from './tenant'
import { activities } from './routes/activities'
import { assistant } from './routes/assistant'
import { companies } from './routes/companies'
import { contacts } from './routes/contacts'
import { counsellors } from './routes/counsellors'
import { deals } from './routes/deals'
import { files } from './routes/files'
import { followups } from './routes/followups'
import { insights } from './routes/insights'
import { leads } from './routes/leads'
import { members } from './routes/members'
import { platform } from './routes/platform'
import { publicFaq } from './routes/public'
import { tasks } from './routes/tasks'
import { whatsapp } from './routes/whatsapp'
import { workspace } from './routes/workspace'
import { applyWhatsappWebhook } from './whatsapp-webhook'
import { rateLimit } from './rate-limit'
import { billing } from './routes/billing'
import { isJsonParseError } from './json-body'

const app = new Hono<AppContext>()

// Verified against the built bundle on 2026-12-07: no inline scripts, no eval,
// same-origin scripts/styles/fonts, inline style attributes only. Kept out of
// local Vite development, where HMR needs inline scripts.
const PRODUCTION_CSP =
  "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data: blob:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; worker-src 'self' blob:; manifest-src 'self'"

// Baseline hardening.
app.use('*', async (c, next) => {
  await next()
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('X-Frame-Options', 'DENY')
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin')
  c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  if (c.env.ENVIRONMENT === 'production') {
    c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
    c.header('Content-Security-Policy', PRODUCTION_CSP)
  }
  // Default API responses to no-store, but keep explicit public cache headers
  // such as the read-only public FAQ page.
  if (c.req.path.startsWith('/api/') && !c.res.headers.get('Cache-Control')) {
    c.header('Cache-Control', 'private, no-store')
  }
})

// Best-effort global limiter. Auth and public FAQ both live under /api, so a
// single abusive caller cannot loop either one without a 429.
app.use('/api/*', rateLimit({ bucket: 'api', limit: 300 }))

// Public: lets the app know how to sign in before any private call.
app.get('/api/auth/status', (c) => {
  const mode = authMode(c.env, c.req.raw)
  c.header('Cache-Control', 'private, no-store')
  return c.json({ mode, database: Boolean(c.env.DB), files: Boolean(c.env.FILES) })
})

app.get('/api/health', async (c) => {
  const database = Boolean(c.env.DB)
  const ready = c.env.DB ? await schemaReady(c.env.DB) : false
  const ok = database && ready
  c.header('Cache-Control', 'no-store')
  return c.json(
    {
      ok,
      database,
      schema: ready ? 'ready' : 'missing',
      migrations: schemaAutoMigrate(c.env) ? 'auto' : 'locked',
      auth: authMode(c.env, c.req.raw),
    },
    ok ? 200 : 503,
  )
})

// WhatsApp Business Platform webhook readiness. Meta cannot present a session,
// so this pair is public and protected by the verification token / app secret
// instead. Both answer 503 until real credentials are configured, and receipts
// are acknowledged but not applied: no sending integration is connected.
app.get('/api/whatsapp/webhook', (c) => {
  const token = c.env.WHATSAPP_VERIFY_TOKEN
  if (!token) {
    return c.json({ error: 'whatsapp_webhook_not_configured', message: 'Set WHATSAPP_VERIFY_TOKEN once a Meta app exists.' }, 503)
  }
  if (c.req.query('hub.mode') !== 'subscribe' || c.req.query('hub.verify_token') !== token) {
    return c.text('Forbidden', 403)
  }
  return c.text(c.req.query('hub.challenge') ?? '', 200)
})

async function validWhatsappSignature(secret: string, body: string, header: string | undefined) {
  if (!header?.startsWith('sha256=')) return false
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)))
  const expected = [...mac].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  const provided = header.slice(7)
  if (provided.length !== expected.length) return false
  let mismatch = 0
  for (let i = 0; i < expected.length; i++) mismatch |= expected.charCodeAt(i) ^ provided.charCodeAt(i)
  return mismatch === 0
}

app.post('/api/whatsapp/webhook', async (c) => {
  const secret = c.env.WHATSAPP_APP_SECRET
  if (!secret) {
    return c.json({ error: 'whatsapp_webhook_not_configured', message: 'Set WHATSAPP_APP_SECRET once a Meta app exists.' }, 503)
  }
  const body = await c.req.text()
  if (!(await validWhatsappSignature(secret, body, c.req.header('x-hub-signature-256')))) {
    return c.json({ error: 'invalid_signature' }, 401)
  }
  // Authentic payload. Only messages/statuses for a phone number a workspace
  // has connected are stored; anything else is acknowledged and ignored.
  const db = c.env.DB
  if (!db) return c.json({ received: true, applied: false })
  try {
    await ensureSchema(db, c.env)
    const result = await applyWhatsappWebhook(db, JSON.parse(body))
    return c.json({ received: true, applied: result.applied > 0, appliedCount: result.applied, ignored: result.ignored })
  } catch (error) {
    console.error('whatsapp webhook', error)
    return c.json({ received: true, applied: false, error: 'invalid_payload' })
  }
})

// The public FAQ page and its chatbot: no session, no tenant header. Mounted
// before the authenticated API so it can never inherit a user's workspace.
app.route('/api/public', publicFaq)

const api = new Hono<AppContext>()
// Order matters: authenticate the user, ensure the schema, then resolve the
// tenant and role this request acts as. No route below trusts a client tenant.
api.use('*', requireUser, requireDb, withTenant)

// Capability guards. Reads are open to any active member of the workspace; these
// only gate state-changing requests (and deletes where a stronger permission
// exists). Unknown roles are denied by withTenant.
api.use('/leads', guard({ write: 'leads.write', remove: 'leads.delete' }))
api.use('/leads/*', guard({ write: 'leads.write', remove: 'leads.delete' }))
api.use('/followups', guard({ write: 'followups.write' }))
api.use('/followups/*', guard({ write: 'followups.write' }))
api.use('/counsellors', guard({ write: 'counsellors.write' }))
api.use('/counsellors/*', guard({ write: 'counsellors.write' }))
api.use('/courses', guard({ write: 'courses.write' }))
api.use('/courses/*', guard({ write: 'courses.write' }))
api.use('/assistant/kb', guard({ write: 'kb.write' }))
api.use('/assistant/kb/*', guard({ write: 'kb.write' }))
api.use('/whatsapp', guard({ write: 'whatsapp.write' }))
api.use('/whatsapp/*', guard({ write: 'whatsapp.write' }))
for (const group of ['contacts', 'companies', 'deals', 'tasks', 'activities']) {
  api.use(`/${group}`, guard({ write: 'records.write' }))
  api.use(`/${group}/*`, guard({ write: 'records.write' }))
}
api.use('/files', guard({ write: 'files.write' }))
api.use('/files/*', guard({ write: 'files.write' }))

// Workspace administration: profile edits, setup, demo seeding, backups, resets.
api.use('/workspace/reset', requirePermission('data.reset'))
api.use('/workspace/data', requirePermission('data.reset'))
api.use('/workspace/backup', requirePermission('data.export'))
api.use('/workspace/restore', requirePermission('data.reset'))
api.use('/workspace', guard({ write: 'settings.write' }))
api.use('/workspace/*', guard({ write: 'settings.write' }))
api.use('/setup/complete', guard({ write: 'settings.write' }))

// Team and platform administration require their own capability for reads too.
api.use('/members', requirePermission('members.manage'))
api.use('/members/*', requirePermission('members.manage'))
api.use('/platform', requirePermission('platform.manage'))
api.use('/platform/*', requirePermission('platform.manage'))

api.route('/', workspace)
api.route('/', insights)
api.route('/leads', leads)
api.route('/counsellors', counsellors)
api.route('/followups', followups)
api.route('/assistant', assistant)
api.route('/whatsapp', whatsapp)
api.route('/contacts', contacts)
api.route('/companies', companies)
api.route('/deals', deals)
api.route('/tasks', tasks)
api.route('/activities', activities)
api.route('/files', files)
api.route('/members', members)
api.route('/platform', platform)
api.use('/billing', requirePermission('settings.write'))
api.route('/', billing)
app.route('/api', api)

app.onError((error, c) => {
  // A malformed request body is a client error. Route-level readers already
  // answer with a specific message; this is the backstop for any other handler
  // that calls `c.req.json()` directly. Everything else stays a generic 500 so
  // no stack trace, SQL text or secret can reach the client.
  if (isJsonParseError(error)) {
    return c.json({ error: 'invalid_json', message: 'The request body is not valid JSON.' }, 400)
  }
  console.error(error)
  return c.json({ error: 'Something went wrong.' }, 500)
})

app.notFound((c) => (c.req.path.startsWith('/api/') ? c.json({ error: 'Not found.' }, 404) : c.env.ASSETS.fetch(c.req.raw)))

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    // Sign in with Freebuff owns /auth/freebuff/* and keeps sessions fresh. It
    // wraps the whole app once per isolate; without a client ID the app falls
    // back to the loopback development user (see auth.ts).
    const auth = getAuth(env)
    const handler = (req: Request) => Promise.resolve(app.fetch(req, env, ctx))
    return auth ? auth.wrap(handler)(request) : handler(request)
  },
}
