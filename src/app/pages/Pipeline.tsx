import { DndContext, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core'
import { CSS } from '@dnd-kit/utilities'
import { CalendarClock, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'

import { LeadDrawer, LeadForm, PriorityBadge, stageDotFor } from '../components/leadpilot'
import { Avatar, Badge, Button, PageHeader, Skeleton, useToast } from '../components/ui'
import { api, useApiMutation, useLeads, useWorkspaceConfig } from '../lib/api'
import { cx } from '../lib/cx'
import { dueLabel, rupees, shortDate } from '../lib/format'
import type { Lead, LeadStage } from '../../shared/types'

export function Pipeline() {
  const { data, isLoading } = useLeads({ pageSize: 200 })
  const config = useWorkspaceConfig()
  const [params, setParams] = useSearchParams()
  const [creating, setCreating] = useState<LeadStage | null>(null)
  const selected = params.get('lead')
  const items = data?.items ?? []
  const terminal = new Set(config.stages.filter((stage) => stage.kind !== 'open').map((stage) => stage.key))
  const open = items.filter((lead) => !terminal.has(lead.stage))

  return (
    <div className="flex h-full flex-col">
      <div className="mx-auto w-full max-w-[1500px] px-5 pt-5 sm:px-8 sm:pt-8">
        <PageHeader
          title="Lead pipeline"
          subtitle={data ? `${open.length} open enquiries · ${rupees(open.reduce((sum, lead) => sum + lead.feeValue, 0))} potential fees` : undefined}
          actions={
            <Button variant="primary" onClick={() => setCreating(config.stages[0]?.key ?? 'new')}>
              <Plus />
              New enquiry
            </Button>
          }
        />
      </div>

      {isLoading ? (
        <div className="mx-auto mt-6 grid w-full max-w-[1760px] grid-cols-2 gap-3 px-5 sm:grid-cols-4 sm:px-8 xl:grid-cols-8">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-[300px] rounded-card" />
          ))}
        </div>
      ) : (
        <Board items={items} onOpen={(id) => setParams({ lead: id }, { replace: true })} onAdd={(stage) => setCreating(stage)} />
      )}

      <LeadForm open={creating !== null} onClose={() => setCreating(null)} defaults={{ stage: creating ?? 'new' }} />
      <LeadDrawer id={selected} onClose={() => setParams({}, { replace: true })} />
    </div>
  )
}

function Board({ items, onOpen, onAdd }: { items: Lead[]; onOpen: (id: string) => void; onAdd: (stage: LeadStage) => void }) {
  const toast = useToast()
  const config = useWorkspaceConfig()
  const [local, setLocal] = useState(items)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const [focusId, setFocusId] = useState<string | null>(null)
  useEffect(() => setLocal(items), [items])
  // A keyboard move re-mounts the card in its new column, so focus is restored
  // by id after React has placed it there.
  useEffect(() => {
    if (!focusId) return
    document.querySelector<HTMLElement>(`[data-lead-card="${focusId}"]`)?.focus()
    setFocusId(null)
  }, [local, focusId])

  const move = useApiMutation((input: { id: string; stage: LeadStage }) => api(`/leads/${input.id}`, { method: 'PATCH', json: { stage: input.stage } }), [
    'leads',
    'lead',
    'dashboard',
    'analytics',
    'followups',
    'counsellors',
  ])

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))

  function onDragEnd(event: DragEndEvent) {
    const { active, over } = event
    setActiveId(null)
    if (!over) return
    const stage = over.id as LeadStage
    if (!config.stages.some((s) => s.key === stage)) return
    const lead = local.find((l) => l.id === active.id)
    if (!lead || lead.stage === stage) return
    const previous = local
    setLocal((prev) => prev.map((l) => (l.id === active.id ? { ...l, stage } : l)))
    move.mutate(
      { id: lead.id, stage },
      {
        onError: (error) => {
          // Put the card back where it was so the board never lies about the database.
          setLocal(previous)
          toast(error instanceof Error ? error.message : 'Could not move this enquiry', 'danger')
        },
      },
    )
  }

  /** Moves a focused card one column left (-1) or right (+1) with the keyboard. */
  function moveByKeyboard(id: string, delta: number) {
    const lead = local.find((l) => l.id === id)
    if (!lead) return
    const index = config.stages.findIndex((s) => s.key === lead.stage)
    const target = config.stages[index + delta]
    if (!target) {
      setAnnouncement(delta < 0 ? 'Already in the first stage.' : 'Already in the last stage.')
      return
    }
    if (target.key === lead.stage) return
    const previous = local
    setLocal((prev) => prev.map((l) => (l.id === id ? { ...l, stage: target.key } : l)))
    setAnnouncement(`${lead.studentName} moved to ${target.label}.`)
    setFocusId(id)
    move.mutate(
      { id, stage: target.key },
      {
        onError: (error) => {
          setLocal(previous)
          setAnnouncement(`Could not move ${lead.studentName}. ${error instanceof Error ? error.message : ''}`.trim())
          setFocusId(id)
        },
      },
    )
  }

  return (
    <DndContext
      sensors={sensors}
      onDragStart={(e: DragStartEvent) => setActiveId(String(e.active.id))}
      onDragEnd={onDragEnd}
      onDragCancel={() => (setActiveId(null), setLocal(items))}
    >
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      <div className="scrollbar-thin mt-6 flex-1 overflow-x-auto px-5 pb-6 sm:px-8">
        <div
          className="mx-auto grid h-full max-w-[1760px] gap-3"
          style={{ gridTemplateColumns: `repeat(${config.stages.length}, minmax(170px, 1fr))`, minWidth: `${config.stages.length * 180}px` }}
        >
          {config.stages.map((stage) => (
            <Column
              key={stage.key}
              stage={stage.key}
              label={stage.short}
              leads={local.filter((lead) => lead.stage === stage.key)}
              activeId={activeId}
              onOpen={onOpen}
              onMove={moveByKeyboard}
              onAdd={() => onAdd(stage.key)}
            />
          ))}
        </div>
      </div>
    </DndContext>
  )
}

function Column({
  stage,
  label,
  leads,
  activeId,
  onOpen,
  onMove,
  onAdd,
}: {
  stage: LeadStage
  label: string
  leads: Lead[]
  activeId: string | null
  onOpen: (id: string) => void
  onMove: (id: string, delta: number) => void
  onAdd: () => void
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage })
  const config = useWorkspaceConfig()
  return (
    <section className="flex min-h-0 flex-col">
      <header className="flex h-9 items-center gap-2 px-1">
        <span className={cx('round size-2', stageDotFor(config, stage))} />
        <h2 className="text-[13px] font-semibold">{label}</h2>
        <span className="text-[12px] tabular-nums text-faint">{leads.length}</span>
        <span className="ml-auto text-[12px] tabular-nums text-muted">{rupees(leads.reduce((sum, lead) => sum + lead.feeValue, 0))}</span>
      </header>
      <div
        ref={setNodeRef}
        className={cx(
          'flex min-h-[160px] flex-1 flex-col gap-2 rounded-card border border-dashed p-2 transition-colors',
          isOver ? 'border-accent/50 bg-accent-soft/40' : 'border-transparent bg-bg/70',
        )}
      >
        {leads.map((lead) => (
          <PipelineCard
            key={lead.id}
            lead={lead}
            onOpen={() => onOpen(lead.id)}
            onMove={(delta) => onMove(lead.id, delta)}
            dragging={activeId === lead.id}
          />
        ))}
        <button
          type="button"
          onClick={onAdd}
          className="flex h-9 items-center justify-center gap-1.5 rounded-control text-[12.5px] text-faint transition-colors hover:bg-surface hover:text-fg"
        >
          <Plus className="size-3.5" />
          Add
        </button>
      </div>
    </section>
  )
}

function PipelineCard({
  lead,
  onOpen,
  onMove,
  dragging,
}: {
  lead: Lead
  onOpen: () => void
  onMove: (delta: number) => void
  dragging: boolean
}) {
  const { attributes, listeners, setNodeRef, transform } = useDraggable({ id: lead.id })
  const due = dueLabel(lead.nextFollowUp ?? lead.followUpAt)
  return (
    <div
      ref={setNodeRef}
      data-lead-card={lead.id}
      style={{ transform: CSS.Translate.toString(transform) }}
      {...attributes}
      {...listeners}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onOpen()
        } else if (event.key === 'ArrowRight') {
          event.preventDefault()
          onMove(1)
        } else if (event.key === 'ArrowLeft') {
          event.preventDefault()
          onMove(-1)
        }
      }}
      aria-description="Press Enter to open. Press left or right arrow to move this enquiry one stage."
      className={cx('rounded-[14px] outline-offset-2', dragging && 'opacity-40')}
    >
      <article className="cursor-grab rounded-[14px] border border-line bg-surface p-3 text-left shadow-card transition-[box-shadow,border-color] hover:border-line-strong active:cursor-grabbing">
        <div className="flex items-start justify-between gap-2">
          <p className="line-clamp-1 text-[13.5px] font-medium leading-snug">{lead.studentName}</p>
          <PriorityBadge priority={lead.priority} />
        </div>
        <p className="mt-0.5 line-clamp-1 text-[12px] text-muted">{lead.course ?? 'Course not set'}</p>
        <div className="mt-2 flex flex-wrap gap-1">
          <Badge tone="neutral">{lead.source}</Badge>
          {lead.nextFollowUp ?? lead.followUpAt ? (
            <Badge tone={due.tone === 'muted' ? 'neutral' : due.tone}>
              <CalendarClock className="size-3" />
              {due.tone === 'danger' || due.tone === 'warning' ? due.label : shortDate(lead.nextFollowUp ?? lead.followUpAt)}
            </Badge>
          ) : null}
        </div>
        <div className="mt-3 flex items-center justify-between">
          <span className="text-[12.5px] font-semibold tabular-nums">{rupees(lead.feeValue)}</span>
          {lead.counsellorName && <Avatar name={lead.counsellorName} hue={lead.counsellorHue ?? 220} size={22} />}
        </div>
      </article>
    </div>
  )
}

