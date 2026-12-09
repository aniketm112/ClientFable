import { Archive, Check, FileSpreadsheet, Globe2, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import * as XLSX from 'xlsx'

import { Badge, Button, Card, ConfirmDialog, Dialog, Field, Input, PageHeader, Select, Skeleton, Textarea, useToast } from '../components/ui'
import { api, useApiMutation, useMe, useWorkspaceConfig } from '../lib/api'
import { useKb } from '../lib/api'
import type { FaqImportResult, FaqStatus, KbEntry } from '../../shared/types'
import { PublicFaqCard } from '../components/PublicFaqCard'

type Draft = { category: string; question: string; answer: string; keywords: string; language: string; status: FaqStatus }
const EMPTY: Draft = { category: '', question: '', answer: '', keywords: '', language: 'en', status: 'pending' }
const FIELD_LABELS = ['question', 'answer', 'category', 'keywords', 'language']

function cell(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim()
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"'
        i += 1
      } else if (char === '"') quoted = false
      else field += char
    } else if (char === '"') quoted = true
    else if (char === ',' || char === '\t') {
      row.push(field)
      field = ''
    } else if (char === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else if (char !== '\r') field += char
  }
  if (field || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((line) => line.some((value) => value.trim()))
}

export function Faq() {
  const { data: kb, isLoading, refetch } = useKb()
  const { data: me } = useMe()
  const config = useWorkspaceConfig()
  const toast = useToast()
  const canWrite = Boolean(me?.permissions.includes('kb.write'))
  const [status, setStatus] = useState<'all' | FaqStatus>('all')
  const [query, setQuery] = useState('')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [editing, setEditing] = useState<KbEntry | null>(null)
  const [deleting, setDeleting] = useState<KbEntry | null>(null)
  const [importOpen, setImportOpen] = useState(false)

  const entries = kb?.items ?? []
  const counts = kb?.counts ?? { total: 0, pending: 0, approved: 0, archived: 0 }
  const visible = useMemo(() => {
    const term = query.trim().toLowerCase()
    return entries.filter((entry) => {
      if (status !== 'all' && entry.status !== status) return false
      if (!term) return true
      return `${entry.question} ${entry.answer} ${entry.category} ${entry.keywords.join(' ')}`.toLowerCase().includes(term)
    })
  }, [entries, status, query])

  const save = useApiMutation(
    async (input: { id?: string; body: Draft }) => {
      const payload = { ...input.body, keywords: input.body.keywords }
      return input.id ? api(`/assistant/kb/${input.id}`, { method: 'PATCH', json: payload }) : api('/assistant/kb', { method: 'POST', json: payload })
    },
    ['kb', 'me'],
    {
      onSuccess: () => {
        setDraft(null)
        setEditing(null)
        toast('Answer saved')
      },
      onError: (error) => toast(error.message, 'danger'),
    },
  )
  const setEntryStatus = useApiMutation(
    (input: { id: string; status: FaqStatus }) => api(`/assistant/kb/${input.id}`, { method: 'PATCH', json: { status: input.status } }),
    ['kb'],
    {
      onSuccess: () => toast('Answer status updated'),
      onError: (error) => toast(error.message, 'danger'),
    },
  )
  const remove = useApiMutation((id: string) => api(`/assistant/kb/${id}`, { method: 'DELETE' }), ['kb'], {
    onSuccess: () => {
      setDeleting(null)
      toast('Answer deleted')
    },
    onError: (error) => toast(error.message, 'danger'),
  })

  function openNew() {
    setEditing(null)
    setDraft({ ...EMPTY, category: config.faqCategories[0] ?? '' })
  }

  function openEdit(entry: KbEntry) {
    setEditing(entry)
    setDraft({
      category: entry.category,
      question: entry.question,
      answer: entry.answer,
      keywords: entry.keywords.join(', '),
      language: entry.language,
      status: entry.status,
    })
  }

  return (
    <div className="mx-auto max-w-[1180px] px-4 py-5 sm:p-8">
      <PageHeader
        title="FAQ manager"
        subtitle="Approve the answers your team and public chatbot may use. Nothing is published until it is approved."
        actions={
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setImportOpen(true)} disabled={!canWrite}>
              <Upload /> Import
            </Button>
            <Button variant="primary" onClick={openNew} disabled={!canWrite}>
              <Plus /> New answer
            </Button>
          </div>
        }
      />

      <div className="mt-5 grid gap-2 sm:grid-cols-4">
        {(['all', 'pending', 'approved', 'archived'] as const).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setStatus(key)}
            className={`rounded-card border p-3 text-left transition-colors ${status === key ? 'border-accent bg-accent-soft/40' : 'border-line bg-surface hover:bg-surface-2'}`}
          >
            <p className="text-[11.5px] font-medium uppercase tracking-wide text-faint">{key === 'all' ? 'All answers' : key}</p>
            <p className="mt-0.5 text-[20px] font-semibold tracking-tight">{key === 'all' ? counts.total : counts[key]}</p>
          </button>
        ))}
      </div>

      <PublicFaqCard canManage={canWrite} />

      <Card className="mt-4 overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-faint" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search questions, answers or keywords" className="pl-8" />
          </div>
          <Badge tone="neutral">
            {visible.length} of {entries.length}
          </Badge>
          {counts.pending > 0 && <Badge tone="warning">{counts.pending} awaiting approval</Badge>}
        </div>

        {isLoading ? (
          <div className="flex flex-col gap-2 p-4">
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </div>
        ) : visible.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <p className="text-[14px] font-medium">No answers here yet</p>
            <p className="mx-auto mt-1 max-w-sm text-[12.5px] text-muted">Add an answer manually, or import an Excel/CSV sheet. Imported answers stay pending until you approve them.</p>
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {visible.map((entry) => (
              <li key={entry.id} className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-start">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-faint">{entry.category}</span>
                    <Badge tone={entry.status === 'approved' ? 'success' : entry.status === 'pending' ? 'warning' : 'neutral'}>{entry.status}</Badge>
                    {entry.source === 'import' && (
                      <span className="inline-flex items-center gap-1 text-[10.5px] text-faint">
                        <FileSpreadsheet className="size-3" /> imported
                      </span>
                    )}
                    {entry.language !== 'en' && <span className="text-[10.5px] uppercase text-faint">{entry.language}</span>}
                  </div>
                  <p className="mt-1 text-[13.5px] font-medium">{entry.question}</p>
                  <p className="mt-0.5 line-clamp-2 text-[12.5px] text-muted">{entry.answer}</p>
                  {entry.keywords.length > 0 && <p className="mt-1 text-[11px] text-faint">Keywords: {entry.keywords.join(', ')}</p>}
                </div>
                <div className="flex shrink-0 gap-1">
                  {canWrite && entry.status !== 'approved' && (
                    <Button size="sm" variant="secondary" onClick={() => setEntryStatus.mutate({ id: entry.id, status: 'approved' })}>
                      <Check /> Approve
                    </Button>
                  )}
                  {canWrite && (
                    <Button size="icon" variant="ghost" aria-label="Edit" onClick={() => openEdit(entry)}>
                      <Pencil />
                    </Button>
                  )}
                  {canWrite && entry.status === 'approved' && (
                    <Button size="icon" variant="ghost" aria-label="Archive" onClick={() => setEntryStatus.mutate({ id: entry.id, status: 'archived' })}>
                      <Archive />
                    </Button>
                  )}
                  {canWrite && (
                    <Button size="icon" variant="ghost" aria-label="Delete" onClick={() => setDeleting(entry)}>
                      <Trash2 />
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <p className="mt-3 flex items-center gap-1.5 text-[11.5px] text-faint">
        <Globe2 className="size-3.5" /> The public page and customer chatbot serve approved answers only. Pending and archived answers never leave this screen.
      </p>

      {draft && (
        <Dialog
          open
          onClose={() => setDraft(null)}
          title={editing ? 'Edit answer' : 'New answer'}
          description="Answers reach the assistant and the public page only after approval."
          width={672}
          footer={
            <>
              <Button type="button" variant="ghost" onClick={() => setDraft(null)}>
                Cancel
              </Button>
              <Button type="submit" form="faq-answer-form" variant="primary" disabled={save.isPending}>
                {save.isPending ? 'Saving…' : 'Save answer'}
              </Button>
            </>
          }
        >
          <form
            id="faq-answer-form"
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              save.mutate({ id: editing?.id, body: draft })
            }}
          >
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Category">
                  <Input list="faq-categories" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} placeholder="Fees & payments" required />
                  <datalist id="faq-categories">
                    {config.faqCategories.map((category) => (
                      <option key={category} value={category} />
                    ))}
                  </datalist>
                </Field>
                <Field label="Language">
                  <Select value={draft.language} onChange={(e) => setDraft({ ...draft, language: e.target.value })}>
                    <option value="en">English</option>
                    <option value="hi">Hindi</option>
                    <option value="mr">Marathi</option>
                    <option value="ta">Tamil</option>
                    <option value="te">Telugu</option>
                    <option value="kn">Kannada</option>
                    <option value="bn">Bengali</option>
                    <option value="gu">Gujarati</option>
                    <option value="pa">Punjabi</option>
                    <option value="ml">Malayalam</option>
                    <option value="other">Other</option>
                  </Select>
                </Field>
              </div>
              <Field label="Question">
                <Input value={draft.question} onChange={(e) => setDraft({ ...draft, question: e.target.value })} placeholder="What is the fee for Class 10?" required maxLength={300} />
              </Field>
              <Field label="Approved answer" hint="This exact text is what the assistant and public chatbot will reply.">
                <Textarea rows={5} value={draft.answer} onChange={(e) => setDraft({ ...draft, answer: e.target.value })} required maxLength={4000} />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Keywords" hint="Comma separated. Helps match spelling variants.">
                  <Input value={draft.keywords} onChange={(e) => setDraft({ ...draft, keywords: e.target.value })} placeholder="fees, charges, tuition" />
                </Field>
                <Field label="Status">
                  <Select value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as FaqStatus })}>
                    <option value="pending">Pending review</option>
                    <option value="approved">Approved</option>
                    <option value="archived">Archived</option>
                  </Select>
                </Field>
              </div>
          </form>
        </Dialog>
      )}

      {importOpen && (
        <ImportDialog
          onClose={() => setImportOpen(false)}
          onDone={() => {
            refetch()
            setStatus('pending')
          }}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title="Delete this answer?"
        description="It will be removed from the assistant and the public page, and cannot be recovered."
        confirmLabel="Delete answer"
        onConfirm={() => deleting && remove.mutate(deleting.id)}
      />
    </div>
  )
}

type Parsed = { rows: string[][]; header: boolean; name: string }

function ImportDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const inputRef = useRef<HTMLInputElement>(null)
  const [parsed, setParsed] = useState<Parsed | null>(null)
  const [mapping, setMapping] = useState<Record<string, number>>({ question: 0, answer: 1, category: 2, keywords: 3, language: -1 })
  const [result, setResult] = useState<FaqImportResult | null>(null)
  const [busy, setBusy] = useState(false)

  async function readFile(file: File) {
    try {
      const name = file.name
      let rows: string[][]
      if (/\.csv$/i.test(name)) {
        rows = parseCsv(await file.text())
      } else {
        const book = XLSX.read(await file.arrayBuffer(), { type: 'array' })
        const sheet = book.Sheets[book.SheetNames[0]]
        rows = (XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '' }) as unknown[][]).map((row) => row.map(cell))
      }
      rows = rows.filter((row) => row.some((value) => value.trim()))
      if (!rows.length) {
        toast('That file has no rows', 'danger')
        return
      }
      const first = rows[0].map((value) => value.toLowerCase().trim())
      const header = first.some((value) => FIELD_LABELS.includes(value)) || first.some((value) => value === 'q' || value === 'a')
      const detected: Record<string, number> = { question: -1, answer: -1, category: -1, keywords: -1, language: -1 }
      if (header) {
        first.forEach((value, index) => {
          if (detected.question < 0 && (value === 'question' || value === 'q' || value.includes('question'))) detected.question = index
          else if (detected.answer < 0 && (value === 'answer' || value === 'a' || value.includes('answer'))) detected.answer = index
          else if (detected.category < 0 && (value === 'category' || value === 'topic' || value.includes('category'))) detected.category = index
          else if (detected.keywords < 0 && (value === 'keywords' || value === 'tags' || value.includes('keyword'))) detected.keywords = index
          else if (detected.language < 0 && (value === 'language' || value === 'lang')) detected.language = index
        })
      }
      if (detected.question < 0) detected.question = 0
      if (detected.answer < 0) detected.answer = 1
      setMapping(detected)
      setParsed({ rows, header, name })
      setResult(null)
    } catch {
      toast('Could not read that file. Use .xlsx, .xls or .csv.', 'danger')
    }
  }

  const dataRows = parsed ? (parsed.header ? parsed.rows.slice(1) : parsed.rows) : []
  const prepared = dataRows.map((row) => ({
    question: mapping.question >= 0 ? (row[mapping.question] ?? '') : '',
    answer: mapping.answer >= 0 ? (row[mapping.answer] ?? '') : '',
    category: mapping.category >= 0 ? (row[mapping.category] ?? '') : '',
    keywords: mapping.keywords >= 0 ? (row[mapping.keywords] ?? '') : '',
    language: mapping.language >= 0 ? (row[mapping.language] ?? '') : '',
  }))
  const ready = prepared.filter((row) => row.question.trim() && row.answer.trim())

  async function commit() {
    if (!parsed || !ready.length) return
    setBusy(true)
    try {
      const response = await api<FaqImportResult>('/assistant/kb/import', {
        method: 'POST',
        json: { filename: parsed.name, rows: prepared },
      })
      setResult(response)
      onDone()
      toast(`${response.inserted} answers imported for review`)
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Import failed', 'danger')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Import FAQs"
      description="Excel (.xlsx/.xls) or CSV. Imported answers are saved as pending for approval."
      width={768}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          {parsed && !result && (
            <Button variant="primary" onClick={commit} disabled={busy || !ready.length || mapping.question < 0 || mapping.answer < 0}>
              {busy ? 'Importing…' : `Import ${ready.length} answer${ready.length === 1 ? '' : 's'}`}
            </Button>
          )}
        </>
      }
    >
      <div className="scrollbar-thin flex flex-col gap-4">
          {!parsed && (
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="flex w-full flex-col items-center gap-2 rounded-card border border-dashed border-line-strong bg-surface-2/50 px-6 py-12 text-center transition-colors hover:bg-surface-2"
            >
              <FileSpreadsheet className="size-7 text-accent" />
              <span className="text-[13.5px] font-medium">Choose a spreadsheet</span>
              <span className="max-w-md text-[12px] text-muted">
                The sheet needs a header row with Question and Answer (Category, Keywords and Language are optional). Existing questions with the same text are skipped.
              </span>
            </button>
          )}
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void readFile(file)
              e.target.value = ''
            }}
          />

          {parsed && !result && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12.5px] text-muted">
                  <span className="font-medium text-fg">{parsed.name}</span> · {dataRows.length} data rows
                </p>
                <Button size="sm" variant="ghost" onClick={() => setParsed(null)}>
                  Choose another file
                </Button>
              </div>

              <div className="grid gap-2 sm:grid-cols-5">
                {FIELD_LABELS.map((field) => (
                  <Field key={field} label={field === 'question' || field === 'answer' ? `${field} *` : field}>
                    <Select value={String(mapping[field] ?? -1)} onChange={(e) => setMapping({ ...mapping, [field]: Number(e.target.value) })}>
                      <option value="-1">—</option>
                      {parsed.rows[parsed.header ? 0 : 0]?.map((_value, index) => (
                        <option key={index} value={index}>
                          {parsed.header ? parsed.rows[0][index] || `Column ${index + 1}` : `Column ${index + 1}`}
                        </option>
                      ))}
                    </Select>
                  </Field>
                ))}
              </div>

              <div className="rounded-control border border-line">
                <div className="grid grid-cols-[30px_1fr_1fr_100px] gap-2 border-b border-line bg-surface-2/60 px-3 py-2 text-[10.5px] font-semibold uppercase tracking-wide text-faint">
                  <span>#</span>
                  <span>Question</span>
                  <span>Answer</span>
                  <span>Category</span>
                </div>
                <div className="max-h-[240px] overflow-y-auto">
                  {prepared.slice(0, 10).map((row, index) => (
                    <div key={index} className="grid grid-cols-[30px_1fr_1fr_100px] gap-2 border-b border-line px-3 py-2 text-[12px] last:border-0">
                      <span className="text-faint">{index + 1}</span>
                      <span className={row.question.trim() ? '' : 'text-danger'}>{row.question || 'Missing'}</span>
                      <span className={row.answer.trim() ? 'text-muted' : 'text-danger'}>{row.answer ? (row.answer.length > 80 ? `${row.answer.slice(0, 80)}…` : row.answer) : 'Missing'}</span>
                      <span className="truncate text-muted">{row.category || 'General'}</span>
                    </div>
                  ))}
                </div>
              </div>
              <p className="text-[11.5px] text-faint">
                {ready.length} of {prepared.length} rows are ready. Rows missing a question or answer are skipped and listed after import.
              </p>
            </div>
          )}

          {result && (
            <div className="flex flex-col gap-3">
              <div className="grid gap-2 sm:grid-cols-3">
                <Card className="p-3">
                  <p className="text-[11px] uppercase tracking-wide text-faint">Pending</p>
                  <p className="text-[22px] font-semibold">{result.inserted}</p>
                </Card>
                <Card className="p-3">
                  <p className="text-[11px] uppercase tracking-wide text-faint">Duplicates skipped</p>
                  <p className="text-[22px] font-semibold">{result.duplicates}</p>
                </Card>
                <Card className="p-3">
                  <p className="text-[11px] uppercase tracking-wide text-faint">Invalid rows</p>
                  <p className="text-[22px] font-semibold">{result.invalid}</p>
                </Card>
              </div>
              <p className="text-[12.5px] text-muted">
                {result.inserted} answers are waiting for approval. Nothing was published to the public page.
              </p>
              {result.errors.length > 0 && (
                <div className="max-h-[200px] overflow-y-auto rounded-control border border-line">
                  {result.errors.map((error, index) => (
                    <div key={index} className="border-b border-line px-3 py-1.5 text-[12px] last:border-0">
                      <span className="text-faint">Row {error.row}</span> · {error.reason}
                      {error.question && <span className="text-muted"> — {error.question}</span>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
    </Dialog>
  )
}
