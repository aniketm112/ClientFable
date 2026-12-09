import { KeyRound, Link2, Lock, ShieldCheck, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { Badge, Button, Card, ConfirmDialog, Field, Input, useToast } from './ui'
import { api, useApiMutation, useMe, useWhatsApp } from '../lib/api'

/**
 * Stores Meta Cloud API identifiers for this business. The access token is
 * encrypted by the Worker before storage and never returned here. Sending stays
 * disabled until the owner enables it in the Worker environment.
 */
export function WhatsAppConnection() {
  const { data, isLoading } = useWhatsApp()
  const { data: me } = useMe()
  const toast = useToast()
  const canManage = Boolean(me?.permissions.includes('settings.write'))
  const [form, setForm] = useState({ wabaId: '', phoneNumberId: '', displayPhone: '', accessToken: '' })
  const [confirmRemove, setConfirmRemove] = useState(false)

  const connect = useApiMutation(
    (input: typeof form) => api<{ message?: string }>('/whatsapp/connection', { method: 'POST', json: input }),
    ['whatsapp'],
    {
      onSuccess: (result) => {
        setForm({ wabaId: '', phoneNumberId: '', displayPhone: '', accessToken: '' })
        toast(result.message ?? 'Credentials stored — sending is still disabled')
      },
      onError: (error) => toast(error.message, 'danger'),
    },
  )
  const disconnect = useApiMutation(() => api('/whatsapp/connection', { method: 'DELETE' }), ['whatsapp'], {
    onSuccess: () => {
      setConfirmRemove(false)
      toast('Stored WhatsApp credentials removed')
    },
    onError: (error) => toast(error.message, 'danger'),
  })

  const connected = Boolean(data?.connected)
  const connection = data?.connection ?? null

  return (
    <Card className="mt-3 p-5" >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex gap-3">
          <span className={`grid size-9 place-items-center rounded-[10px] ${connected ? 'bg-success-soft text-success' : 'bg-surface-2 text-muted'}`}>
            <Link2 className="size-4" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-[13.5px] font-semibold">Cloud API connection</h2>
              <Badge tone={connected ? 'success' : 'neutral'}>{connected ? 'Credentials stored' : 'Not connected'}</Badge>
              {data?.sendEnabled ? <Badge tone="warning">Sending enabled</Badge> : <Badge tone="neutral">Sending disabled</Badge>}
            </div>
            <p className="mt-0.5 max-w-2xl text-[12px] leading-relaxed text-muted">
              Store your Meta WhatsApp Business Account and phone number IDs here when your app is ready. The access token is encrypted at rest and never shown again.
              {data?.sendEnabled
                ? ' Sending is enabled by the owner; approved messages can now be transmitted and Meta billing applies.'
                : ' Nothing is transmitted and no Meta charges are incurred until the owner enables sending.'}
            </p>
          </div>
        </div>
        {connected && (
          <Button size="sm" variant="ghost" onClick={() => setConfirmRemove(true)} disabled={!canManage}>
            <Trash2 /> Remove
          </Button>
        )}
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        <div className="rounded-control border border-line px-3 py-2">
          <p className="text-[10.5px] uppercase tracking-wide text-faint">Token encryption</p>
          <p className="mt-0.5 text-[12.5px] font-medium">{data?.tokenStorageReady ? 'Key configured' : 'Key not set'}</p>
        </div>
        <div className="rounded-control border border-line px-3 py-2">
          <p className="text-[10.5px] uppercase tracking-wide text-faint">Webhook</p>
          <p className="mt-0.5 text-[12.5px] font-medium">{data?.webhookConfigured ? 'Verify token + secret set' : 'Not configured'}</p>
        </div>
        <div className="rounded-control border border-line px-3 py-2">
          <p className="text-[10.5px] uppercase tracking-wide text-faint">Phone number</p>
          <p className="mt-0.5 truncate text-[12.5px] font-medium">{connection?.displayPhone ?? '—'}</p>
        </div>
      </div>

      {connection?.lastError && <p className="mt-2 rounded-control bg-danger-soft/50 px-3 py-2 text-[12px] text-danger">Last API error: {connection.lastError}</p>}

      {!connected && (
        <form
          className="mt-4 grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault()
            connect.mutate(form)
          }}
        >
          <Field label="WhatsApp Business Account ID" hint="Numeric ID from Meta Business settings.">
            <Input value={form.wabaId} onChange={(e) => setForm({ ...form, wabaId: e.target.value })} placeholder="102290129340398" required inputMode="numeric" />
          </Field>
          <Field label="Phone number ID" hint="Not the phone number itself.">
            <Input value={form.phoneNumberId} onChange={(e) => setForm({ ...form, phoneNumberId: e.target.value })} placeholder="106540352242922" required inputMode="numeric" />
          </Field>
          <Field label="Display phone (optional)">
            <Input value={form.displayPhone} onChange={(e) => setForm({ ...form, displayPhone: e.target.value })} placeholder="+91 98765 43210" />
          </Field>
          <Field label="System-user access token" hint="Stored encrypted. Never displayed after saving.">
            <Input type="password" value={form.accessToken} onChange={(e) => setForm({ ...form, accessToken: e.target.value })} placeholder="EAAG…" required autoComplete="off" />
          </Field>
          {!data?.tokenStorageReady && (
            <p className="sm:col-span-2 flex items-start gap-1.5 rounded-control bg-warning-soft/60 px-3 py-2 text-[12px] text-warning">
              <Lock className="mt-0.5 size-3.5 shrink-0" />
              Storing credentials needs the Worker secret WHATSAPP_TOKEN_KEY (base64, 32 bytes). Without it the server refuses to save a token.
            </p>
          )}
          <div className="flex items-center justify-between gap-3 sm:col-span-2">
            <p className="flex items-center gap-1.5 text-[11.5px] text-faint">
              <ShieldCheck className="size-3.5" /> Credentials stay server-side; the browser never receives the token.
            </p>
            <Button type="submit" variant="primary" disabled={!canManage || connect.isPending || !data?.tokenStorageReady}>
              <KeyRound /> {connect.isPending ? 'Saving…' : 'Save credentials'}
            </Button>
          </div>
        </form>
      )}

      {isLoading && <p className="mt-3 text-[12px] text-faint">Checking connection…</p>}

      <ConfirmDialog
        open={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        title="Remove WhatsApp credentials?"
        description="The encrypted token and IDs are deleted. Queued drafts remain, but sending will stop until you connect again."
        confirmLabel="Remove credentials"
        onConfirm={() => disconnect.mutate(undefined)}
      />
    </Card>
  )
}
