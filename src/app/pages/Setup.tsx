import { Archive, BookOpenCheck, Building2, Check, GraduationCap, Plus, RotateCcw, ShieldCheck, Sparkles, Trash2, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'

import { CounsellorForm, KbForm } from '../components/leadpilot'
import { Badge, Button, Card, ConfirmDialog, Field, Input, PageHeader, Select, Skeleton, useToast } from '../components/ui'
import { api, useApiMutation, useCounsellors, useKb, useMe, useSetup } from '../lib/api'
import { rupees } from '../lib/format'
import { WORKSPACE_INDUSTRIES, type Course, type KbEntry } from '../../shared/types'

const invalidateSetup = ['me', 'setup', 'courses', 'counsellors', 'kb', 'leads', 'dashboard', 'analytics', 'followups', 'whatsapp']

export function Setup() {
  const { data, isLoading } = useSetup()
  const { data: me } = useMe()
  const { data: counsellors } = useCounsellors()
  const { data: kb } = useKb()
  const navigate = useNavigate()
  const toast = useToast()

  const [details, setDetails] = useState({ name: '', contactPhone: '', contactEmail: '', address: '', timings: '' })
  const [filled, setFilled] = useState(false)
  const [course, setCourse] = useState({ name: '', fee: '', batchTimings: '' })
  const [deletingCourse, setDeletingCourse] = useState<Course | undefined>()
  const [counsellorForm, setCounsellorForm] = useState(false)
  const [kbForm, setKbForm] = useState<'new' | KbEntry | null>(null)
  const [demoConfirm, setDemoConfirm] = useState(false)

  useEffect(() => {
    if (!data || filled) return
    setDetails({
      name: data.workspace.name,
      contactPhone: data.workspace.contactPhone ?? '',
      contactEmail: data.workspace.contactEmail ?? '',
      address: data.workspace.address ?? '',
      timings: data.workspace.timings ?? '',
    })
    setFilled(true)
  }, [data, filled])

  const saveDetails = useApiMutation(
    (input: typeof details) =>
      api('/workspace', {
        method: 'PATCH',
        json: {
          name: input.name,
          contactPhone: input.contactPhone,
          contactEmail: input.contactEmail,
          address: input.address,
          timings: input.timings,
        },
      }),
    ['me', 'setup'],
    {
      onSuccess: () => toast('Institute details saved'),
      onError: (error) => toast(error.message, 'danger'),
    },
  )

  const addCourse = useApiMutation(
    (input: typeof course) =>
      api('/courses', { method: 'POST', json: { name: input.name, fee: Number(input.fee) || 0, batchTimings: input.batchTimings } }),
    invalidateSetup,
    {
      onSuccess: () => {
        setCourse({ name: '', fee: '', batchTimings: '' })
        toast('Course added')
      },
      onError: (error) => toast(error.message, 'danger'),
    },
  )

  const removeCourse = useApiMutation((id: string) => api(`/courses/${id}`, { method: 'DELETE' }), invalidateSetup, {
    onSuccess: () => {
      setDeletingCourse(undefined)
      toast('Course removed')
    },
    onError: (error) => toast(error.message, 'danger'),
  })

  const toggleCourse = useApiMutation(
    (item: Course) => api(`/courses/${item.id}`, { method: 'PATCH', json: { active: !item.active } }),
    invalidateSetup,
    {
      onSuccess: (_result, item) => toast(item.active ? 'Course archived' : 'Course restored'),
      onError: (error) => toast(error.message, 'danger'),
    },
  )

  const complete = useApiMutation(() => api('/workspace/setup/complete', { method: 'POST' }), invalidateSetup, {
    onSuccess: () => {
      toast('Workspace ready')
      navigate('/')
    },
    onError: (error) => toast(error.message, 'danger'),
  })

  const setIndustry = useApiMutation(
    (industry: string) => api('/workspace/industry', { method: 'PATCH', json: { industry } }),
    ['me', 'setup', 'leads', 'lead', 'dashboard', 'analytics', 'counsellors'],
    {
      onSuccess: () => toast('Business type updated'),
      onError: (error) => toast(error.message, 'danger'),
    },
  )

  const loadDemo = useApiMutation(() => api('/workspace/demo', { method: 'POST' }), invalidateSetup, {
    onSuccess: () => {
      setDemoConfirm(false)
      toast('Sample workspace loaded')
      navigate('/')
    },
    onError: (error) => toast(error.message, 'danger'),
  })

  if (isLoading || !data) {
    return (
      <div className="mx-auto max-w-[880px] px-4 py-5 sm:p-8">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="mt-4 h-64 rounded-card" />
      </div>
    )
  }

  const courses = data.courses
  const team = counsellors?.items ?? []
  const answers = kb?.items ?? []
  const empty = data.counts.leads === 0 && data.counts.counsellors === 0 && data.counts.kb === 0
  const steps = [
    { label: 'Institute details', done: Boolean(details.name.trim() && details.name !== 'My institute') },
    { label: 'Courses & fees', done: courses.length > 0 },
    { label: 'Counsellors', done: team.length > 0 },
    { label: 'Approved answers', done: answers.length > 0 },
  ]

  return (
    <div className="mx-auto max-w-[880px] px-4 py-5 sm:p-8">
      <PageHeader
        title="Set up your workspace"
        subtitle={
          data.workspace.mode === 'demo'
            ? 'You are editing the fictional sample workspace. Clear its sample records before entering a real institute’s enquiries.'
            : data.workspace.onboardedAt
              ? 'Your institute profile, courses, team and approved answers.'
              : 'This workspace starts empty. Add the details your counselling team needs, then finish setup to open the desk.'
        }
        actions={
          data.workspace.mode === 'demo' ? (
            <Badge tone="warning" dot>
              Sample workspace
            </Badge>
          ) : (
            <Badge tone="neutral" dot>
              {data.workspace.onboardedAt ? 'Setup saved' : 'Not finished'}
            </Badge>
          )
        }
      />

      <div className="mt-5 flex flex-wrap gap-2">
        {steps.map((step) => (
          <span
            key={step.label}
            className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] ${
              step.done ? 'border-success/30 bg-success-soft text-success' : 'border-line bg-surface text-muted'
            }`}
          >
            {step.done ? <Check className="size-3.5" /> : <span className="size-1.5 rounded-full bg-faint" />}
            {step.label}
          </span>
        ))}
      </div>

      <Card className="mt-4 p-5">
        <div className="flex items-center gap-2">
          <Building2 className="size-4 text-accent" />
          <h2 className="text-[14px] font-semibold">Business type</h2>
        </div>
        <p className="mt-1 text-[12.5px] text-muted">
          Sets the vocabulary, lead fields, enquiry types and default pipeline for this workspace. Changing it resets custom pipeline stages.
        </p>
        <Select
          aria-label="Business type"
          className="mt-3 max-w-sm"
          value={me?.workspace.industry ?? 'education'}
          onChange={(e) => setIndustry.mutate(e.target.value)}
          disabled={setIndustry.isPending}
        >
          {WORKSPACE_INDUSTRIES.map((industry) => (
            <option key={industry.key} value={industry.key}>
              {industry.label}
            </option>
          ))}
        </Select>
      </Card>

      <Card className="mt-4 p-5">
        <div className="flex items-center gap-2">
          <Building2 className="size-4 text-accent" />
          <h2 className="text-[14px] font-semibold">Institute details</h2>
        </div>
        <form
          className="mt-4 grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault()
            saveDetails.reset()
            saveDetails.mutate(details)
          }}
        >
          <Field label="Institute name" className="sm:col-span-2">
            <Input value={details.name} onChange={(e) => setDetails({ ...details, name: e.target.value })} maxLength={60} placeholder="Your institute" />
          </Field>
          <Field label="Contact phone">
            <Input value={details.contactPhone} onChange={(e) => setDetails({ ...details, contactPhone: e.target.value })} placeholder="+91 98765 43210" />
          </Field>
          <Field label="Contact email">
            <Input type="email" value={details.contactEmail} onChange={(e) => setDetails({ ...details, contactEmail: e.target.value })} placeholder="office@institute.in" />
          </Field>
          <Field label="Address" className="sm:col-span-2">
            <Input value={details.address} onChange={(e) => setDetails({ ...details, address: e.target.value })} placeholder="Building, street, area, city" />
          </Field>
          <Field label="Office / counselling timings" className="sm:col-span-2">
            <Input value={details.timings} onChange={(e) => setDetails({ ...details, timings: e.target.value })} placeholder="Mon–Sat 9:00 AM–7:00 PM" />
          </Field>
          {saveDetails.error && <p className="text-[13px] text-danger sm:col-span-2">{saveDetails.error.message}</p>}
          <div className="sm:col-span-2">
            <Button variant="primary" type="submit" loading={saveDetails.isPending}>
              Save details
            </Button>
          </div>
        </form>
      </Card>

      <Card className="mt-3 p-5">
        <div className="flex items-center gap-2">
          <GraduationCap className="size-4 text-accent" />
          <h2 className="text-[14px] font-semibold">Courses & fees</h2>
          <Badge tone="neutral" className="ml-auto">
            {courses.length}
          </Badge>
        </div>
        <p className="mt-1 text-[12.5px] text-muted">Fees and batch timings become the source your counsellors quote to families.</p>

        <ul className="mt-4 divide-y divide-line rounded-card border border-line">
          {courses.map((item) => (
            <li key={item.id} className={`flex items-start gap-3 px-3 py-3 ${item.active ? '' : 'bg-surface-2/40'}`}>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-[13.5px] font-medium">
                  <span className={item.active ? '' : 'text-muted'}>{item.name}</span>
                  {!item.active && <Badge tone="neutral">Archived</Badge>}
                </p>
                <p className="text-[12.5px] text-muted">
                  {item.fee ? rupees(item.fee) : 'Fee not set'}
                  {item.batchTimings ? ` · ${item.batchTimings}` : ''}
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={item.active ? `Archive ${item.name}` : `Restore ${item.name}`}
                loading={toggleCourse.isPending && toggleCourse.variables?.id === item.id}
                onClick={() => toggleCourse.mutate(item)}
              >
                {item.active ? <Archive /> : <RotateCcw />}
              </Button>
              <Button variant="ghost" size="icon-sm" aria-label={`Remove ${item.name}`} onClick={() => setDeletingCourse(item)}>
                <Trash2 />
              </Button>
            </li>
          ))}
          {courses.length === 0 && <li className="px-3 py-5 text-center text-[12.5px] text-faint">No courses yet. Add the programmes you admit students into.</li>}
        </ul>

        <form
          className="mt-4 grid gap-3 sm:grid-cols-[1.4fr_0.8fr_1.4fr_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault()
            if (!course.name.trim()) return
            addCourse.reset()
            addCourse.mutate(course)
          }}
        >
          <Field label="Course name">
            <Input value={course.name} onChange={(e) => setCourse({ ...course, name: e.target.value })} placeholder="JEE Advanced 2-Year" />
          </Field>
          <Field label="Fee (₹)">
            <Input type="number" min={0} step={1000} value={course.fee} onChange={(e) => setCourse({ ...course, fee: e.target.value })} placeholder="145000" />
          </Field>
          <Field label="Batch timings">
            <Input value={course.batchTimings} onChange={(e) => setCourse({ ...course, batchTimings: e.target.value })} placeholder="Mon–Sat 4:00–6:30 PM" />
          </Field>
          <Button type="submit" loading={addCourse.isPending} disabled={!course.name.trim()}>
            <Plus /> Add
          </Button>
        </form>
        {addCourse.error && <p className="mt-2 text-[13px] text-danger">{addCourse.error.message}</p>}
      </Card>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Card className="p-5">
          <div className="flex items-center gap-2">
            <Users className="size-4 text-accent" />
            <h2 className="text-[14px] font-semibold">Counsellors</h2>
            <Badge tone="neutral" className="ml-auto">
              {team.length}
            </Badge>
          </div>
          <ul className="mt-3 flex flex-col gap-1">
            {team.map((member) => (
              <li key={member.id} className="truncate text-[13px] text-muted">
                {member.name} <span className="text-faint">· {member.role}</span>
              </li>
            ))}
            {team.length === 0 && <li className="text-[12.5px] text-faint">Add at least one counsellor so enquiries can be assigned.</li>}
          </ul>
          <Button className="mt-4" size="sm" onClick={() => setCounsellorForm(true)}>
            <Plus /> Add counsellor
          </Button>
        </Card>

        <Card className="p-5">
          <div className="flex items-center gap-2">
            <BookOpenCheck className="size-4 text-accent" />
            <h2 className="text-[14px] font-semibold">Approved answers</h2>
            <Badge tone="neutral" className="ml-auto">
              {answers.length}
            </Badge>
          </div>
          <ul className="mt-3 flex flex-col gap-1">
            {answers.slice(0, 4).map((entry) => (
              <li key={entry.id} className="truncate text-[13px] text-muted">
                {entry.question}
              </li>
            ))}
            {answers.length === 0 && <li className="text-[12.5px] text-faint">The AI assistant can only quote answers you approve here.</li>}
          </ul>
          <Button className="mt-4" size="sm" onClick={() => setKbForm('new')}>
            <Plus /> Add answer
          </Button>
        </Card>
      </div>

      <Card className="mt-4 flex flex-col gap-3 p-5 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-[13.5px] font-medium">
            <ShieldCheck className="size-4 text-success" /> Your workspace is private to your account
          </p>
          <p className="mt-1 text-[12.5px] text-muted">Nothing here is shared with another institute, and no sample data is added automatically.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {empty && (
            <Button onClick={() => setDemoConfirm(true)}>
              <Sparkles /> Explore with sample data
            </Button>
          )}
          <Button variant="primary" onClick={() => complete.mutate(undefined)} loading={complete.isPending} disabled={!details.name.trim() || details.name === 'My institute'}>
            Finish setup
          </Button>
        </div>
      </Card>
      {complete.error && <p className="mt-2 text-[13px] text-danger">{complete.error.message}</p>}

      <CounsellorForm open={counsellorForm} onClose={() => setCounsellorForm(false)} />
      <KbForm open={kbForm !== null} initial={kbForm === 'new' ? undefined : (kbForm ?? undefined)} onClose={() => setKbForm(null)} />
      <ConfirmDialog
        open={Boolean(deletingCourse)}
        onClose={() => setDeletingCourse(undefined)}
        onConfirm={() => deletingCourse && removeCourse.mutate(deletingCourse.id)}
        loading={removeCourse.isPending}
        title={`Remove ${deletingCourse?.name ?? 'course'}?`}
        description="Existing enquiries keep their course text; the course simply stops appearing in setup."
        confirmLabel="Remove"
      />
      <ConfirmDialog
        open={demoConfirm}
        onClose={() => setDemoConfirm(false)}
        onConfirm={() => loadDemo.mutate(undefined)}
        loading={loadDemo.isPending}
        title="Load the sample workspace?"
        description="Fills this empty workspace with fictional counsellors, enquiries, follow-ups and approved answers so you can explore. Nothing here is real."
        confirmLabel="Load sample data"
      />
    </div>
  )
}
