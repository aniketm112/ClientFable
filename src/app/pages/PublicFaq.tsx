import { ChevronDown, Mail, MessageCircle, Phone, Search, Send, Sparkles, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router'

import type { PublicFaqAnswer, PublicFaqPage } from '../../shared/types'
import { BRAND } from '../lib/brand'

type ChatMessage = { id: number; role: 'user' | 'bot'; text: string; matched?: boolean; guidance?: string | null; source?: string | null }

export function PublicFaq() {
  const { slug = '' } = useParams()
  const [page, setPage] = useState<PublicFaqPage | null>(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('All')
  const [open, setOpen] = useState<string | null>(null)
  const [chatOpen, setChatOpen] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [question, setQuestion] = useState('')
  const [asking, setAsking] = useState(false)
  const [chatError, setChatError] = useState<string | null>(null)
  const nextId = useRef(1)
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    fetch(`/api/public/faq/${encodeURIComponent(slug)}`)
      .then(async (response) => {
        if (!response.ok) throw new Error('not_found')
        return (await response.json()) as PublicFaqPage
      })
      .then((data) => {
        if (!cancelled) setPage(data)
      })
      .catch(() => {
        if (!cancelled) setNotFound(true)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [slug])

  useEffect(() => {
    document.title = page ? `${page.business.name} · FAQs` : 'FAQs'
    return () => {
      document.title = BRAND.name
    }
  }, [page])

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, asking])

  const entries = page?.entries ?? []
  const categories = page?.categories ?? []
  const visible = useMemo(() => {
    const term = query.trim().toLowerCase()
    return entries.filter((entry) => {
      if (category !== 'All' && entry.category !== category) return false
      if (!term) return true
      return `${entry.question} ${entry.answer} ${entry.keywords.join(' ')}`.toLowerCase().includes(term)
    })
  }, [entries, query, category])

  async function ask(text: string) {
    const clean = text.trim()
    if (!clean || asking) return
    setQuestion('')
    setChatError(null)
    setMessages((current) => [...current, { id: nextId.current++, role: 'user', text: clean }])
    setAsking(true)
    try {
      const response = await fetch(`/api/public/faq/${encodeURIComponent(slug)}/ask`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ question: clean }),
      })
      if (response.status === 429) {
        setChatError('Too many questions in a minute. Please try again shortly.')
        return
      }
      if (!response.ok) {
        setChatError('The assistant is unavailable right now. Please contact the business directly.')
        return
      }
      const answer = (await response.json()) as PublicFaqAnswer
      setMessages((current) => [
        ...current,
        {
          id: nextId.current++,
          role: 'bot',
          text: answer.matched && answer.answer ? answer.answer : 'I could not find an approved answer to that yet.',
          matched: answer.matched,
          guidance: answer.guidance,
          source: answer.sources[0]?.question ?? null,
        },
      ])
    } catch {
      setChatError('Could not reach the assistant. Check your connection and try again.')
    } finally {
      setAsking(false)
    }
  }

  if (loading) {
    return (
      <div className="grid min-h-screen place-items-center bg-bg">
        <div className="size-6 animate-spin rounded-full border-2 border-line border-t-accent" />
      </div>
    )
  }

  if (notFound || !page) {
    return (
      <div className="grid min-h-screen place-items-center bg-bg px-5">
        <div className="max-w-md rounded-card border border-line bg-surface p-8 text-center">
          <p className="text-[18px] font-semibold">This FAQ page is not available</p>
          <p className="mt-1.5 text-[13px] text-muted">The link may be wrong, or the business has turned its public FAQ page off.</p>
        </div>
      </div>
    )
  }

  const contact = page.business.contact
  const suggestions = entries.slice(0, 4).map((entry) => entry.question)

  return (
    <div className="min-h-screen bg-bg pb-24">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-5 py-4">
          <span className="grid size-9 place-items-center rounded-[10px] bg-fg text-[13px] font-semibold text-white">
            {page.business.name.slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0">
            <p className="truncate text-[14.5px] font-semibold leading-tight">{page.business.name}</p>
            <p className="text-[11.5px] text-faint">Answers to common questions</p>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-5">
        <section className="pt-10 text-center">
          <p className="text-[11.5px] font-semibold uppercase tracking-[0.12em] text-faint">{page.business.industryLabel}</p>
          <h1 className="mt-2 text-[28px] font-semibold tracking-tight sm:text-[34px]">How can we help?</h1>
          <p className="mt-2 text-[13.5px] text-muted">Search approved answers, or ask the assistant. It only replies with answers {page.business.name} has approved.</p>

          <div className="relative mx-auto mt-5 max-w-lg">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-faint" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search fees, timings, documents…"
              className="h-11 w-full rounded-control border border-line-strong bg-surface pl-10 pr-4 text-[13.5px] shadow-card outline-none transition-colors focus:border-accent"
            />
          </div>
        </section>

        {categories.length > 0 && (
          <div className="mt-6 flex flex-wrap justify-center gap-1.5">
            {['All', ...categories].map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setCategory(item)}
                className={`rounded-full border px-3 py-1.5 text-[12px] font-medium transition-colors ${
                  category === item ? 'border-fg bg-fg text-white' : 'border-line bg-surface text-muted hover:text-fg'
                }`}
              >
                {item}
              </button>
            ))}
          </div>
        )}

        <section className="mt-6 flex flex-col gap-2">
          {visible.length === 0 ? (
            <div className="rounded-card border border-line bg-surface p-8 text-center">
              <p className="text-[14px] font-medium">No matching answer</p>
              <p className="mt-1 text-[12.5px] text-muted">Try different words, or ask the assistant below.</p>
            </div>
          ) : (
            visible.map((entry) => {
              const isOpen = open === entry.id
              return (
                <article key={entry.id} className="overflow-hidden rounded-card border border-line bg-surface">
                  <button
                    type="button"
                    onClick={() => setOpen(isOpen ? null : entry.id)}
                    className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-surface-2/60"
                    aria-expanded={isOpen}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-[10.5px] font-semibold uppercase tracking-wide text-faint">{entry.category}</span>
                      <span className="mt-0.5 block text-[13.5px] font-medium">{entry.question}</span>
                    </span>
                    <ChevronDown className={`size-4 shrink-0 text-faint transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {isOpen && <p className="whitespace-pre-wrap border-t border-line px-4 py-3.5 text-[13px] leading-relaxed text-muted">{entry.answer}</p>}
                </article>
              )
            })
          )}
        </section>

        <section className="mt-8 rounded-card border border-line bg-surface p-5">
          <h2 className="text-[13.5px] font-semibold">Still need help?</h2>
          <p className="mt-1 text-[12.5px] text-muted">Contact {page.business.name} directly and the team will confirm.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {contact.phone && (
              <a href={`tel:${contact.phone.replace(/\s+/g, '')}`} className="inline-flex items-center gap-1.5 rounded-control border border-line bg-surface px-3 py-2 text-[12.5px] font-medium hover:bg-surface-2">
                <Phone className="size-3.5" /> {contact.phone}
              </a>
            )}
            {contact.email && (
              <a href={`mailto:${contact.email}`} className="inline-flex items-center gap-1.5 rounded-control border border-line bg-surface px-3 py-2 text-[12.5px] font-medium hover:bg-surface-2">
                <Mail className="size-3.5" /> {contact.email}
              </a>
            )}
            {!contact.phone && !contact.email && <p className="text-[12px] text-faint">The business has not added public contact details yet.</p>}
          </div>
          {contact.address && <p className="mt-3 text-[12px] text-faint">{contact.address}</p>}
          {contact.timings && <p className="mt-1 text-[12px] text-faint">Timings: {contact.timings}</p>}
        </section>

        <p className="mt-6 text-center text-[10.5px] text-faint">
          Answers are provided by {page.business.name}. Powered by ClientFable.
        </p>
      </main>

      {!chatOpen ? (
        <button
          type="button"
          onClick={() => setChatOpen(true)}
          className="fixed bottom-5 right-5 inline-flex items-center gap-2 rounded-full bg-fg px-4 py-3 text-[13px] font-medium text-white shadow-dialog transition-transform hover:scale-[1.02]"
        >
          <MessageCircle className="size-4" /> Ask a question
        </button>
      ) : (
        <div className="fixed inset-x-0 bottom-0 z-40 sm:inset-auto sm:bottom-5 sm:right-5 sm:w-[370px]">
          <div className="flex max-h-[80vh] flex-col overflow-hidden rounded-t-card border border-line bg-surface shadow-dialog sm:rounded-card">
            <div className="flex items-center gap-2 border-b border-line px-4 py-3">
              <span className="grid size-7 place-items-center rounded-[9px] bg-accent-soft text-accent">
                <Sparkles className="size-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[12.5px] font-semibold">{page.business.name} assistant</p>
                <p className="text-[10.5px] text-faint">Approved answers only</p>
              </div>
              <button type="button" onClick={() => setChatOpen(false)} aria-label="Close chat" className="grid size-8 place-items-center rounded-control hover:bg-surface-2">
                <X className="size-4" />
              </button>
            </div>

            <div className="scrollbar-thin min-h-[220px] flex-1 space-y-3 overflow-y-auto px-3.5 py-3">
              {messages.length === 0 && (
                <div className="rounded-[12px] bg-surface-2/70 px-3 py-2.5 text-[12.5px] leading-relaxed text-muted">
                  Hello! Ask about fees, batches, documents or anything else. I answer only with information this business has approved.
                </div>
              )}
              {messages.map((message) =>
                message.role === 'user' ? (
                  <div key={message.id} className="flex justify-end">
                    <p className="max-w-[85%] rounded-[12px] rounded-br-[4px] bg-fg px-3 py-2 text-[12.5px] text-white">{message.text}</p>
                  </div>
                ) : (
                  <div key={message.id} className="max-w-[92%]">
                    <div className={`rounded-[12px] rounded-tl-[4px] px-3 py-2.5 text-[12.5px] leading-relaxed ${message.matched === false ? 'border border-warning/30 bg-warning-soft/50' : 'bg-surface-2/80'}`}>
                      <p className="whitespace-pre-wrap">{message.text}</p>
                      {message.matched === false && message.guidance && <p className="mt-1.5 text-[11.5px] text-muted">{message.guidance}</p>}
                      {message.source && <p className="mt-1.5 border-t border-line pt-1.5 text-[10.5px] text-faint">From: {message.source}</p>}
                    </div>
                    {message.matched === false && (contact.phone || contact.email) && (
                      <div className="mt-1.5 flex gap-1.5">
                        {contact.phone && (
                          <a href={`tel:${contact.phone.replace(/\s+/g, '')}`} className="rounded-[7px] border border-line px-2 py-1 text-[11px] font-medium hover:bg-surface-2">
                            Call
                          </a>
                        )}
                        {contact.email && (
                          <a href={`mailto:${contact.email}`} className="rounded-[7px] border border-line px-2 py-1 text-[11px] font-medium hover:bg-surface-2">
                            Email
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                ),
              )}
              {asking && <p className="px-1 text-[11.5px] text-faint">Checking approved answers…</p>}
              {chatError && <p className="rounded-[9px] bg-warning-soft px-2.5 py-1.5 text-[11.5px] text-warning">{chatError}</p>}
              <div ref={endRef} />
            </div>

            {messages.length === 0 && suggestions.length > 0 && (
              <div className="flex flex-wrap gap-1.5 border-t border-line px-3 py-2">
                {suggestions.map((item) => (
                  <button key={item} type="button" onClick={() => ask(item)} className="rounded-[7px] border border-line px-2 py-1 text-left text-[11px] text-muted hover:text-fg">
                    {item}
                  </button>
                ))}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault()
                void ask(question)
              }}
              className="flex items-center gap-2 border-t border-line px-2.5 py-2.5"
            >
              <input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Type your question…"
                maxLength={500}
                className="h-9 min-w-0 flex-1 rounded-control border border-line bg-bg px-2.5 text-[12.5px] outline-none focus:border-accent"
              />
              <button type="submit" disabled={!question.trim() || asking} aria-label="Send" className="grid size-9 place-items-center rounded-control bg-fg text-white disabled:opacity-40">
                <Send className="size-4" />
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
