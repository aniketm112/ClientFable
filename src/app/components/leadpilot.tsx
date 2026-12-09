import { CalendarClock, Mail, MessageSquare, Pencil, Phone, Plus, Trash2 } from 'lucide-react'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'

import { api, useApiMutation, useCounsellors, useCourses, useLead, useLeads, useWorkspaceConfig } from '../lib/api'
import { cx } from '../lib/cx'
import { dueLabel, fromDateInput, rupees, toDateInput } from '../lib/format'
import { LEAD_PRIORITIES, type Counsellor, type FollowUp, type KbEntry, type Lead, type LeadPriority, type LeadStage, type WorkspaceConfig } from '../../shared/types'
import { Avatar, Badge, Button, Checkbox, ConfirmDialog, Dialog, Drawer, EmptyState, Field, Input, Select, Skeleton, Textarea, useFieldId, useToast } from './ui'

type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info'

const priorityTone: Record<LeadPriority, Tone> = { high: 'danger', medium: 'warning', low: 'neutral' }

// Colour follows the stage's meaning (open / won / lost), so a custom pipeline
// looks right without code changes. Unknown keys from an old pipeline still get
// a stable, neutral badge.
export function stageToneFor(config: WorkspaceConfig, stage: LeadStage): Tone {
  const def = config.stages.find((entry) => entry.key === stage)
  if (def) return def.kind === 'won' ? 'success' : def.kind === 'lost' ? 'danger' : 'accent'
  return 'neutral'
}

export function stageDotFor(config: WorkspaceConfig, stage: LeadStage): string {
  const def = config.stages.find((entry) => entry.key === stage)
  if (def) return def.kind === 'won' ? 'bg-success' : def.kind === 'lost' ? 'bg-danger' : 'bg-accent'
  return 'bg-faint'
}

export function stageLabelFor(config: WorkspaceConfig, stage: LeadStage): string {
  return config.stages.find((entry) => entry.key === stage)?.label ?? stage
}

export function StageBadge({ stage, dot = true }: { stage: LeadStage; dot?: boolean }) {
  const config = useWorkspaceConfig()
  return (
    <Badge tone={stageToneFor(config, stage)} dot={dot}>
      {stageLabelFor(config, stage)}
    </Badge>
  )
}

export function PriorityBadge({ priority }: { priority: LeadPriority }) {
  return <Badge tone={priorityTone[priority]}>{priority[0].toUpperCase() + priority.slice(1)}</Badge>
}

function FieldInput(props: React.ComponentPropsWithoutRef<typeof Input>) {
  const id = useFieldId()
  return <Input id={id} {...props} />
}
function FieldSelect(props: React.ComponentPropsWithoutRef<typeof Select>) {
  const id = useFieldId()
  return <Select id={id} {...props} />
}
function FieldTextarea(props: React.ComponentPropsWithoutRef<typeof Textarea>) {
  const id = useFieldId()
  return <Textarea id={id} {...props} />
}

const invalidateLead = ['leads', 'lead', 'dashboard', 'analytics', 'followups', 'counsellors', 'whatsapp', 'search']

const EXAM_OPTIONS = ['JEE', 'NEET', 'MHT-CET', 'CUET', 'Foundation', 'Other']

export function LeadForm({
  open,
  onClose,
  initial,
  defaults,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  initial?: Lead
  defaults?: { stage?: LeadStage; counsellorId?: string | null; source?: string }
  onSaved?: (lead: Lead) => void
}) {
  const toast = useToast()
  const formId = useId()
  const formRef = useRef<HTMLFormElement>(null)
  const config = useWorkspaceConfig()
  const { data: counsellors } = useCounsellors()
  const { data: coursesData } = useCourses()
  const [form, setForm] = useState(() => blankLead(initial, defaults, config))
  const [errors, setErrors] = useState<{ studentName?: string; phone?: string; email?: string }>({})
  useEffect(() => {
    if (open) {
      setForm(blankLead(initial, defaults, config))
      setErrors({})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initial])

  const courseList = coursesData?.items ?? []
  const currentCourse = courseList.find((course) => course.id === form.courseId)
  const legacyCourse = !currentCourse && form.course.trim() ? form.course.trim() : ''
  const courseValue = currentCourse ? currentCourse.id : legacyCourse ? '__legacy__' : ''
  // Archived courses are hidden from new selections but stay visible when the
  // lead already points at one, so editing other fields never loses the course.
  const courseOptions = courseList.filter((course) => course.active || course.id === form.courseId)

  const save = useApiMutation(
    (input: ReturnType<typeof blankLead>) => {
      // Only one of the two course fields is meaningful: an ID for a managed
      // course, or free text preserved from a historical record.
      const payload = {
        ...input,
        category: input.category || null,
        courseId: input.courseId || null,
        course: input.courseId ? null : input.course.trim() || null,
        feeValue: Number(input.feeValue) || 0,
        followUpAt: fromDateInput(input.followUp),
      }
      return initial
        ? api<{ lead: Lead }>(`/leads/${initial.id}`, { method: 'PATCH', json: payload })
        : api<{ lead: Lead }>('/leads', { method: 'POST', json: payload })
    },
    invalidateLead,
    {
      onSuccess: (result) => {
        toast(initial ? 'Lead updated' : 'Enquiry added')
        setErrors({})
        onSaved?.(result.lead)
        onClose()
      },
      onError: (error) => {
        // Attach a server rejection to the field it names, so the message is
        // read with that input instead of floating at the end of the form.
        const message = error.message
        const lower = message.toLowerCase()
        if (lower.includes('phone')) setErrors({ phone: message })
        else if (lower.includes('email')) setErrors({ email: message })
        else if (lower.includes('name')) setErrors({ studentName: message })
      },
    },
  )

  function validate(input: ReturnType<typeof blankLead>) {
    const next: typeof errors = {}
    if (!input.studentName.trim()) next.studentName = `Enter the ${config.terminology.lead} name.`
    const digits = input.phone.replace(/\D/g, '')
    if (!input.phone.trim()) next.phone = 'Phone number is required.'
    else if (digits.length < 10 || digits.length > 13) next.phone = 'Enter a valid phone number (10–13 digits).'
    if (input.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) next.email = 'Enter a valid email address.'
    return next
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={initial ? `Edit ${config.terminology.lead}` : `New ${config.terminology.lead}`}
      description={initial ? undefined : `Record a ${config.terminology.lead} so it enters the follow-up queue.`}
      width={600}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form={formId} loading={save.isPending}>
            {initial ? 'Save changes' : 'Add enquiry'}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        ref={formRef}
        noValidate
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          save.reset()
          const next = validate(form)
          setErrors(next)
          if (Object.keys(next).length > 0) {
            requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
            return
          }
          save.mutate(form)
        }}
        className="grid gap-4"
      >
        {Object.keys(errors).length > 0 && (
          <p role="alert" className="rounded-control border border-danger/30 bg-danger-soft px-3 py-2 text-[13px] text-danger">
            Check the highlighted fields and try again.
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={config.labels.personName}>
            <FieldInput
              required
              value={form.studentName}
              onChange={(e) => setForm({ ...form, studentName: e.target.value })}
              placeholder="Full name"
              data-field="studentName"
              aria-invalid={errors.studentName ? true : undefined}
              aria-describedby={errors.studentName ? `${formId}-student-error` : undefined}
            />
            {errors.studentName && (
              <p id={`${formId}-student-error`} className="text-[12.5px] text-danger">
                {errors.studentName}
              </p>
            )}
          </Field>
          {config.show.parent && (
            <Field label={config.labels.parent}>
              <FieldInput value={form.parentName} onChange={(e) => setForm({ ...form, parentName: e.target.value })} placeholder="Optional" />
            </Field>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Phone">
            <FieldInput
              required
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="+91 98765 43210"
              data-field="phone"
              aria-invalid={errors.phone ? true : undefined}
              aria-describedby={errors.phone ? `${formId}-phone-error` : undefined}
            />
            {errors.phone && (
              <p id={`${formId}-phone-error`} className="text-[12.5px] text-danger">
                {errors.phone}
              </p>
            )}
          </Field>
          <Field label="Email">
            <FieldInput
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="optional"
              data-field="email"
              aria-invalid={errors.email ? true : undefined}
              aria-describedby={errors.email ? `${formId}-email-error` : undefined}
            />
            {errors.email && (
              <p id={`${formId}-email-error`} className="text-[12.5px] text-danger">
                {errors.email}
              </p>
            )}
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {config.show.city && (
            <Field label="City">
              <FieldInput value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} placeholder="City" />
            </Field>
          )}
          {config.show.grade && (
            <Field label="Grade">
              <FieldInput value={form.grade} onChange={(e) => setForm({ ...form, grade: e.target.value })} placeholder="Class 12" />
            </Field>
          )}
          {config.show.exam && (
            <Field label="Exam">
              <FieldSelect value={form.exam} onChange={(e) => setForm({ ...form, exam: e.target.value })}>
                {EXAM_OPTIONS.map((exam) => (
                  <option key={exam}>{exam}</option>
                ))}
              </FieldSelect>
            </Field>
          )}
          <Field label={config.terminology.category}>
            <FieldSelect value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              <option value="">Not specified</option>
              {config.categories.map((category) => (
                <option key={category}>{category}</option>
              ))}
            </FieldSelect>
          </Field>
        </div>
        <div>
          <Field label={config.labels.course}>
            <FieldSelect
              value={courseValue}
              onChange={(e) => {
                const value = e.target.value
                if (value === '__legacy__') setForm({ ...form, courseId: '', course: legacyCourse })
                else if (!value) setForm({ ...form, courseId: '', course: '' })
                else setForm({ ...form, courseId: value, course: '' })
              }}
            >
              <option value="">No course</option>
              {courseOptions.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.active ? course.name : `${course.name} (archived)`}
                </option>
              ))}
              {legacyCourse && <option value="__legacy__">{legacyCourse} (not in course list)</option>}
            </FieldSelect>
          </Field>
          {legacyCourse && (
            <div className="mt-2">
              <FieldInput
                value={form.course}
                onChange={(e) => setForm({ ...form, course: e.target.value })}
                placeholder="Course name"
                aria-label="Course name not in the course list"
              />
            </div>
          )}
          {coursesData && coursesData.items.every((course) => !course.active) && (
            <p className="mt-1.5 text-[12px] text-faint">No active courses yet — add or restore them in the setup checklist.</p>
          )}
        </div>
        {config.fields.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-3">
            {config.fields.map((field) => (
              <Field key={field.key} label={field.label}>
                {field.type === 'select' ? (
                  <FieldSelect
                    value={form.customFields[field.key] ?? ''}
                    onChange={(e) => setForm({ ...form, customFields: { ...form.customFields, [field.key]: e.target.value } })}
                  >
                    <option value="">Not specified</option>
                    {field.options?.map((option) => (
                      <option key={option}>{option}</option>
                    ))}
                  </FieldSelect>
                ) : (
                  <FieldInput
                    type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'}
                    min={field.type === 'number' ? 0 : undefined}
                    value={form.customFields[field.key] ?? ''}
                    onChange={(e) => setForm({ ...form, customFields: { ...form.customFields, [field.key]: e.target.value } })}
                    placeholder={field.placeholder ?? (field.type === 'number' ? '0' : 'Optional')}
                  />
                )}
              </Field>
            ))}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Source">
            <FieldSelect value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })}>
              {config.sources.map((source) => (
                <option key={source}>{source}</option>
              ))}
            </FieldSelect>
          </Field>
          <Field label="Stage">
            <FieldSelect value={form.stage} onChange={(e) => setForm({ ...form, stage: e.target.value as LeadStage })}>
              {config.stages.map((stage) => (
                <option key={stage.key} value={stage.key}>
                  {stage.label}
                </option>
              ))}
            </FieldSelect>
          </Field>
          <Field label="Priority">
            <FieldSelect value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as LeadPriority })}>
              {LEAD_PRIORITIES.map((priority) => (
                <option key={priority} value={priority}>
                  {priority[0].toUpperCase() + priority.slice(1)}
                </option>
              ))}
            </FieldSelect>
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={config.terminology.staff.charAt(0).toUpperCase() + config.terminology.staff.slice(1)}>
            <FieldSelect value={form.counsellorId} onChange={(e) => setForm({ ...form, counsellorId: e.target.value })}>
              <option value="">Unassigned</option>
              {counsellors?.items.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </FieldSelect>
          </Field>
          <Field label="Course fee (₹)">
            <FieldInput type="number" min={0} step={1000} value={form.feeValue} onChange={(e) => setForm({ ...form, feeValue: e.target.value })} />
          </Field>
          <Field label="Next follow-up">
            <FieldInput type="date" value={form.followUp} onChange={(e) => setForm({ ...form, followUp: e.target.value })} />
          </Field>
        </div>
        <Field label={`${config.terminology.lead.charAt(0).toUpperCase() + config.terminology.lead.slice(1)} notes`}>
          <FieldTextarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder={config.labels.notes} />
        </Field>
        <label className="flex items-start gap-2.5 text-[13px] text-muted">
          <Checkbox className="mt-0.5" checked={form.waConsent} onChange={(e) => setForm({ ...form, waConsent: e.target.checked })} />
          <span>
            Student or parent has opted in to WhatsApp messages.
            <span className="block text-[12px] text-faint">Messages cannot be queued for this student without recorded consent.</span>
          </span>
        </label>
        {save.error && (
          <p role="alert" className="text-[13px] text-danger">
            {save.error.message}
          </p>
        )}
      </form>
    </Dialog>
  )
}

function blankLead(initial?: Lead, defaults?: { stage?: LeadStage; counsellorId?: string | null; source?: string }, config?: WorkspaceConfig) {
  const fallbackSource = config?.sources[0] ?? 'Website'
  const fallbackStage = config?.stages[0]?.key ?? 'new'
  return {
    studentName: initial?.studentName ?? '',
    parentName: initial?.parentName ?? '',
    phone: initial?.phone ?? '',
    email: initial?.email ?? '',
    city: initial?.city ?? '',
    grade: initial?.grade ?? '',
    exam: initial?.exam ?? (config?.show.exam ? 'JEE' : ''),
    category: initial?.category ?? '',
    customFields: initial?.customFields ?? ({} as Record<string, string>),
    course: initial?.course ?? '',
    courseId: initial?.courseId ?? '',
    source: initial?.source ?? defaults?.source ?? fallbackSource,
    stage: initial?.stage ?? defaults?.stage ?? (fallbackStage as LeadStage),
    priority: initial?.priority ?? ('medium' as LeadPriority),
    counsellorId: initial?.counsellorId ?? defaults?.counsellorId ?? '',
    feeValue: initial ? String(initial.feeValue) : '',
    followUp: toDateInput(initial?.followUpAt ?? null),
    notes: initial?.notes ?? '',
    waConsent: initial?.waConsent ?? false,
  }
}

export function CounsellorForm({
  open,
  onClose,
  initial,
}: {
  open: boolean
  onClose: () => void
  initial?: Counsellor
}) {
  const toast = useToast()
  const formId = useId()
  const [form, setForm] = useState(() => blankCounsellor(initial))
  useEffect(() => {
    if (open) setForm(blankCounsellor(initial))
  }, [open, initial])

  const save = useApiMutation(
    (input: ReturnType<typeof blankCounsellor>) => {
      const payload = { ...input, target: Number(input.target) || 0 }
      return initial
        ? api(`/counsellors/${initial.id}`, { method: 'PATCH', json: payload })
        : api('/counsellors', { method: 'POST', json: payload })
    },
    ['counsellors', 'leads', 'dashboard', 'analytics'],
    {
      onSuccess: () => {
        toast(initial ? 'Counsellor updated' : 'Counsellor added')
        onClose()
      },
    },
  )

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={initial ? 'Edit counsellor' : 'Add counsellor'}
      width={480}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form={formId} loading={save.isPending}>
            {initial ? 'Save changes' : 'Add counsellor'}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(e) => {
          e.preventDefault()
          save.reset()
          save.mutate(form)
        }}
        className="grid gap-4"
      >
        <Field label="Full name">
          <FieldInput required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Role">
            <FieldInput value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} placeholder="Counsellor" />
          </Field>
          <Field label="Monthly target">
            <FieldInput type="number" min={0} max={500} value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Email">
            <FieldInput type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Field>
          <Field label="Phone">
            <FieldInput value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </Field>
        </div>
        <label className="flex items-center gap-2.5 text-[13.5px]">
          <Checkbox checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
          Active and accepting new leads
        </label>
        {save.error && <p className="text-[13px] text-danger">{save.error.message}</p>}
      </form>
    </Dialog>
  )
}

function blankCounsellor(initial?: Counsellor) {
  return {
    name: initial?.name ?? '',
    role: initial?.role ?? 'Counsellor',
    target: initial ? String(initial.target) : '30',
    email: initial?.email ?? '',
    phone: initial?.phone ?? '',
    active: initial?.active ?? true,
  }
}

export function FollowUpForm({
  open,
  onClose,
  initial,
  lead,
}: {
  open: boolean
  onClose: () => void
  initial?: FollowUp
  lead?: { id: string; studentName: string } | null
}) {
  const toast = useToast()
  const formId = useId()
  const { data: leads } = useLeads({ pageSize: 200, sort: 'name' })
  const [form, setForm] = useState(() => blankFollowUp(initial, lead))
  useEffect(() => {
    if (open) setForm(blankFollowUp(initial, lead))
  }, [open, initial, lead])

  const save = useApiMutation(
    (input: ReturnType<typeof blankFollowUp>) => {
      const payload = {
        leadId: input.leadId || null,
        channel: input.channel,
        note: input.note,
        dueAt: fromDateInput(input.due),
      }
      return initial ? api(`/followups/${initial.id}`, { method: 'PATCH', json: payload }) : api('/followups', { method: 'POST', json: payload })
    },
    invalidateLead,
    {
      onSuccess: () => {
        toast(initial ? 'Follow-up updated' : 'Follow-up scheduled')
        onClose()
      },
    },
  )

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={initial ? 'Edit follow-up' : 'Schedule follow-up'}
      width={460}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form={formId} loading={save.isPending}>
            {initial ? 'Save' : 'Schedule'}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(e) => {
          e.preventDefault()
          save.reset()
          save.mutate(form)
        }}
        className="grid gap-4"
      >
        {!initial && !lead && (
          <Field label="Lead">
            <FieldSelect required value={form.leadId} onChange={(e) => setForm({ ...form, leadId: e.target.value })}>
              <option value="">Choose a student</option>
              {leads?.items.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.studentName} · {l.phone}
                </option>
              ))}
            </FieldSelect>
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Due date">
            <FieldInput required type="date" value={form.due} onChange={(e) => setForm({ ...form, due: e.target.value })} />
          </Field>
          <Field label="Channel">
            <FieldSelect value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value as FollowUp['channel'] })}>
              <option value="call">Phone call</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="email">Email</option>
              <option value="in_person">In person</option>
            </FieldSelect>
          </Field>
        </div>
        <Field label="What needs to happen?">
          <FieldTextarea value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Confirm demo slot, share fee structure…" />
        </Field>
        {save.error && <p className="text-[13px] text-danger">{save.error.message}</p>}
      </form>
    </Dialog>
  )
}

function blankFollowUp(initial?: FollowUp, lead?: { id: string; studentName: string } | null) {
  return {
    leadId: initial?.leadId ?? lead?.id ?? '',
    channel: initial?.channel ?? ('call' as FollowUp['channel']),
    note: initial?.note ?? '',
    due: toDateInput(initial?.dueAt ?? Date.now() + 86_400_000),
  }
}

export function KbForm({
  open,
  onClose,
  initial,
}: {
  open: boolean
  onClose: () => void
  initial?: KbEntry
}) {
  const toast = useToast()
  const formId = useId()
  const [form, setForm] = useState(() => ({ category: initial?.category ?? '', question: initial?.question ?? '', answer: initial?.answer ?? '' }))
  useEffect(() => {
    if (open) setForm({ category: initial?.category ?? '', question: initial?.question ?? '', answer: initial?.answer ?? '' })
  }, [open, initial])
  const save = useApiMutation(
    (input: typeof form) => (initial ? api(`/assistant/kb/${initial.id}`, { method: 'PATCH', json: input }) : api('/assistant/kb', { method: 'POST', json: input })),
    ['kb'],
    {
      onSuccess: () => {
        toast(initial ? 'Approved answer updated' : 'Approved answer added')
        onClose()
      },
    },
  )
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={initial ? 'Edit approved answer' : 'Add approved answer'}
      description="The assistant can only quote what you approve here."
      width={520}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form={formId} loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(e) => {
          e.preventDefault()
          save.reset()
          save.mutate(form)
        }}
        className="grid gap-4"
      >
        <Field label="Category">
          <FieldInput required value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="Fees" />
        </Field>
        <Field label="Question families ask">
          <FieldInput required value={form.question} onChange={(e) => setForm({ ...form, question: e.target.value })} placeholder="Is there a scholarship?" />
        </Field>
        <Field label="Approved answer">
          <FieldTextarea required value={form.answer} onChange={(e) => setForm({ ...form, answer: e.target.value })} className="min-h-[140px]" />
        </Field>
        {save.error && <p className="text-[13px] text-danger">{save.error.message}</p>}
      </form>
    </Dialog>
  )
}

const noteKinds = [
  { key: 'note', label: 'Note', icon: MessageSquare },
  { key: 'call', label: 'Call', icon: Phone },
  { key: 'whatsapp', label: 'WhatsApp', icon: MessageSquare },
  { key: 'email', label: 'Email', icon: Mail },
] as const

export function NoteComposer({ leadId }: { leadId: string }) {
  const [kind, setKind] = useState<(typeof noteKinds)[number]['key']>('note')
  const [body, setBody] = useState('')
  const add = useApiMutation(
    (input: { kind: string; body: string }) => api(`/leads/${leadId}/notes`, { method: 'POST', json: input }),
    ['lead', 'leads', 'dashboard', 'analytics'],
    { onSuccess: () => setBody('') },
  )
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (body.trim()) add.mutate({ kind, body })
      }}
      className="rounded-card border border-line-strong bg-surface p-2 focus-within:border-accent focus-within:ring-[3px] focus-within:ring-accent/15"
    >
      <Textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="Record what was discussed…"
        className="min-h-[72px] border-0 bg-transparent px-2 focus:ring-0"
      />
      <div className="flex items-center justify-between gap-2 px-1 pb-1">
        <div className="flex gap-0.5">
          {noteKinds.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setKind(key)}
              className={cx(
                'inline-flex h-8 items-center gap-1.5 rounded-tile px-2 text-[12.5px] font-medium transition-colors',
                kind === key ? 'bg-surface-2 text-fg' : 'text-muted hover:text-fg',
              )}
            >
              <Icon className="size-3.5" />
              <span className="hidden sm:inline">{label}</span>
            </button>
          ))}
        </div>
        <Button variant="primary" size="sm" type="submit" disabled={!body.trim()} loading={add.isPending}>
          Add
        </Button>
      </div>
    </form>
  )
}

export function LeadDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const navigate = useNavigate()
  const { data, isLoading } = useLead(id)
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [scheduling, setScheduling] = useState(false)

  const updateStage = useApiMutation((stage: LeadStage) => api(`/leads/${id}`, { method: 'PATCH', json: { stage } }), invalidateLead)
  const assign = useApiMutation((counsellorId: string) => api(`/leads/${id}`, { method: 'PATCH', json: { counsellorId: counsellorId || null } }), invalidateLead)
  const toggleFollowUp = useApiMutation((input: { followUpId: string; done: boolean }) => api(`/followups/${input.followUpId}`, { method: 'PATCH', json: { done: input.done } }), invalidateLead)
  const removeNote = useApiMutation((noteId: string) => api(`/leads/${id}/notes/${noteId}`, { method: 'DELETE' }), ['lead', 'leads'])
  const remove = useApiMutation(() => api(`/leads/${id}`, { method: 'DELETE' }), invalidateLead, {
    onSuccess: () => {
      setDeleting(false)
      onClose()
    },
  })

  const { data: counsellors } = useCounsellors()
  const config = useWorkspaceConfig()
  const lead = data?.lead

  return (
    <>
      <Drawer
        open={Boolean(id)}
        onClose={onClose}
        title={lead?.studentName ?? 'Enquiry'}
        width={580}
        header={
          lead && (
            <div className="flex items-center gap-2">
              <StageBadge stage={lead.stage} />
              <span className="text-[13px] text-muted">{lead.course ?? 'Course not set'}</span>
              <div className="ml-auto flex items-center gap-1">
                <Button variant="ghost" size="icon-sm" aria-label="Edit lead" onClick={() => setEditing(true)}>
                  <Pencil />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label="Delete lead" onClick={() => setDeleting(true)}>
                  <Trash2 />
                </Button>
              </div>
            </div>
          )
        }
      >
        {isLoading && !lead ? (
          <div className="flex flex-col gap-3 p-5">
            <Skeleton className="h-24" />
            <Skeleton className="h-40" />
          </div>
        ) : lead ? (
          <div className="flex flex-col gap-6 p-5">
            <div>
              <div className="flex items-center gap-3">
                <Avatar name={lead.studentName} hue={lead.counsellorHue ?? 220} size={44} />
                <div className="min-w-0">
                  <h2 className="truncate text-[19px] font-semibold tracking-tight">{lead.studentName}</h2>
                  <p className="text-[13px] text-muted">
                    {[lead.grade, lead.exam, lead.city].filter(Boolean).join(' · ') || 'Student enquiry'}
                  </p>
                </div>
                <PriorityBadge priority={lead.priority} />
              </div>
              <div className="mt-4 grid gap-2 text-[13.5px] sm:grid-cols-2">
                <a href={`tel:${lead.phone}`} className="inline-flex items-center gap-2 rounded-control border border-line px-3 py-2 hover:bg-surface-2">
                  <Phone className="size-4 text-muted" /> {lead.phone}
                  {lead.waConsent ? (
                    <Badge tone="success" className="ml-auto">
                      WhatsApp opt-in
                    </Badge>
                  ) : (
                    <Badge tone="neutral" className="ml-auto">
                      No WhatsApp consent
                    </Badge>
                  )}
                </a>
                {lead.email ? (
                  <a href={`mailto:${lead.email}`} className="inline-flex truncate items-center gap-2 rounded-control border border-line px-3 py-2 hover:bg-surface-2">
                    <Mail className="size-4 shrink-0 text-muted" /> <span className="truncate">{lead.email}</span>
                  </a>
                ) : (
                  <span className="inline-flex items-center gap-2 rounded-control border border-line px-3 py-2 text-faint">
                    <Mail className="size-4" /> No email
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-card bg-bg p-4 text-[13px] sm:grid-cols-3">
              {([
                ...(config.show.parent ? ([['Parent', lead.parentName]] as [string, string | null][]) : []),
                ['Source', lead.source] as [string, string | null],
                [config.terminology.category, lead.category] as [string, string | null],
                ...config.fields.map((field) => [field.label, lead.customFields?.[field.key] ?? null] as [string, string | null]),
                ['Course fee', lead.feeValue ? rupees(lead.feeValue) : '—'] as [string, string | null],
                ['Enquiry date', new Date(lead.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })] as [string, string | null],
                ['Last contact', lead.lastContactAt ? new Date(lead.lastContactAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—'] as [string, string | null],
                [config.labels.course, lead.course] as [string, string | null],
              ]).map(([label, value]) => (
                <div key={label}>
                  <p className="text-[11.5px] uppercase tracking-wide text-faint">{label}</p>
                  <p className="mt-0.5 truncate font-medium">{value ?? '—'}</p>
                </div>
              ))}
            </div>

            <div>
              <h3 className="text-[13px] font-semibold">Pipeline stage</h3>
              <div className="mt-2 flex flex-wrap gap-1 rounded-control bg-bg p-1">
                {config.stages.map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => updateStage.mutate(s.key)}
                    className={cx(
                      'h-8 truncate rounded-[9px] px-1 text-[12px] font-medium transition-colors',
                      lead.stage === s.key ? 'bg-surface text-fg shadow-card' : 'text-muted hover:text-fg',
                    )}
                  >
                    {s.short}
                  </button>
                ))}
              </div>
            </div>

            {lead.notes && (
              <div className="rounded-card border border-line bg-bg p-3">
                <h3 className="text-[12px] font-semibold uppercase tracking-wide text-faint">Enquiry notes</h3>
                <p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-fg/90">{lead.notes}</p>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <h3 className="text-[13px] font-semibold">Assigned {config.terminology.staff}</h3>
                <Select value={lead.counsellorId ?? ''} onChange={(e) => assign.mutate(e.target.value)} className="mt-2">
                  <option value="">Unassigned</option>
                  {counsellors?.items
                    .filter((c) => c.active || c.id === lead.counsellorId)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} · {c.role}
                      </option>
                    ))}
                </Select>
              </div>
              <div>
                <h3 className="text-[13px] font-semibold">Quick actions</h3>
                <div className="mt-2 flex gap-2">
                  <Button size="sm" onClick={() => setScheduling(true)}>
                    <CalendarClock /> Follow-up
                  </Button>
                  <Button size="sm" onClick={() => navigate(`/whatsapp?lead=${lead.id}`)}>
                    <MessageSquare /> Queue WhatsApp
                  </Button>
                </div>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <h3 className="text-[13px] font-semibold">Follow-ups</h3>
                <Button size="sm" onClick={() => setScheduling(true)}>
                  <Plus /> Schedule
                </Button>
              </div>
              <ul className="mt-2 divide-y divide-line rounded-card border border-line">
                {data.followUps.map((f) => {
                  const due = dueLabel(f.dueAt)
                  return (
                    <li key={f.id} className="flex items-center gap-3 px-3 py-2.5">
                      <Checkbox
                        aria-label="Mark follow-up done"
                        checked={Boolean(f.doneAt)}
                        onChange={(e) => toggleFollowUp.mutate({ followUpId: f.id, done: e.target.checked })}
                      />
                      <div className="min-w-0 flex-1">
                        <p className={cx('truncate text-[13px]', Boolean(f.doneAt) && 'text-faint line-through')}>{f.note ?? 'Follow up with student'}</p>
                        <p className="text-[11.5px] capitalize text-faint">
                          {f.channel.replace('_', ' ')} · {new Date(f.dueAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                        </p>
                      </div>
                      {!f.doneAt && <Badge tone={due.tone === 'muted' ? 'neutral' : due.tone}>{due.label}</Badge>}
                    </li>
                  )
                })}
                {data.followUps.length === 0 && <li className="px-3 py-5 text-center text-[12.5px] text-faint">No follow-ups scheduled</li>}
              </ul>
            </div>

            <div>
              <h3 className="text-[13px] font-semibold">Counsellor notes</h3>
              <div className="mt-2">
                <NoteComposer leadId={lead.id} />
              </div>
              <ul className="mt-3 flex flex-col">
                {data.notes.map((n) => (
                  <li key={n.id} className="group flex gap-3 border-b border-line py-3 last:border-0">
                    <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-[9px] bg-surface-2 text-[11px] font-semibold uppercase text-muted">
                      {n.kind === 'stage' ? '↗' : n.kind === 'created' ? '+' : n.kind[0]}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <span className="text-[12px] font-medium capitalize text-fg">{n.kind === 'stage' ? 'Stage change' : n.kind}</span>
                        {n.counsellorName && <span className="truncate text-[11.5px] text-faint">{n.counsellorName}</span>}
                        <span className="ml-auto shrink-0 text-[11.5px] tabular-nums text-faint">
                          {new Date(n.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                        </span>
                      </div>
                      <p className="mt-0.5 whitespace-pre-wrap text-[13px] leading-relaxed text-fg/90">{n.body}</p>
                    </div>
                    {n.kind !== 'created' && n.kind !== 'stage' && (
                      <button
                        type="button"
                        aria-label="Delete note"
                        onClick={() => removeNote.mutate(n.id)}
                        className="grid size-7 shrink-0 place-items-center rounded-tile text-faint opacity-0 transition-opacity hover:bg-surface-2 hover:text-danger group-hover:opacity-100"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    )}
                  </li>
                ))}
                {data.notes.length === 0 && <li className="py-4 text-center text-[12.5px] text-faint">No notes yet</li>}
              </ul>
            </div>
          </div>
        ) : (
          <EmptyState title="Enquiry not found" description="It may have been deleted." />
        )}
      </Drawer>

      <LeadForm open={editing} initial={lead} onClose={() => setEditing(false)} />
      <FollowUpForm open={scheduling} lead={lead ? { id: lead.id, studentName: lead.studentName } : null} onClose={() => setScheduling(false)} />
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        onConfirm={() => remove.mutate(undefined)}
        loading={remove.isPending}
        title="Delete this enquiry?"
        description="Its notes and follow-ups are removed too. This cannot be undone."
      />
    </>
  )
}
