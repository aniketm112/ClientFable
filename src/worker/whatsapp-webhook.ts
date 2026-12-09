import { now } from './db'

// Applies an authentic WhatsApp Cloud API webhook to this database. It is only
// called after the signature check in index.ts. A payload for a phone number
// that no workspace has connected is acknowledged and ignored: receipts must
// never leak into the wrong tenant.

type WebhookValue = {
  metadata?: { phone_number_id?: string }
  messages?: { id?: string; from?: string; type?: string; text?: { body?: string } }[]
  statuses?: { id?: string; status?: string; errors?: { title?: string; message?: string }[] }[]
}

const STATUS_MAP: Record<string, 'sent' | 'delivered' | 'read' | 'failed'> = {
  sent: 'sent',
  delivered: 'delivered',
  read: 'read',
  failed: 'failed',
}

export async function applyWhatsappWebhook(db: D1Database, payload: unknown): Promise<{ applied: number; ignored: number }> {
  let applied = 0
  let ignored = 0
  const entries = (payload as { entry?: { changes?: { value?: WebhookValue }[] }[] })?.entry ?? []
  for (const entry of entries) {
    for (const change of entry.changes ?? []) {
      const value = change.value
      const phoneNumberId = value?.metadata?.phone_number_id
      if (!phoneNumberId) continue
      const account = await db
        .prepare(`SELECT workspace_id FROM whatsapp_accounts WHERE phone_number_id = ? AND status = 'connected'`)
        .bind(phoneNumberId)
        .first<{ workspace_id: string }>()
      if (!account) {
        ignored += (value?.messages?.length ?? 0) + (value?.statuses?.length ?? 0)
        continue
      }
      for (const message of value?.messages ?? []) {
        if (!message.id) continue
        await db
          .prepare(
            `INSERT OR IGNORE INTO wa_inbox (id, workspace_id, wa_message_id, from_phone, body, kind, received_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(crypto.randomUUID(), account.workspace_id, message.id, message.from ?? null, (message.text?.body ?? '').slice(0, 4000), message.type ?? 'text', now())
          .run()
        applied += 1
      }
      for (const status of value?.statuses ?? []) {
        if (!status.id) continue
        const mapped = STATUS_MAP[status.status ?? '']
        if (!mapped) {
          ignored += 1
          continue
        }
        const error = status.errors?.[0]?.title ?? status.errors?.[0]?.message ?? null
        const result = await db
          .prepare(`UPDATE wa_queue SET status = ?, error = ?, sent_at = CASE WHEN ? = 'sent' THEN ? ELSE sent_at END WHERE workspace_id = ? AND wa_message_id = ?`)
          .bind(mapped, error, mapped, now(), account.workspace_id, status.id)
          .run()
        if (result.meta.changes) applied += 1
        else ignored += 1
      }
    }
  }
  return { applied, ignored }
}
