import { CalendarCheck, CalendarPlus, Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { FollowUpForm } from '../components/leadpilot'
import { Avatar, Badge, Button, Checkbox, ConfirmDialog, EmptyState, PageHeader, Select, Skeleton } from '../components/ui'
import { api, useApiMutation, useCounsellors, useFollowUps } from '../lib/api'
import { cx } from '../lib/cx'
import { dueLabel } from '../lib/format'
import type { FollowUp } from '../../shared/types'

const channelLabel: Record<FollowUp['channel'], string> = {
  call: 'Call',
  whatsapp: 'WhatsApp',
  email: 'Email',
  in_person: 'In person',
}

export function FollowUps() {
  const [params, setParams] = useSearchParams()
  const counsellorId = params.get('counsellorId') ?? ''
  const status = params.get('status') ?? 'all'
  const { data, isLoading } = useFollowUps({ counsellorId, scope: status })
  const { data: counsellors } = useCounsellors()
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<FollowUp | undefined>()
  const [deleting, setDeleting] = useState<FollowUp | undefined>()

  const toggle = useApiMutation(
    (input: { id: string; done: boolean }) => api(`/followups/${input.id}`, { method: 'PATCH', json: { done: input.done } }),
    ['followups', 'dashboard', 'leads', 'lead', 'analytics', 'counsellors'],
    { onSuccess: () => setEditing(undefined) },
  )
  const remove = useApiMutation((id: string) => api(`/followups/${id}`, { method: 'DELETE' }), ['followups', 'dashboard', 'leads', 'lead', 'analytics', 'counsellors'], {
    onSuccess: () => setDeleting(undefined),
  })
  function setFilter(next: { counsellorId?: string; status?: string }) {
    const merged = new URLSearchParams(params)
    for (const [key, value] of Object.entries(next)) {
      if (value && value !== 'all') merged.set(key, value)
      else merged.delete(key)
    }
    setParams(merged, { replace: true })
  }

  const items = data?.items ?? []
  const now = Date.now()
  const endOfToday = new Date().setHours(23, 59, 59, 999)
  const endOfWeek = endOfToday + 6 * 86_400_000

  const groups = [
    { key: 'overdue', title: 'Overdue', items: items.filter((f) => !f.doneAt && f.dueAt < now), tone: 'text-danger' },
    { key: 'today', title: 'Today', items: items.filter((f) => !f.doneAt && f.dueAt >= now && f.dueAt <= endOfToday), tone: '' },
    { key: 'week', title: 'This week', items: items.filter((f) => !f.doneAt && f.dueAt > endOfToday && f.dueAt <= endOfWeek), tone: '' },
    { key: 'later', title: 'Later', items: items.filter((f) => !f.doneAt && f.dueAt > endOfWeek), tone: '' },
    { key: 'done', title: 'Completed', items: items.filter((f) => f.doneAt), tone: '' },
  ].filter((group) => group.items.length > 0)

  const openCount = items.filter((f) => !f.doneAt).length
  const overdueCount = items.filter((f) => !f.doneAt && f.dueAt < now).length

  return (
    <div className="mx-auto max-w-[980px] px-4 py-5 sm:p-8">
      <PageHeader
        title="Follow-ups"
        subtitle={data ? `${openCount} open${overdueCount ? ` · ${overdueCount} overdue` : ''}` : undefined}
        actions={
          <>
            <Select aria-label="Filter follow-ups by status" value={status} onChange={(e) => setFilter({ status: e.target.value })} className="w-[140px]">
              <option value="all">All statuses</option>
              <option value="open">Open</option>
              <option value="overdue">Overdue</option>
              <option value="done">Completed</option>
            </Select>
            <Select aria-label="Filter follow-ups by counsellor" value={counsellorId} onChange={(e) => setFilter({ counsellorId: e.target.value })} className="hidden w-[170px] sm:block">
              <option value="">All counsellors</option>
              {counsellors?.items.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
            <Button variant="primary" onClick={() => setCreating(true)}>
              <CalendarPlus />
              Schedule
            </Button>
          </>
        }
      />

      {isLoading && (
        <div className="mt-6 flex flex-col gap-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-14 rounded-control" />
          ))}
        </div>
      )}

      {data && items.length === 0 && (
        <EmptyState
          icon={<CalendarCheck />}
          title="No follow-ups yet"
          description="Schedule a call, campus visit or WhatsApp reply and it will appear here with an overdue warning when it slips."
          action={
            <Button variant="primary" onClick={() => setCreating(true)}>
              <CalendarPlus /> Schedule follow-up
            </Button>
          }
        />
      )}

      <div className="mt-6 flex flex-col gap-7">
        {groups.map((group) => (
          <section key={group.key}>
            <h2 className={cx('flex items-center gap-2 text-[13px] font-semibold', group.tone)}>
              {group.title}
              <span className="font-normal tabular-nums text-faint">{group.items.length}</span>
            </h2>
            <ul className="mt-2 divide-y divide-line rounded-card border border-line bg-surface">
              {group.items.map((item) => {
                const due = dueLabel(item.dueAt)
                return (
                  <li key={item.id} className="group flex items-center gap-3 px-3 py-2.5">
                    <Checkbox
                      aria-label={`Complete follow-up for ${item.studentName ?? 'student'}`}
                      checked={Boolean(item.doneAt)}
                      onChange={(e) => toggle.mutate({ id: item.id, done: e.target.checked })}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        {item.leadId ? (
                          <Link to={`/leads?lead=${item.leadId}`} className="truncate text-[13.5px] font-medium hover:underline">
                            {item.studentName ?? 'Student'}
                          </Link>
                        ) : (
                          <span className="truncate text-[13.5px] font-medium">Student</span>
                        )}
                        <Badge tone="neutral">{channelLabel[item.channel]}</Badge>
                      </div>
                      <p className={cx('truncate text-[12.5px] text-muted', Boolean(item.doneAt) && 'text-faint')}>
                        {item.note ?? 'Follow up with the student'}
                        {item.counsellorName && <span className="text-faint"> · {item.counsellorName}</span>}
                      </p>
                    </div>
                    {item.doneAt ? (
                      <Badge tone="success">Done</Badge>
                    ) : (
                      <Badge tone={due.tone === 'muted' ? 'neutral' : due.tone}>{due.label}</Badge>
                    )}
                    <button
                      type="button"
                      aria-label="Edit follow-up"
                      onClick={() => setEditing(item)}
                      className="grid size-8 place-items-center rounded-tile text-faint opacity-0 transition-opacity hover:bg-surface-2 hover:text-fg group-hover:opacity-100"
                    >
                      <Pencil className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Delete follow-up"
                      onClick={() => setDeleting(item)}
                      className="grid size-8 place-items-center rounded-tile text-faint opacity-0 transition-opacity hover:bg-surface-2 hover:text-danger group-hover:opacity-100"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>

      <p className="mt-8 flex items-center gap-2 text-[12px] text-faint">
        <Avatar name="ClientFable" hue={235} size={18} />
        Completing a follow-up asks for nothing extra — add a counsellor note from the lead to keep the full history.
      </p>

      <FollowUpForm open={creating} onClose={() => setCreating(false)} />
      <FollowUpForm open={Boolean(editing)} initial={editing} onClose={() => setEditing(undefined)} />
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(undefined)}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
        loading={remove.isPending}
        title="Delete this follow-up?"
        description={`${deleting?.studentName ?? 'This'} follow-up will be removed from the schedule. Completed history is lost.`}
        confirmLabel="Delete"
      />
    </div>
  )
}
