import { Hono } from 'hono'

import { privateJson } from '../auth'
import { id, now } from '../db'
import { requirePermission, audit } from '../tenant'
import { decryptToken, encryptToken, tokenStorageReady } from '../whatsapp-crypto'
import type { AppContext } from '../env'

// WhatsApp Cloud API integration. Everything here is prepared but inactive:
// no message is sent unless the owner sets WHATSAPP_SEND_ENABLED=true in the
// Worker environment, and credentials can only be stored when the token
// encryption key exists. Access tokens are never returned to any client.
export const whatsapp = new Hono<AppContext>()

const QUEUE_STATUS = new Set(['queued', 'approved', 'sent', 'delivered', 'read', 'failed'])

whatsapp.get('/', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const [account, templates, queue] = await db.batch([
    db.prepare(`SELECT * FROM whatsapp_accounts WHERE workspace_id = ?`).bind(owner),
    db.prepare(`SELECT id, name, category, body FROM wa_templates WHERE workspace_id = ? ORDER BY created_at ASC`).bind(owner),
    db
      .prepare(
        `SELECT q.id, q.lead_id, q.body, q.status, q.template_name, q.approved_at, q.created_at, q.sent_at, q.error,
           l.student_name, l.phone, l.wa_consent
         FROM wa_queue q LEFT JOIN leads l ON l.id = q.lead_id AND l.workspace_id = q.workspace_id
         WHERE q.workspace_id = ? ORDER BY q.created_at DESC LIMIT 100`,
      )
      .bind(owner),
  ])
  const row = (account.results[0] ?? null) as Record<string, unknown> | null
  return privateJson(c, {
    connected: row?.status === 'connected',
    provider: 'Meta WhatsApp Business Cloud API',
    sendEnabled: c.env.WHATSAPP_SEND_ENABLED === 'true',
    tokenStorageReady: tokenStorageReady(c.env),
    webhookConfigured: Boolean(c.env.WHATSAPP_VERIFY_TOKEN && c.env.WHATSAPP_APP_SECRET),
    connection: row
      ? {
          wabaId: row.waba_id as string,
          phoneNumberId: row.phone_number_id as string,
          displayPhone: (row.display_phone as string | null) ?? null,
          status: row.status as string,
          connectedAt: Number(row.connected_at),
          lastError: (row.last_error as string | null) ?? null,
        }
      : null,
    templates: templates.results,
    queue: (queue.results as Record<string, unknown>[]).map((r) => ({
      id: r.id as string,
      leadId: (r.lead_id as string | null) ?? null,
      studentName: (r.student_name as string | null) ?? null,
      phone: (r.phone as string | null) ?? null,
      body: r.body as string,
      status: QUEUE_STATUS.has(String(r.status)) ? (r.status as string) : 'queued',
      templateName: (r.template_name as string | null) ?? null,
      approvedAt: r.approved_at === null || r.approved_at === undefined ? null : Number(r.approved_at),
      sentAt: r.sent_at === null || r.sent_at === undefined ? null : Number(r.sent_at),
      error: (r.error as string | null) ?? null,
      createdAt: Number(r.created_at),
    })),
  })
})

type ConnectionInput = { wabaId?: string; phoneNumberId?: string; displayPhone?: string; accessToken?: string }

// Storing credentials is a business-admin action even though staff may use the
// outbox; the token is encrypted before it touches the database.
whatsapp.post('/connection', requirePermission('settings.write'), async (c) => {
  if (!tokenStorageReady(c.env)) {
    return c.json(
      {
        error: 'token_storage_unconfigured',
        message: 'Set WHATSAPP_TOKEN_KEY (base64, 32 bytes) in the Worker environment before storing an access token.',
      },
      503,
    )
  }
  const input = await c.req.json<ConnectionInput>()
  const wabaId = (input.wabaId ?? '').trim()
  const phoneNumberId = (input.phoneNumberId ?? '').trim()
  const displayPhone = (input.displayPhone ?? '').trim().slice(0, 30) || null
  const accessToken = (input.accessToken ?? '').trim()
  if (!/^\d{5,30}$/.test(wabaId) || !/^\d{5,30}$/.test(phoneNumberId)) {
    return c.json({ error: 'invalid_ids', message: 'WhatsApp Business Account ID and phone number ID must be numeric IDs from Meta.' }, 400)
  }
  if (accessToken.length < 20) return c.json({ error: 'invalid_token', message: 'Paste the full system-user access token.' }, 400)
  const encrypted = await encryptToken(c.env, accessToken)
  if (!encrypted) return c.json({ error: 'token_storage_unconfigured' }, 503)
  const t = now()
  await c
    .get('db')
    .prepare(
      `INSERT INTO whatsapp_accounts (workspace_id, waba_id, phone_number_id, display_phone, token_cipher, token_iv, status, connected_by, connected_at, updated_at, last_error)
       VALUES (?, ?, ?, ?, ?, ?, 'connected', ?, ?, ?, NULL)
       ON CONFLICT(workspace_id) DO UPDATE SET
         waba_id = excluded.waba_id, phone_number_id = excluded.phone_number_id, display_phone = excluded.display_phone,
         token_cipher = excluded.token_cipher, token_iv = excluded.token_iv, status = 'connected',
         connected_by = excluded.connected_by, connected_at = excluded.connected_at, updated_at = excluded.updated_at,
         last_error = NULL`,
    )
    .bind(c.get('workspaceId'), wabaId, phoneNumberId, displayPhone, encrypted.cipher, encrypted.iv, c.get('user').sub, t, t)
    .run()
  await audit(c.get('db'), {
    workspaceId: c.get('workspaceId'),
    actorSub: c.get('user').sub,
    actorEmail: c.get('email'),
    action: 'whatsapp.connected',
    target: phoneNumberId,
    detail: 'Cloud API credentials stored (token encrypted); sending still disabled',
  })
  return privateJson(c, {
    ok: true,
    connected: true,
    sendEnabled: c.env.WHATSAPP_SEND_ENABLED === 'true',
    message: 'Credentials stored. No message can be sent until the owner enables sending.',
  })
})

whatsapp.delete('/connection', requirePermission('settings.write'), async (c) => {
  await c.get('db').prepare(`DELETE FROM whatsapp_accounts WHERE workspace_id = ?`).bind(c.get('workspaceId')).run()
  await audit(c.get('db'), {
    workspaceId: c.get('workspaceId'),
    actorSub: c.get('user').sub,
    actorEmail: c.get('email'),
    action: 'whatsapp.disconnected',
    target: c.get('workspaceId'),
    detail: 'Stored Cloud API credentials removed',
  })
  return privateJson(c, { ok: true })
})

whatsapp.post('/queue', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const input = await c.req.json<{ leadId?: string; body?: string; templateName?: string | null }>()
  const body = input.body?.trim().slice(0, 2000)
  if (!body) return c.json({ error: 'Write a message first.' }, 400)
  if (!input.leadId) return c.json({ error: 'Choose a lead to message.' }, 400)
  const lead = await db
    .prepare(`SELECT id, wa_consent FROM leads WHERE workspace_id = ? AND id = ?`)
    .bind(owner, input.leadId)
    .first<{ id: string; wa_consent: number }>()
  if (!lead) return c.json({ error: 'That lead no longer exists.' }, 400)
  if (!Number(lead.wa_consent)) {
    return c.json(
      {
        error: 'no_whatsapp_consent',
        message: 'This student has not opted in to WhatsApp messages. Record consent on the enquiry first.',
      },
      409,
    )
  }
  const messageId = id()
  await db
    .prepare(
      `INSERT INTO wa_queue (id, workspace_id, lead_id, body, status, template_name, approved_at, created_at)
       VALUES (?, ?, ?, ?, 'queued', ?, NULL, ?)`,
    )
    .bind(messageId, owner, input.leadId, body, input.templateName?.trim().slice(0, 80) || null, now())
    .run()
  return privateJson(c, { id: messageId, status: 'queued' as const }, 201)
})

// Approval is a human decision recorded against the draft. It never sends.
whatsapp.patch('/queue/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const messageId = c.req.param('id')
  const input = await c.req.json<{ status?: string }>()
  if (input.status !== 'approved' && input.status !== 'queued') {
    return c.json({ error: 'Unknown message status.' }, 400)
  }
  const existing = await db
    .prepare(
      `SELECT q.id, l.wa_consent FROM wa_queue q LEFT JOIN leads l ON l.id = q.lead_id AND l.workspace_id = q.workspace_id
       WHERE q.workspace_id = ? AND q.id = ?`,
    )
    .bind(owner, messageId)
    .first<{ id: string; wa_consent: number | null }>()
  if (!existing) return c.json({ error: 'Not found.' }, 404)
  if (input.status === 'approved' && !Number(existing.wa_consent ?? 0)) {
    return c.json(
      { error: 'no_whatsapp_consent', message: 'Consent was withdrawn for this student, so the message cannot be approved.' },
      409,
    )
  }
  await db
    .prepare(`UPDATE wa_queue SET status = ?, approved_at = ? WHERE workspace_id = ? AND id = ?`)
    .bind(input.status, input.status === 'approved' ? now() : null, owner, messageId)
    .run()
  return privateJson(c, { ok: true, status: input.status })
})

whatsapp.delete('/queue/:id', async (c) => {
  await c.get('db').prepare(`DELETE FROM wa_queue WHERE workspace_id = ? AND id = ?`).bind(c.get('workspaceId'), c.req.param('id')).run()
  return privateJson(c, { ok: true })
})

// The sender is fully written but inert by default. It requires: an owner-set
// WHATSAPP_SEND_ENABLED=true, stored credentials, consent, and an approved draft.
whatsapp.post('/send/:id', requirePermission('settings.write'), async (c) => {
  if (c.env.WHATSAPP_SEND_ENABLED !== 'true') {
    return c.json(
      { error: 'sending_disabled', message: 'Sending is disabled. Nothing was transmitted and no Meta charges were incurred.' },
      409,
    )
  }
  const db = c.get('db')
  const owner = c.get('workspaceId')
  const account = await db
    .prepare(`SELECT phone_number_id, token_cipher, token_iv FROM whatsapp_accounts WHERE workspace_id = ? AND status = 'connected'`)
    .bind(owner)
    .first<{ phone_number_id: string; token_cipher: string; token_iv: string }>()
  if (!account) return c.json({ error: 'not_connected', message: 'Connect a WhatsApp Business account first.' }, 409)
  const message = await db
    .prepare(
      `SELECT q.id, q.body, q.status, l.phone, l.wa_consent FROM wa_queue q
       LEFT JOIN leads l ON l.id = q.lead_id AND l.workspace_id = q.workspace_id
       WHERE q.workspace_id = ? AND q.id = ?`,
    )
    .bind(owner, c.req.param('id'))
    .first<{ id: string; body: string; status: string; phone: string | null; wa_consent: number | null }>()
  if (!message) return c.json({ error: 'Not found.' }, 404)
  if (message.status !== 'approved') return c.json({ error: 'not_approved', message: 'A human must approve this draft before it can be sent.' }, 409)
  if (!message.phone || !Number(message.wa_consent ?? 0)) return c.json({ error: 'no_whatsapp_consent' }, 409)
  const token = await decryptToken(c.env, account.token_cipher, account.token_iv)
  if (!token) return c.json({ error: 'token_unreadable', message: 'Stored credentials cannot be decrypted. Reconnect the account.' }, 503)

  const version = c.env.WHATSAPP_API_VERSION || 'v23.0'
  const base = c.env.WHATSAPP_GRAPH_URL || 'https://graph.facebook.com'
  try {
    const response = await fetch(`${base}/${version}/${account.phone_number_id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: message.phone.replace(/\D/g, ''), type: 'text', text: { body: message.body } }),
    })
    const payload = (await response.json().catch(() => ({}))) as { messages?: { id?: string }[]; error?: { message?: string } }
    if (!response.ok || !payload.messages?.[0]?.id) {
      const error = payload.error?.message?.slice(0, 300) ?? `HTTP ${response.status}`
      await db.prepare(`UPDATE wa_queue SET status = 'failed', error = ? WHERE workspace_id = ? AND id = ?`).bind(error, owner, message.id).run()
      await db.prepare(`UPDATE whatsapp_accounts SET last_error = ? WHERE workspace_id = ?`).bind(error, owner).run()
      return c.json({ error: 'send_failed', message: error }, 502)
    }
    await db
      .prepare(`UPDATE wa_queue SET status = 'sent', wa_message_id = ?, sent_at = ?, error = NULL WHERE workspace_id = ? AND id = ?`)
      .bind(payload.messages[0].id, now(), owner, message.id)
      .run()
    return privateJson(c, { ok: true, status: 'sent' })
  } catch (error) {
    const detail = error instanceof Error ? error.message.slice(0, 300) : 'network error'
    await db.prepare(`UPDATE wa_queue SET status = 'failed', error = ? WHERE workspace_id = ? AND id = ?`).bind(detail, owner, message.id).run()
    return c.json({ error: 'send_failed', message: 'Could not reach the WhatsApp API. The message was not sent.' }, 502)
  }
})
