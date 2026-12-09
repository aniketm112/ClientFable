import { BookOpenCheck, Download, Layers, Pencil, Plus, Trash2, Upload, UserPlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'

import { KbForm } from '../components/leadpilot'
import { PublicFaqCard } from '../components/PublicFaqCard'
import { Avatar, Badge, Button, ConfirmDialog, Field, Input, PageHeader, Select, Skeleton, useToast } from '../components/ui'
import { api, useApiMutation, useKb, useMe, useMembers } from '../lib/api'
import { WORKSPACE_INDUSTRIES, type KbEntry, type WorkspaceRole } from '../../shared/types'
import type { StageDef } from '../../shared/industries'

export function Settings() {
  const { data: me } = useMe()
  const { data: kb, isLoading: kbLoading } = useKb()
  const toast = useToast()
  const [name, setName] = useState<string | null>(null)
  const [contact, setContact] = useState<{ phone: string; email: string; address: string; timings: string } | null>(null)
  const [confirm, setConfirm] = useState<'reset' | 'clear' | null>(null)
  const [kbForm, setKbForm] = useState<'new' | KbEntry | null>(null)
  const [deletingKb, setDeletingKb] = useState<KbEntry | undefined>()
  const { data: members } = useMembers()
  const [stages, setStages] = useState<StageDef[] | null>(null)
  const [industryChoice, setIndustryChoice] = useState<string | null>(null)
  const [invite, setInvite] = useState({ email: '', role: 'staff' as WorkspaceRole })
  const canManage = Boolean(me?.permissions.includes('settings.write'))
  // Backup, restore and clear are Business Admin operations; the server also enforces this.
  const canResetData = Boolean(me?.permissions.includes('data.reset'))

  useEffect(() => {
    if (me && !stages) setStages(me.config.stages.map((stage) => ({ ...stage })))
  }, [me, stages])

  const saveStages = useApiMutation(
    (list: StageDef[]) => api('/workspace/stages', { method: 'PATCH', json: { stages: list } }),
    ['me', 'leads', 'dashboard', 'analytics', 'counsellors'],
    { onSuccess: () => toast('Pipeline updated'), onError: (error) => toast(error.message, 'danger') },
  )
  const changeIndustry = useApiMutation(
    (industry: string) => api('/workspace/industry', { method: 'PATCH', json: { industry } }),
    ['me', 'leads', 'lead', 'dashboard', 'analytics', 'counsellors', 'setup', 'courses'],
    {
      onSuccess: () => {
        toast('Industry updated — pipeline reset to its default')
        setStages(null)
        setIndustryChoice(null)
      },
      onError: (error) => toast(error.message, 'danger'),
    },
  )
  const inviteMember = useApiMutation(
    (input: { email: string; role: WorkspaceRole }) => api('/members/invite', { method: 'POST', json: input }),
    ['members'],
    {
      onSuccess: () => {
        setInvite({ email: '', role: 'staff' })
        toast('Invitation saved for that email')
      },
      onError: (error) => toast(error.message, 'danger'),
    },
  )
  const changeRole = useApiMutation(
    (input: { sub: string; role: WorkspaceRole }) => api(`/members/${input.sub}`, { method: 'PATCH', json: { role: input.role } }),
    ['members'],
    { onError: (error) => toast(error.message, 'danger') },
  )
  const removeMember = useApiMutation((sub: string) => api(`/members/${sub}`, { method: 'DELETE' }), ['members'], {
    onSuccess: () => toast('Team member removed'),
    onError: (error) => toast(error.message, 'danger'),
  })
  const revokeInvite = useApiMutation((id: string) => api(`/members/invites/${id}`, { method: 'DELETE' }), ['members'], {
    onError: (error) => toast(error.message, 'danger'),
  })

  const rename = useApiMutation((value: string) => api('/workspace', { method: 'PATCH', json: { name: value } }), ['me'], {
    onSuccess: () => toast('Institute name updated'),
  })
  const reset = useApiMutation(
    () => api('/workspace/reset', { method: 'POST' }),
    ['me', 'dashboard', 'analytics', 'leads', 'lead', 'followups', 'counsellors', 'whatsapp', 'kb'],
    {
      onSuccess: () => {
        setConfirm(null)
        toast('Sample data restored')
      },
    },
  )
  const clear = useApiMutation(
    () => api('/workspace/data', { method: 'DELETE' }),
    ['me', 'dashboard', 'analytics', 'leads', 'lead', 'followups', 'counsellors', 'whatsapp', 'kb'],
    {
      onSuccess: () => {
        setConfirm(null)
        toast('Workspace cleared')
      },
    },
  )
  const removeKb = useApiMutation((id: string) => api(`/assistant/kb/${id}`, { method: 'DELETE' }), ['kb'], {
    onSuccess: () => {
      setDeletingKb(undefined)
      toast('Approved answer removed')
    },
  })
  const saveContact = useApiMutation(
    (input: { phone: string; email: string; address: string; timings: string }) =>
      api('/workspace', {
        method: 'PATCH',
        json: { contactPhone: input.phone, contactEmail: input.email, address: input.address, timings: input.timings },
      }),
    ['me', 'setup'],
    { onSuccess: () => toast('Contact details updated'), onError: (error) => toast(error.message, 'danger') },
  )

  useEffect(() => {
    if (!me || contact) return
    setContact({
      phone: me.workspace.contactPhone ?? '',
      email: me.workspace.contactEmail ?? '',
      address: me.workspace.address ?? '',
      timings: me.workspace.timings ?? '',
    })
  }, [me, contact])

  async function restoreBackup(file: File) {
    try {
      const backup = JSON.parse(await file.text()) as { workspace?: { name?: string } }
      const name = window.prompt(
        `Restoring replaces this workspace's enquiries, notes, follow-ups, courses, counsellors and FAQs. Type the workspace name (${me?.workspace.name}) to confirm.`,
      )
      if (!name) return
      await api('/workspace/restore', { method: 'POST', json: { backup, confirm: name } })
      toast('Backup restored')
      window.location.reload()
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not restore the backup.', 'danger')
    }
  }

  async function downloadBackup() {
    try {
      const response = await fetch('/api/workspace/backup', { credentials: 'same-origin', headers: { accept: 'application/json' } })
      if (!response.ok) throw new Error('Could not create the backup.')
      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `clientfable-backup-${new Date().toISOString().slice(0, 10)}.json`
      link.click()
      URL.revokeObjectURL(url)
      toast('Backup downloaded')
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not create the backup.', 'danger')
    }
  }

  if (!me) return null
  const value = name ?? me.workspace.name
  const entries = (kb?.items ?? []).filter((entry) => entry.status === 'approved')

  return (
    <div className="mx-auto max-w-[760px] px-4 py-5 sm:p-8">
      <PageHeader title="Settings" subtitle="Institute profile, approved answers and workspace data." />

      <section className="mt-8">
        <h2 className="text-[14px] font-semibold">Account</h2>
        <div className="mt-3 flex items-center gap-4 rounded-card border border-line bg-surface p-4">
          <Avatar name={me.user.name ?? me.user.email ?? 'You'} hue={210} src={me.user.picture} size={48} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-medium">{me.user.name ?? 'Signed in'}</p>
            {me.user.email && <p className="truncate text-[13px] text-muted">{me.user.email}</p>}
          </div>
          {me.capabilities.auth === 'freebuff' ? (
            <form method="post" action="/auth/freebuff/signout">
              <input type="hidden" name="returnTo" value="/" />
              <Button type="submit">Sign out</Button>
            </form>
          ) : (
            <Badge tone="warning">Development user</Badge>
          )}
        </div>
        {me.capabilities.auth === 'development' && (
          <p className="mt-2 text-[12.5px] text-faint">Sign in with Freebuff is not configured yet. Set FREEBUFF_CLIENT_ID to use real accounts.</p>
        )}
      </section>

      <section className="mt-8">
        <h2 className="text-[14px] font-semibold">Institute profile</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (value.trim() && value !== me.workspace.name) rename.mutate(value.trim())
          }}
          className="mt-3 flex items-end gap-2"
        >
          <Field label="Institute name" className="flex-1">
            <Input value={value} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Institute name" />
          </Field>
          <Button variant="primary" type="submit" loading={rename.isPending} disabled={!value.trim() || value === me.workspace.name}>
            Save
          </Button>
        </form>
        <p className="mt-2 text-[12.5px] text-faint">
          Shown across ClientFable. Courses, fees, counsellors and approved answers are managed in the{' '}
          <Link to="/setup" className="font-medium text-accent hover:underline">
            setup checklist
          </Link>
          .
        </p>
      </section>

      {canManage && (
        <section className="mt-8">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold">
            <Layers className="size-4 text-accent" />
            Industry & pipeline
          </h2>
          <p className="mt-1 text-[12.5px] text-muted">
            Your industry changes vocabulary, lead fields, enquiry types and default stages. You can rename stages and choose which count as won or lost.
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <Field label="Industry" className="min-w-[240px] flex-1">
              <Select value={industryChoice ?? me.workspace.industry} onChange={(e) => setIndustryChoice(e.target.value)}>
                {WORKSPACE_INDUSTRIES.map((industry) => (
                  <option key={industry.key} value={industry.key}>
                    {industry.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Button
              disabled={!industryChoice || industryChoice === me.workspace.industry}
              loading={changeIndustry.isPending}
              onClick={() => industryChoice && changeIndustry.mutate(industryChoice)}
            >
              Apply industry
            </Button>
          </div>
          <p className="mt-1.5 text-[12px] text-faint">Changing the industry resets custom stages to that industry's default. Existing records keep their stage.</p>

          <div className="mt-5 flex items-center justify-between">
            <h3 className="text-[13px] font-semibold">Pipeline stages</h3>
            <Button
              size="sm"
              onClick={() =>
                setStages((current) => [
                  ...(current ?? []),
                  { key: `stage_${Date.now().toString(36)}`, label: 'New stage', short: 'New', kind: 'open' },
                ])
              }
            >
              <Plus /> Add stage
            </Button>
          </div>
          <div className="mt-2 flex flex-col gap-2">
            {(stages ?? []).map((stage, index) => (
              <div key={stage.key} className="grid items-center gap-2 sm:grid-cols-[1fr_150px_auto]">
                <Input
                  aria-label={`Stage ${index + 1} label`}
                  value={stage.label}
                  onChange={(e) =>
                    setStages((current) =>
                      (current ?? []).map((entry, i) => (i === index ? { ...entry, label: e.target.value, short: e.target.value.slice(0, 12) } : entry)),
                    )
                  }
                  maxLength={40}
                />
                <Select
                  aria-label={`Stage ${index + 1} type`}
                  value={stage.kind}
                  onChange={(e) =>
                    setStages((current) => (current ?? []).map((entry, i) => (i === index ? { ...entry, kind: e.target.value as StageDef['kind'] } : entry)))
                  }
                >
                  <option value="open">Open</option>
                  <option value="won">Won</option>
                  <option value="lost">Lost</option>
                </Select>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ${stage.label}`}
                  disabled={(stages?.length ?? 0) <= 2}
                  onClick={() => setStages((current) => (current ?? []).filter((_, i) => i !== index))}
                >
                  <Trash2 />
                </Button>
              </div>
            ))}
          </div>
          <div className="mt-3 flex items-center gap-2">
            <Button
              variant="primary"
              loading={saveStages.isPending}
              disabled={!stages || !stages.some((s) => s.kind === 'won') || !stages.some((s) => s.kind === 'lost')}
              onClick={() => stages && saveStages.mutate(stages)}
            >
              Save pipeline
            </Button>
            <span className="text-[12px] text-faint">At least one won and one lost stage are required.</span>
          </div>
        </section>
      )}

      <section className="mt-8">
        <h2 className="text-[14px] font-semibold">Contact & timings</h2>
        <p className="mt-1 text-[12.5px] text-muted">Used by counsellors when sharing institute details with families.</p>
        {contact && (
          <form
            className="mt-3 grid gap-3 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault()
              saveContact.reset()
              saveContact.mutate(contact)
            }}
          >
            <Field label="Contact phone">
              <Input value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} placeholder="+91 98765 43210" />
            </Field>
            <Field label="Contact email">
              <Input type="email" value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} placeholder="office@institute.in" />
            </Field>
            <Field label="Address" className="sm:col-span-2">
              <Input value={contact.address} onChange={(e) => setContact({ ...contact, address: e.target.value })} placeholder="Building, street, area, city" />
            </Field>
            <Field label="Office / counselling timings" className="sm:col-span-2">
              <Input value={contact.timings} onChange={(e) => setContact({ ...contact, timings: e.target.value })} placeholder="Mon–Sat 9:00 AM–7:00 PM" />
            </Field>
            {saveContact.error && <p className="text-[13px] text-danger sm:col-span-2">{saveContact.error.message}</p>}
            <div className="sm:col-span-2">
              <Button variant="primary" type="submit" loading={saveContact.isPending}>
                Save contact details
              </Button>
            </div>
          </form>
        )}
      </section>

      <section className="mt-8">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-[14px] font-semibold">
              <BookOpenCheck className="size-4 text-accent" />
              AI knowledge base
            </h2>
            <p className="mt-1 max-w-md text-[12.5px] text-muted">
              The assistant quotes only these approved answers. Add fee details, batch timings, scholarship rules and policies here.
            </p>
          </div>
          <Button onClick={() => setKbForm('new')}>
            <Plus /> Add answer
          </Button>
        </div>

        <ul className="mt-3 divide-y divide-line rounded-card border border-line bg-surface">
          {kbLoading &&
            Array.from({ length: 3 }).map((_, i) => (
              <li key={i} className="p-4">
                <Skeleton className="h-4 w-2/3" />
              </li>
            ))}
          {entries.map((entry) => (
            <li key={entry.id} className="group flex items-start gap-3 p-4">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <Badge tone="accent">{entry.category}</Badge>
                  <p className="truncate text-[13.5px] font-medium">{entry.question}</p>
                </div>
                <p className="mt-1 line-clamp-2 text-[12.5px] leading-relaxed text-muted">{entry.answer}</p>
              </div>
              <div className="flex shrink-0 gap-0.5">
                <button
                  type="button"
                  aria-label="Edit approved answer"
                  onClick={() => setKbForm(entry)}
                  className="grid size-8 place-items-center rounded-tile text-faint hover:bg-surface-2 hover:text-fg"
                >
                  <Pencil className="size-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Delete approved answer"
                  onClick={() => setDeletingKb(entry)}
                  className="grid size-8 place-items-center rounded-tile text-faint hover:bg-surface-2 hover:text-danger"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            </li>
          ))}
          {kb && entries.length === 0 && (
            <li className="px-4 py-8 text-center text-[13px] text-muted">No approved answers yet. The assistant will escalate every question to a counsellor.</li>
          )}
        </ul>
      </section>

      {canManage && (
        <section className="mt-8">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold">
            <UserPlus className="size-4 text-accent" />
            Team access
          </h2>
          <p className="mt-1 text-[12.5px] text-muted">
            Invitations are matched when that email signs in with a verified account. Invitation emails are not sent yet — tell the person to sign in with the address you enter.
          </p>
          <form
            className="mt-3 flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (invite.email.trim()) inviteMember.mutate({ email: invite.email.trim(), role: invite.role })
            }}
          >
            <Field label="Email address" className="min-w-[220px] flex-1">
              <Input type="email" value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} placeholder="team@business.in" />
            </Field>
            <Field label="Role">
              <Select value={invite.role} onChange={(e) => setInvite({ ...invite, role: e.target.value as WorkspaceRole })}>
                <option value="staff">Staff</option>
                <option value="business_admin">Business Admin</option>
                <option value="viewer">Viewer</option>
              </Select>
            </Field>
            <Button type="submit" loading={inviteMember.isPending} disabled={!invite.email.trim()}>
              <Plus /> Invite
            </Button>
          </form>
          <ul className="mt-4 divide-y divide-line rounded-card border border-line bg-surface">
            {members?.items.map((member) => (
              <li key={member.userSub} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-medium">{member.name ?? member.email ?? member.userSub}</span>
                  <span className="block truncate text-[12px] text-faint">{member.email ?? 'No email on file'}</span>
                </span>
                <Select
                  aria-label={`Role for ${member.name ?? member.email ?? member.userSub}`}
                  value={member.role}
                  className="w-[150px]"
                  onChange={(e) => changeRole.mutate({ sub: member.userSub, role: e.target.value as WorkspaceRole })}
                >
                  <option value="staff">Staff</option>
                  <option value="business_admin">Business Admin</option>
                  <option value="viewer">Viewer</option>
                </Select>
                <Button variant="ghost" size="icon-sm" aria-label="Remove team member" onClick={() => removeMember.mutate(member.userSub)}>
                  <Trash2 />
                </Button>
              </li>
            ))}
            {members?.invites.map((pending) => (
              <li key={pending.id} className="flex items-center gap-2 px-3 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-medium">{pending.email}</span>
                  <span className="block text-[12px] text-faint">Invitation pending · {pending.role.replace('_', ' ')}</span>
                </span>
                <Button size="sm" onClick={() => revokeInvite.mutate(pending.id)}>
                  Revoke
                </Button>
              </li>
            ))}
            {members && members.items.length === 0 && members.invites.length === 0 && (
              <li className="px-3 py-6 text-center text-[12.5px] text-faint">No team members yet.</li>
            )}
          </ul>
        </section>
      )}

      <section className="mt-8">
        <h2 className="text-[14px] font-semibold">Connections</h2>
        <ul className="mt-3 divide-y divide-line rounded-card border border-line bg-surface">
          {(
            [
              ['Database', me.capabilities.database, 'D1 via the DB binding'],
              ['File storage', me.capabilities.files, 'R2 via the FILES binding'],
              ['Sign in with Freebuff', me.capabilities.auth === 'freebuff', 'FREEBUFF_CLIENT_ID'],
              ['AI assistant', true, 'Local matching · approved answers only'],
              ['WhatsApp Business API', false, 'Interface prepared · not connected'],
            ] as const
          ).map(([label, ok, detail]) => (
            <li key={label} className="flex h-13 items-center gap-3 px-4">
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px] font-medium">{label}</span>
                <span className="block truncate text-[12px] text-faint">{detail}</span>
              </span>
              <Badge tone={ok ? 'success' : 'neutral'} dot>
                {ok ? (label === 'AI assistant' ? 'Built in' : 'Connected') : 'Not connected'}
              </Badge>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[12px] text-faint">
          No external AI provider or WhatsApp credentials are configured. Nothing here sends messages or charges for API usage.
        </p>
      </section>

      {canResetData && (
      <section className="mt-8">
        <h2 className="flex items-center gap-2 text-[14px] font-semibold">
          Data & backups
          <Badge tone={me.workspace.mode === 'demo' ? 'warning' : 'success'} dot>
            {me.workspace.mode === 'demo' ? 'Sample workspace' : 'Real workspace'}
          </Badge>
        </h2>
        {me.workspace.mode === 'demo' && (
          <p className="mt-2 rounded-control border border-warning/30 bg-warning-soft/60 px-3 py-2 text-[12.5px] text-warning">
            This workspace contains fictional sample records. Clear it, or complete the setup checklist, before entering a real institute's enquiries.
          </p>
        )}
        <div className="mt-3 divide-y divide-line rounded-card border border-line bg-surface">
          <div className="flex items-center gap-3 p-4">
            <span className="min-w-0 flex-1">
              <span className="block text-[13.5px] font-medium">Download backup (JSON)</span>
              <span className="block text-[12.5px] text-muted">Every lead, note, follow-up, counsellor, course and approved answer in this workspace.</span>
            </span>
            <Button onClick={downloadBackup}>
              <Download /> Backup
            </Button>
          </div>
          <div className="flex items-center gap-3 p-4">
            <span className="min-w-0 flex-1">
              <span className="block text-[13.5px] font-medium">Restore from backup (JSON)</span>
              <span className="block text-[12.5px] text-muted">Replaces enquiries, notes, follow-ups, courses, counsellors and FAQs from a backup of this workspace. CRM records are left untouched.</span>
            </span>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-control border border-line px-3 py-2 text-[13px] font-medium hover:bg-raised">
              <Upload className="size-4" /> Restore
              <input
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ''
                  if (file) void restoreBackup(file)
                }}
              />
            </label>
          </div>
          <div className="flex items-center gap-3 p-4">
            <span className="min-w-0 flex-1">
              <span className="block text-[13.5px] font-medium">Restore sample data</span>
              <span className="block text-[12.5px] text-muted">Replaces everything with fictional counsellors, enquiries, follow-ups and approved answers.</span>
            </span>
            <Button onClick={() => setConfirm('reset')}>Restore</Button>
          </div>
          <div className="flex items-center gap-3 p-4">
            <span className="min-w-0 flex-1">
              <span className="block text-[13.5px] font-medium">Clear workspace</span>
              <span className="block text-[12.5px] text-muted">Deletes every lead, note, follow-up, template and approved answer. This cannot be undone.</span>
            </span>
            <Button variant="danger" onClick={() => setConfirm('clear')}>
              Clear
            </Button>
          </div>
        </div>
      </section>
      )}

      <div className="mt-6">
        <PublicFaqCard canManage={canManage} />
      </div>

      <KbForm open={kbForm !== null} initial={kbForm === 'new' ? undefined : (kbForm ?? undefined)} onClose={() => setKbForm(null)} />
      <ConfirmDialog
        open={Boolean(deletingKb)}
        onClose={() => setDeletingKb(undefined)}
        onConfirm={() => deletingKb && removeKb.mutate(deletingKb.id)}
        loading={removeKb.isPending}
        title="Remove this approved answer?"
        description="The assistant will stop using it immediately."
        confirmLabel="Remove"
      />
      <ConfirmDialog
        open={confirm === 'reset'}
        onClose={() => setConfirm(null)}
        onConfirm={() => reset.mutate(undefined)}
        loading={reset.isPending}
        title="Restore sample data?"
        description="Everything in the workspace is replaced with the fictional ClientFable demo set. Existing records are discarded."
        confirmLabel="Restore"
        requireText="RESET"
      />
      <ConfirmDialog
        open={confirm === 'clear'}
        onClose={() => setConfirm(null)}
        onConfirm={() => clear.mutate(undefined)}
        loading={clear.isPending}
        title="Clear the workspace?"
        description="Every enquiry, note, follow-up, counsellor, template and approved answer is deleted. This cannot be undone."
        confirmLabel="Clear everything"
        requireText="CLEAR"
      />
    </div>
  )
}
