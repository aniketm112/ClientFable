import { CalendarClock, ChevronLeft, ChevronRight, MoreHorizontal, Plus, Search, Users } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'

import { LeadDrawer, LeadForm, StageBadge } from '../components/leadpilot'
import { Avatar, Button, ConfirmDialog, EmptyState, Input, Menu, PageHeader, Select, Skeleton } from '../components/ui'
import { api, useApiMutation, useCounsellors, useLeadMeta, useLeads, useWorkspaceConfig } from '../lib/api'
import { cx } from '../lib/cx'
import { dueLabel, shortDate } from '../lib/format'
import type { Lead } from '../../shared/types'

export function Leads() {
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const stage = params.get('stage') ?? ''
  const source = params.get('source') ?? ''
  const course = params.get('course') ?? ''
  const counsellorId = params.get('counsellorId') ?? ''
  const sort = (params.get('sort') as 'recent' | 'name' | 'followup') ?? 'recent'
  const page = Number(params.get('page') ?? 0)
  const selected = params.get('lead')

  const { data, isLoading, isFetching } = useLeads({ q, stage, source, course, counsellorId, sort, page })
  const { data: counsellors } = useCounsellors()
  const { data: meta } = useLeadMeta()
  const config = useWorkspaceConfig()
  const title = config.terminology.leadPlural.charAt(0).toUpperCase() + config.terminology.leadPlural.slice(1)
  const filtered = Boolean(q || stage || source || course || counsellorId)
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<Lead | undefined>()
  const [deleting, setDeleting] = useState<Lead | undefined>()
  const remove = useApiMutation((id: string) => api(`/leads/${id}`, { method: 'DELETE' }), ['leads', 'lead', 'dashboard', 'analytics', 'followups'], {
    onSuccess: () => setDeleting(undefined),
  })

  function update(next: Record<string, string>) {
    const merged = new URLSearchParams(params)
    for (const [key, value] of Object.entries(next)) {
      if (value) merged.set(key, value)
      else merged.delete(key)
    }
    if (!('page' in next) && !('lead' in next)) merged.delete('page')
    setParams(merged, { replace: true })
  }

  function openLead(id: string) {
    const merged = new URLSearchParams(params)
    merged.set('lead', id)
    setParams(merged, { replace: true })
  }

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-5 sm:p-8">
      <PageHeader
        title={title}
        subtitle={data ? `${data.total} ${data.total === 1 ? config.terminology.lead : config.terminology.leadPlural} in this workspace` : undefined}
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus />
            New {config.terminology.lead}
          </Button>
        }
      />

      <div className="mt-6 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <Input
            type="search"
            value={q}
            onChange={(e) => update({ q: e.target.value })}
            placeholder={`Search ${config.terminology.leadPlural}, phone, ${config.terminology.course}`}
            className="pl-9"
          />
        </div>
        <Select aria-label="Filter by stage" value={stage} onChange={(e) => update({ stage: e.target.value })} className="w-[150px]">
          <option value="">All stages</option>
          {config.stages.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </Select>
        <Select aria-label="Filter by source" value={source} onChange={(e) => update({ source: e.target.value })} className="w-[150px]">
          <option value="">All sources</option>
          {config.sources.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </Select>
        <Select aria-label="Filter by course" value={course} onChange={(e) => update({ course: e.target.value })} className="w-[190px]">
          <option value="">All {config.terminology.coursePlural}</option>
          {meta?.courses.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </Select>
        <Select aria-label="Filter by counsellor" value={counsellorId} onChange={(e) => update({ counsellorId: e.target.value })} className="w-[160px]">
          <option value="">All {config.terminology.staffPlural}</option>
          {counsellors?.items.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <Select aria-label="Sort enquiries by" value={sort} onChange={(e) => update({ sort: e.target.value })} className="w-[150px]">
          <option value="recent">Recently updated</option>
          <option value="followup">Follow-up date</option>
          <option value="name">{config.labels.personName}</option>
        </Select>
      </div>

      {filtered && (
        <div className="mt-3 flex items-center gap-2 text-[12.5px] text-muted">
          <span>Filtered view</span>
          <button type="button" onClick={() => setParams({}, { replace: true })} className="rounded-[6px] bg-surface-2 px-2 py-0.5 text-fg hover:bg-raised">
            Clear all
          </button>
        </div>
      )}

      <div className={cx('mt-4 overflow-hidden rounded-card border border-line transition-opacity', isFetching && !isLoading && 'opacity-70')}>
        <div className="overflow-x-auto">
          <table className="w-full table-fixed border-collapse text-left text-[13.5px]">
            <thead>
              <tr className="h-10 border-b border-line bg-bg/60 text-[12.5px] text-muted">
                <th className="w-[26%] px-4 font-medium">{config.labels.personName}</th>
                <th className="hidden w-[16%] px-4 font-medium md:table-cell">Contact</th>
                <th className="hidden w-[12%] px-4 font-medium lg:table-cell">Source</th>
                <th className="w-[17%] px-4 font-medium">Stage</th>
                <th className="hidden w-[15%] px-4 font-medium lg:table-cell">{config.terminology.staff.charAt(0).toUpperCase() + config.terminology.staff.slice(1)}</th>
                <th className="w-[14%] px-4 font-medium">Follow-up</th>
                <th className="w-12 px-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {isLoading &&
                Array.from({ length: 8 }).map((_, i) => (
                  <tr key={i} className="h-14">
                    <td className="px-4">
                      <div className="flex items-center gap-3">
                        <Skeleton className="round size-8" />
                        <Skeleton className="h-3.5 w-36" />
                      </div>
                    </td>
                    <td className="hidden px-4 md:table-cell">
                      <Skeleton className="h-3.5 w-24" />
                    </td>
                    <td className="hidden px-4 lg:table-cell">
                      <Skeleton className="h-3.5 w-16" />
                    </td>
                    <td className="px-4">
                      <Skeleton className="h-6 w-20" />
                    </td>
                    <td className="hidden px-4 lg:table-cell">
                      <Skeleton className="h-3.5 w-24" />
                    </td>
                    <td className="px-4">
                      <Skeleton className="h-3.5 w-14" />
                    </td>
                    <td />
                  </tr>
                ))}
              {data?.items.map((lead) => {
                const due = dueLabel(lead.nextFollowUp ?? lead.followUpAt)
                return (
                  <tr key={lead.id} onClick={() => openLead(lead.id)} className="h-14 cursor-pointer transition-colors hover:bg-surface-2/60">
                    <td className="px-4">
                      <div className="flex items-center gap-3">
                        <Avatar name={lead.studentName} hue={lead.counsellorHue ?? 220} size={32} />
                        <div className="min-w-0">
                          <p className="truncate font-medium">{lead.studentName}</p>
                          <p className="truncate text-[12px] text-faint">{[lead.course, lead.priority === 'high' ? 'High priority' : null].filter(Boolean).join(' · ') || '—'}</p>
                        </div>
                      </div>
                    </td>
                    <td className="hidden px-4 md:table-cell">
                      <p className="truncate text-muted">{lead.phone}</p>
                      <p className="truncate text-[12px] text-faint">{[lead.grade, lead.city].filter(Boolean).join(' · ')}</p>
                    </td>
                    <td className="hidden truncate px-4 text-muted lg:table-cell">{lead.source}</td>
                    <td className="px-4">
                      <StageBadge stage={lead.stage} />
                    </td>
                    <td className="hidden px-4 lg:table-cell">
                      {lead.counsellorName ? (
                        <span className="flex items-center gap-2 text-muted">
                          <Avatar name={lead.counsellorName} hue={lead.counsellorHue ?? 220} size={20} />
                          <span className="truncate">{lead.counsellorName.split(' ')[0]}</span>
                        </span>
                      ) : (
                        <span className="text-faint">Unassigned</span>
                      )}
                    </td>
                    <td className="px-4">
                      {lead.nextFollowUp ?? lead.followUpAt ? (
                        <span className="inline-flex items-center gap-1.5">
                          <CalendarClock className="size-3.5 text-faint" />
                          <span className={cx('text-[12.5px] tabular-nums', due.tone === 'danger' && 'font-medium text-danger')}>
                            {due.tone === 'danger' || due.tone === 'warning' ? due.label : shortDate(lead.nextFollowUp ?? lead.followUpAt)}
                          </span>
                        </span>
                      ) : (
                        <span className="text-[12.5px] text-faint">Not set</span>
                      )}
                    </td>
                    <td className="px-2 text-right" onClick={(e) => e.stopPropagation()}>
                      <Menu
                        trigger={
                          <Button variant="ghost" size="icon-sm" aria-label="More actions">
                            <MoreHorizontal />
                          </Button>
                        }
                        items={[
                          { label: 'Open enquiry', onSelect: () => openLead(lead.id) },
                          { label: 'Edit', onSelect: () => setEditing(lead) },
                          { label: 'Delete', danger: true, onSelect: () => setDeleting(lead) },
                        ]}
                      />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {data && data.items.length === 0 && (
          <EmptyState
            icon={<Users />}
            title={filtered ? `No ${config.terminology.leadPlural} match` : `No ${config.terminology.leadPlural} yet`}
            description={filtered ? 'Try a different search or clear the filters.' : `Add the first ${config.terminology.lead} to start the follow-up flow.`}
            action={
              filtered ? (
                <Button onClick={() => setParams({}, { replace: true })}>Clear filters</Button>
              ) : (
                <Button variant="primary" onClick={() => setCreating(true)}>
                  <Plus /> New {config.terminology.lead}
                </Button>
              )
            }
          />
        )}
      </div>

      {data && totalPages > 1 && (
        <div className="mt-3 flex items-center justify-between text-[13px] text-muted">
          <span>
            Page {page + 1} of {totalPages}
          </span>
          <div className="flex gap-1">
            <Button size="icon-sm" disabled={page === 0} onClick={() => update({ page: String(page - 1) })} aria-label="Previous page">
              <ChevronLeft />
            </Button>
            <Button size="icon-sm" disabled={page + 1 >= totalPages} onClick={() => update({ page: String(page + 1) })} aria-label="Next page">
              <ChevronRight />
            </Button>
          </div>
        </div>
      )}

      <LeadForm open={creating} onClose={() => setCreating(false)} onSaved={(lead) => openLead(lead.id)} />
      <LeadForm open={Boolean(editing)} initial={editing} onClose={() => setEditing(undefined)} />
      <LeadDrawer id={selected} onClose={() => update({ lead: '' })} />
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(undefined)}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
        loading={remove.isPending}
        title={`Delete ${deleting?.studentName ?? 'enquiry'}?`}
        description="Their notes and follow-ups are removed too. This cannot be undone."
      />
    </div>
  )
}
