import { ArrowUpRight, CalendarClock, Pencil, Plus, Target, Trash2, Users } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { CounsellorForm } from '../components/leadpilot'
import { Avatar, Badge, Button, ConfirmDialog, Dialog, EmptyState, PageHeader, Skeleton } from '../components/ui'
import { api, useApiMutation, useCounsellors } from '../lib/api'
import { cx } from '../lib/cx'
import { percent } from '../lib/format'
import type { Counsellor } from '../../shared/types'

export function Counsellors() {
  const { data, isLoading } = useCounsellors()
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<Counsellor | undefined>()
  const [deleting, setDeleting] = useState<Counsellor | undefined>()
  const remove = useApiMutation((id: string) => api(`/counsellors/${id}`, { method: 'DELETE' }), ['counsellors', 'leads', 'dashboard', 'analytics', 'followups'], {
    onSuccess: () => setDeleting(undefined),
  })

  const team = data?.items ?? []
  const totalLeads = team.reduce((sum, c) => sum + c.leadCount, 0)
  const totalConverted = team.reduce((sum, c) => sum + c.convertedCount, 0)
  const totalOverdue = team.reduce((sum, c) => sum + c.overdueFollowUps, 0)

  return (
    <div className="mx-auto max-w-[1180px] px-4 py-5 sm:p-8">
      <PageHeader
        title="Counsellors"
        subtitle={data ? `${team.filter((c) => c.active).length} active · ${totalLeads} assigned enquiries · ${totalOverdue} overdue follow-ups` : undefined}
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus />
            Add counsellor
          </Button>
        }
      />

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Team size', value: String(team.length), icon: Users },
          { label: 'Assigned leads', value: String(totalLeads), icon: Target },
          { label: 'Converted', value: String(totalConverted), icon: ArrowUpRight },
          { label: 'Overall conversion', value: totalLeads ? percent(totalConverted / totalLeads) : '0%', icon: CalendarClock },
        ].map((stat) => (
          <div key={stat.label} className="rounded-card border border-line bg-surface p-4">
            <div className="flex items-center justify-between text-muted">
              <span className="text-[12.5px]">{stat.label}</span>
              <stat.icon className="size-4" />
            </div>
            <p className="mt-2 text-[22px] font-semibold tabular-nums">{stat.value}</p>
          </div>
        ))}
      </div>

      {isLoading && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-[190px] rounded-card" />
          ))}
        </div>
      )}

      {data && team.length === 0 && (
        <EmptyState
          icon={<Users />}
          title="No counsellors yet"
          description="Add your admissions team so enquiries can be assigned and performance tracked."
          action={
            <Button variant="primary" onClick={() => setCreating(true)}>
              <Plus /> Add counsellor
            </Button>
          }
        />
      )}

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {team.map((c) => {
          const targetRate = c.target ? Math.min(1, c.convertedCount / c.target) : 0
          return (
            <article key={c.id} className="rounded-card border border-line bg-surface p-5 shadow-card">
              <div className="flex items-start gap-3">
                <Avatar name={c.name} hue={c.hue} size={44} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h2 className="truncate text-[15px] font-semibold">{c.name}</h2>
                    <Badge tone={c.active ? 'success' : 'neutral'} dot>
                      {c.active ? 'Active' : 'Inactive'}
                    </Badge>
                  </div>
                  <p className="text-[12.5px] text-muted">{c.role}</p>
                  <p className="mt-0.5 truncate text-[12px] text-faint">
                    {c.email ?? 'No email'} · {c.phone ?? 'No phone'}
                  </p>
                </div>
                <div className="flex items-center gap-0.5">
                  <Button variant="ghost" size="icon-sm" aria-label="Edit counsellor" onClick={() => setEditing(c)}>
                    <Pencil />
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label="Delete counsellor" onClick={() => setDeleting(c)}>
                    <Trash2 />
                  </Button>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-4 gap-2 rounded-control bg-bg p-3 text-center">
                {[
                  ['Leads', c.leadCount],
                  ['Converted', c.convertedCount],
                  ['Rate', percent(c.conversionRate)],
                  ['Overdue', c.overdueFollowUps],
                ].map(([label, value]) => (
                  <div key={label as string}>
                    <p className={cx('text-[15px] font-semibold tabular-nums', label === 'Overdue' && Number(value) > 0 && 'text-danger')}>{value}</p>
                    <p className="text-[11px] text-faint">{label}</p>
                  </div>
                ))}
              </div>

              <div className="mt-3">
                <div className="flex items-center justify-between text-[11.5px] text-muted">
                  <span>Monthly target · {c.target} admissions</span>
                  <span className="tabular-nums">{percent(targetRate)}</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2">
                  <div className="h-full rounded-full bg-success" style={{ width: `${targetRate * 100}%` }} />
                </div>
              </div>

              <Link
                to={`/leads?counsellorId=${c.id}`}
                className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-tile border border-line px-3 text-[12.5px] font-medium transition-colors hover:bg-surface-2"
              >
                View assigned leads <ArrowUpRight className="size-3.5" />
              </Link>
            </article>
          )
        })}
      </div>

      <CounsellorForm open={creating} onClose={() => setCreating(false)} />
      <CounsellorForm open={Boolean(editing)} initial={editing} onClose={() => setEditing(undefined)} />
      {deleting && deleting.leadCount > 0 ? (
        <Dialog
          open
          onClose={() => setDeleting(undefined)}
          title="Reassign enquiries first"
          width={420}
          footer={<Button onClick={() => setDeleting(undefined)}>Close</Button>}
        >
          <p className="text-[13.5px] leading-relaxed text-muted">
            {deleting.name} still has {deleting.leadCount} assigned {deleting.leadCount === 1 ? 'enquiry' : 'enquiries'}. Move them to another
            counsellor before removing this account so no student is left without an owner.
          </p>
          <Link
            to={`/leads?counsellorId=${deleting.id}`}
            className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-control border border-line px-3 text-[13px] font-medium hover:bg-surface-2"
          >
            View assigned leads <ArrowUpRight className="size-3.5" />
          </Link>
        </Dialog>
      ) : (
        <ConfirmDialog
          open={Boolean(deleting)}
          onClose={() => setDeleting(undefined)}
          onConfirm={() => deleting && remove.mutate(deleting.id)}
          loading={remove.isPending}
          title={`Remove ${deleting?.name ?? 'counsellor'}?`}
          description={remove.error ? remove.error.message : 'This account is removed. Their completed follow-up history stays in the database.'}
          confirmLabel="Remove"
        />
      )}
    </div>
  )
}
