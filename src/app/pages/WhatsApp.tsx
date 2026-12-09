import { Check, Copy, Info, MessageCircle, Plug, Send, ShieldCheck, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'

import { Badge, Button, Card, EmptyState, Field, PageHeader, Select, Skeleton, Textarea, useToast } from '../components/ui'
import { WhatsAppConnection } from '../components/WhatsAppConnection'
import { api, useApiMutation, useLeads, useWhatsApp } from '../lib/api'
import { relativeTime } from '../lib/format'
import type { Lead } from '../../shared/types'

export function WhatsApp() {
  const { data, isLoading } = useWhatsApp()
  const { data: leads } = useLeads({ pageSize: 200, sort: 'name' })
  const [params] = useSearchParams()
  const toast = useToast()

  const [leadId, setLeadId] = useState(params.get('lead') ?? '')
  const [templateId, setTemplateId] = useState('')
  const [templateName, setTemplateName] = useState('')
  const [body, setBody] = useState('')

  const selectedLead = leads?.items.find((lead) => lead.id === leadId)
  const templates = data?.templates ?? []
  const queue = data?.queue ?? []

  const queueMessage = useApiMutation(
    (input: { leadId: string; body: string; templateName: string | null }) => api('/whatsapp/queue', { method: 'POST', json: input }),
    ['whatsapp'],
    {
      onSuccess: () => {
        setBody('')
        setTemplateId('')
        setTemplateName('')
        toast('Draft queued locally — nothing was sent')
      },
    },
  )
  const approve = useApiMutation(
    (input: { id: string; status: 'approved' | 'queued' }) => api(`/whatsapp/queue/${input.id}`, { method: 'PATCH', json: { status: input.status } }),
    ['whatsapp'],
    {
      onSuccess: (_result, input) => toast(input.status === 'approved' ? 'Approved for sending later — nothing was sent' : 'Approval withdrawn'),
      onError: (error) => toast(error.message, 'danger'),
    },
  )
  const remove = useApiMutation((id: string) => api(`/whatsapp/queue/${id}`, { method: 'DELETE' }), ['whatsapp'], {
    onSuccess: () => toast('Removed from the outbox'),
    onError: (error) => toast(error.message, 'danger'),
  })

  function applyTemplate(id: string) {
    setTemplateId(id)
    const template = templates.find((t) => t.id === id)
    if (!template) return
    setTemplateName(template.name)
    setBody(fillTemplate(template.body, selectedLead))
  }

  function pickLead(id: string) {
    setLeadId(id)
    const lead = leads?.items.find((l) => l.id === id)
    const template = templates.find((t) => t.id === templateId)
    if (template && lead) setBody(fillTemplate(template.body, lead))
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      toast('Copied to clipboard')
    } catch {
      toast('Could not copy — select the text instead', 'danger')
    }
  }

  return (
    <div className="mx-auto max-w-[1180px] px-4 py-5 sm:p-8">
      <PageHeader
        title="WhatsApp"
        subtitle="Prepare official messages now; connect the WhatsApp Business API when your number is verified."
        actions={
          <Badge tone={data?.connected ? 'success' : 'warning'} dot>
            {data?.connected ? 'Credentials stored' : 'Not connected'}
          </Badge>
        }
      />

      <WhatsAppConnection />

      <Card className="mt-3 overflow-hidden">
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start">
          <span className="grid size-11 shrink-0 place-items-center rounded-card bg-success-soft text-success">
            <MessageCircle className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-semibold">Interface ready, messaging not live</h2>
            <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">
              This workspace prepares approved templates and queues messages for a future official WhatsApp Business API
              integration. <span className="font-medium text-fg">No message is transmitted and no delivery is simulated.</span> The
              outbox below is stored in your own database.
            </p>
          </div>
          <a href="#whatsapp-connection" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
            <Button variant="secondary">
              <Plug />
              {data?.connected ? 'Manage connection' : 'Connect API'}
            </Button>
          </a>
        </div>
        <div className="grid gap-px border-t border-line bg-line sm:grid-cols-4">
          {[
            ['Business verification', 'Required', 'neutral'],
            ['Phone number', 'Required', 'neutral'],
            ['Approved templates', `${templates.length} prepared`, 'info'],
            ['Webhook & receipts', data?.webhookConfigured ? 'Credentials set · not live' : 'Not configured', data?.webhookConfigured ? 'info' : 'neutral'],
            ['Sending', data?.sendEnabled ? 'Enabled by owner' : 'Disabled', data?.sendEnabled ? 'warning' : 'neutral'],
          ].map(([label, value, tone]) => (
            <div key={label} className="flex items-center justify-between gap-2 bg-surface px-5 py-3">
              <span className="text-[12.5px] text-muted">{label}</span>
              <Badge tone={tone as 'neutral' | 'info'}>{value}</Badge>
            </div>
          ))}
        </div>
      </Card>

      <div className="mt-3 grid gap-3 lg:grid-cols-[1fr_360px]">
        <Card className="p-5">
          <div className="flex items-center gap-2">
            <Send className="size-4 text-accent" />
            <h2 className="text-[14px] font-semibold">Compose an approved message</h2>
          </div>
          <p className="mt-1 text-[12.5px] text-muted">Choose a student and a template, then edit the wording before queueing it.</p>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Field label="Student">
              <Select value={leadId} onChange={(e) => pickLead(e.target.value)}>
                <option value="">Choose a lead</option>
                {leads?.items.map((lead) => (
                  <option key={lead.id} value={lead.id}>
                    {lead.studentName} · {lead.phone}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Approved template">
              <Select value={templateId} onChange={(e) => applyTemplate(e.target.value)}>
                <option value="">Start from scratch</option>
                {templates.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          {selectedLead && (
            <p className={`mt-3 flex items-start gap-1.5 text-[12px] ${selectedLead.waConsent ? 'text-success' : 'text-warning'}`}>
              <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
              {selectedLead.waConsent
                ? 'This student has opted in to WhatsApp messages. A counsellor must still approve each draft.'
                : 'No WhatsApp opt-in is recorded for this student. Record consent on the enquiry before queueing a message.'}
            </p>
          )}

          <div className="mt-3">
            <Field label="Message" hint={selectedLead ? `Recipient: ${selectedLead.studentName} · ${selectedLead.phone}` : 'Pick a student to see the recipient'}>
              <Textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Hello, thank you for your enquiry about…"
                className="min-h-[140px]"
              />
            </Field>
          </div>

          {body.includes('{{') && (
            <p className="mt-2 flex items-start gap-1.5 text-[12px] text-warning">
              <Info className="mt-0.5 size-3.5 shrink-0" />
              Placeholders like {'{{demo_date}}'} still need to be filled in before the message is ready.
            </p>
          )}

          <div className="mt-4 flex items-center justify-between gap-3">
            <span className="flex items-center gap-1.5 text-[12px] text-faint">
              <ShieldCheck className="size-3.5" /> Stored in a local outbox · never sent
            </span>
            <Button
              variant="primary"
              disabled={!leadId || !body.trim() || !selectedLead?.waConsent}
              loading={queueMessage.isPending}
              onClick={() => queueMessage.mutate({ leadId, body, templateName: templateName || null })}
            >
              <Send />
              Add draft to outbox
            </Button>
          </div>
          {queueMessage.error && <p className="mt-2 text-[13px] text-danger">{queueMessage.error.message}</p>}
        </Card>

        <Card className="p-5">
          <h2 className="text-[14px] font-semibold">Template library</h2>
          <p className="mt-1 text-[12.5px] text-muted">Messages your institute has prepared for official use.</p>
          {isLoading ? (
            <div className="mt-3 flex flex-col gap-2">
              <Skeleton className="h-20" />
              <Skeleton className="h-20" />
            </div>
          ) : (
            <ul className="mt-3 flex flex-col gap-2">
              {templates.map((template) => (
                <li key={template.id} className="rounded-control border border-line p-3">
                  <div className="flex items-center gap-2">
                    <p className="min-w-0 flex-1 truncate text-[13px] font-medium">{template.name}</p>
                    <Badge tone="neutral">{template.category}</Badge>
                    <button type="button" aria-label="Copy template" onClick={() => copy(template.body)} className="grid size-7 place-items-center rounded-tile text-faint hover:bg-surface-2 hover:text-fg">
                      <Copy className="size-3.5" />
                    </button>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[12px] leading-relaxed text-muted">{template.body}</p>
                  <button
                    type="button"
                    onClick={() => {
                      if (leadId) applyTemplate(template.id)
                      else {
                        setTemplateId(template.id)
                        setBody(template.body)
                      }
                    }}
                    className="mt-2 text-[12px] font-medium text-accent hover:underline"
                  >
                    Use template
                  </button>
                </li>
              ))}
              {templates.length === 0 && <li className="py-6 text-center text-[12.5px] text-faint">No templates prepared</li>}
            </ul>
          )}
        </Card>
      </div>

      <Card className="mt-3 overflow-hidden">
        <div className="flex items-center justify-between px-5 pt-5">
          <div>
            <h2 className="text-[14px] font-semibold">Outbox</h2>
            <p className="text-[12.5px] text-muted">Messages waiting for a future WhatsApp Business API connection.</p>
          </div>
          <Badge tone="neutral">{queue.length} queued</Badge>
        </div>
        {queue.length === 0 ? (
          <EmptyState icon={<MessageCircle />} title="Nothing queued" description="Messages you prepare will appear here, clearly marked as not sent." />
        ) : (
          <ul className="mt-3 divide-y divide-line border-t border-line">
            {queue.map((message) => (
              <li key={message.id} className="flex items-start gap-3 px-5 py-3.5">
                <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-[9px] bg-success-soft text-success">
                  <MessageCircle className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[13px] font-medium">{message.studentName ?? 'Deleted lead'}</p>
                    {message.phone && <span className="text-[12px] text-faint">{message.phone}</span>}
                    <Badge tone={message.status === 'approved' ? 'info' : 'warning'} dot>
                      {message.status === 'approved' ? 'Approved · not sent' : 'Draft · awaiting approval'}
                    </Badge>
                    <span className="ml-auto text-[11.5px] text-faint">{relativeTime(message.createdAt)}</span>
                  </div>
                                      <p className="mt-1 line-clamp-2 text-[12.5px] leading-relaxed text-muted">{message.body}</p>
                    {message.templateName && <p className="mt-1 text-[11.5px] text-faint">Template · {message.templateName}</p>}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => approve.mutate({ id: message.id, status: message.status === 'approved' ? 'queued' : 'approved' })}
                      disabled={approve.isPending}
                      className="h-8 rounded-tile border border-line px-2.5 text-[12px] font-medium text-muted transition-colors hover:bg-surface-2 hover:text-fg"
                    >
                      {message.status === 'approved' ? 'Withdraw approval' : 'Approve'}
                    </button>
                    <button type="button" aria-label="Copy message" onClick={() => copy(message.body)} className="grid size-8 place-items-center rounded-tile text-faint hover:bg-surface-2 hover:text-fg">
                      <Copy className="size-3.5" />
                    </button>
                    <button type="button" aria-label="Remove from queue" onClick={() => remove.mutate(message.id)} className="grid size-8 place-items-center rounded-tile text-faint hover:bg-surface-2 hover:text-danger">
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Card className="p-5">
          <h3 className="flex items-center gap-2 text-[13.5px] font-semibold">
            <Check className="size-4 text-success" /> Ready today
          </h3>
          <ul className="mt-2 flex flex-col gap-1.5 text-[12.5px] text-muted">
            <li>Approved message templates stored per workspace</li>
            <li>Student selection with phone number and course context</li>
            <li>Editable draft before queueing</li>
            <li>Per-student WhatsApp opt-in, checked before queueing and approving</li>
            <li>Human approval recorded per draft (status stops at approved)</li>
            <li>Outbox that a future integration can read and send</li>
            <li>Webhook verification and signature check ready for real credentials</li>
          </ul>
        </Card>
        <Card className="p-5">
          <h3 className="flex items-center gap-2 text-[13.5px] font-semibold">
            <Info className="size-4 text-warning" /> Required for go-live
          </h3>
          <ul className="mt-2 flex flex-col gap-1.5 text-[12.5px] text-muted">
            <li>Meta Business verification and a WhatsApp Business account</li>
            <li>A dedicated phone number and display name approval</li>
            <li>Template approval in the WhatsApp Manager</li>
            <li>A server-side sending endpoint, webhook and opt-in records</li>
          </ul>
        </Card>
      </div>
    </div>
  )
}

function fillTemplate(text: string, lead: Lead | undefined) {
  return text.replace(/{{\s*(\w+)\s*}}/g, (match, key: string) => {
    if (!lead) return match
    switch (key) {
      case 'student_name':
        return lead.studentName
      case 'parent_name':
        return lead.parentName ?? 'Parent'
      case 'course':
        return lead.course ?? match
      case 'counsellor_name':
        return lead.counsellorName ?? 'your counsellor'
      default:
        return match
    }
  })
}
