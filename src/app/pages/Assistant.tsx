import { ArrowUp, BookOpenCheck, Info, Link2, Sparkles } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router'

import { Badge, Button, Card, Input, PageHeader, Skeleton } from '../components/ui'
import { askAssistant, useApiMutation, useKb } from '../lib/api'
import type { AskResponse } from '../../shared/types'

type Message = {
  id: number
  role: 'user' | 'assistant'
  text: string
  matched?: boolean
  confidence?: number
  sources?: AskResponse['sources']
  related?: AskResponse['related']
}

const greeting: Message = {
  id: 0,
  role: 'assistant',
  text: 'Namaste! I answer admission questions using only the answers your institute has approved. Ask about fees, scholarships, batch timings, demo classes, hostel or documents.',
}

export function Assistant() {
  const { data: kb, isLoading } = useKb()
  const [messages, setMessages] = useState<Message[]>([greeting])
  const [value, setValue] = useState('')
  const nextId = useRef(1)
  const endRef = useRef<HTMLDivElement>(null)

  const ask = useApiMutation<{ question: string }, AskResponse>(
    async (input) => {
      const response = await askAssistant(input.question)
      return response
    },
    [],
    {
      onSuccess: (result) => {
        setMessages((current) => [
          ...current,
          {
            id: nextId.current++,
            role: 'assistant',
            text: result.answer ?? '',
            matched: result.matched,
            confidence: result.confidence,
            sources: result.sources,
            related: result.related,
          },
        ])
        window.setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }), 40)
      },
    },
  )

  function send(question: string) {
    const clean = question.trim()
    if (!clean || ask.isPending) return
    setMessages((current) => [...current, { id: nextId.current++, role: 'user', text: clean }])
    setValue('')
    ask.mutate({ question: clean })
  }

  const suggestions = (kb?.items ?? []).slice(0, 6)
  const categories = [...new Set((kb?.items ?? []).map((entry) => entry.category))]

  return (
    <div className="mx-auto max-w-[1180px] px-4 py-5 sm:p-8">
      <PageHeader
        title="AI assistant"
        subtitle="Draft answers to common admission questions from your approved knowledge base."
        actions={
          <Badge tone="accent" dot>
            Approved info only
          </Badge>
        }
      />

      <div className="mt-6 grid gap-3 lg:grid-cols-[1fr_330px]">
        <Card className="flex min-h-[560px] flex-col overflow-hidden">
          <div className="flex items-center gap-2.5 border-b border-line px-5 py-3.5">
            <span className="grid size-8 place-items-center rounded-[10px] bg-accent-soft text-accent">
              <Sparkles className="size-4" />
            </span>
            <div>
              <p className="text-[13.5px] font-semibold">Admissions copilot</p>
              <p className="text-[11.5px] text-faint">Local matching · no external AI model</p>
            </div>
          </div>

          <div className="scrollbar-thin flex-1 space-y-4 overflow-y-auto px-4 py-5 sm:px-5">
            {messages.map((message) =>
              message.role === 'user' ? (
                <div key={message.id} className="flex justify-end">
                  <p className="max-w-[85%] rounded-[16px] rounded-br-[6px] bg-fg px-4 py-2.5 text-[13.5px] leading-relaxed text-white">{message.text}</p>
                </div>
              ) : (
                <div key={message.id} className="flex gap-2.5">
                  <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-[9px] bg-accent-soft text-accent">
                    <Sparkles className="size-3.5" />
                  </span>
                  <div className="min-w-0 max-w-[88%]">
                    {message.matched === false ? (
                      <div className="rounded-[14px] rounded-tl-[6px] border border-warning/30 bg-warning-soft/60 p-3.5">
                        <p className="text-[13.5px] font-medium text-warning">No approved answer found</p>
                        <p className="mt-1 text-[13px] leading-relaxed text-fg/80">
                          This question is not covered by your knowledge base, so I will not guess. A counsellor should answer it directly, and the approved answer can be added in
                          Settings so the team can reuse it.
                        </p>
                        <div className="mt-2.5 flex gap-2">
                          <Link to="/followups">
                            <Button size="sm">Create a follow-up</Button>
                          </Link>
                          <Link to="/faq">
                            <Button size="sm" variant="ghost">
                              Add approved answer
                            </Button>
                          </Link>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-[14px] rounded-tl-[6px] bg-surface-2/80 px-4 py-3">
                        <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-fg/90">{message.text}</p>
                        {message.sources && message.sources.length > 0 && (
                          <div className="mt-3 border-t border-line pt-2.5">
                            <p className="flex items-center gap-1.5 text-[11.5px] font-medium text-faint">
                              <Link2 className="size-3" /> Source · {message.sources[0].category}
                            </p>
                            <p className="mt-0.5 text-[12px] text-muted">{message.sources[0].question}</p>
                          </div>
                        )}
                        {message.related && message.related.length > 0 && (
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {message.related.map((item) => (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => send(item.question)}
                                className="rounded-[7px] border border-line px-2 py-1 text-[11.5px] text-muted transition-colors hover:bg-surface hover:text-fg"
                              >
                                {item.question}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    {message.matched !== undefined && (
                      <p className="mt-1 px-1 text-[11px] text-faint">
                        {message.matched === false
                          ? 'Escalate to a counsellor'
                          : `Matched from approved answers${message.confidence ? ` · ${Math.round(message.confidence * 100)}% match` : ''}`}
                      </p>
                    )}
                  </div>
                </div>
              ),
            )}
            {ask.isPending && (
              <div className="flex gap-2.5">
                <span className="mt-0.5 grid size-7 place-items-center rounded-[9px] bg-accent-soft text-accent">
                  <Sparkles className="size-3.5" />
                </span>
                <div className="flex items-center gap-1 rounded-[14px] bg-surface-2 px-3.5 py-3">
                  {[0, 1, 2].map((i) => (
                    <span key={i} className="size-1.5 animate-bounce rounded-full bg-faint" style={{ animationDelay: `${i * 120}ms` }} />
                  ))}
                </div>
              </div>
            )}
            <div ref={endRef} />
          </div>

          {messages.length === 1 && suggestions.length > 0 && (
            <div className="border-t border-line px-4 py-3 sm:px-5">
              <p className="text-[11.5px] font-medium uppercase tracking-wide text-faint">Try a question</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {suggestions.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => send(entry.question)}
                    className="rounded-[8px] border border-line bg-surface px-2.5 py-1.5 text-left text-[12px] text-muted transition-colors hover:border-line-strong hover:text-fg"
                  >
                    {entry.question}
                  </button>
                ))}
              </div>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault()
              send(value)
            }}
            className="flex items-center gap-2 border-t border-line px-3 py-3"
          >
            <Input value={value} onChange={(e) => setValue(e.target.value)} placeholder="Ask about fees, batches, scholarships…" className="border-transparent bg-bg" />
            <Button variant="primary" size="icon" type="submit" aria-label="Send question" disabled={!value.trim() || ask.isPending}>
              <ArrowUp />
            </Button>
          </form>
        </Card>

        <div className="flex flex-col gap-3">
          <Card className="p-4">
            <div className="flex items-center gap-2">
              <BookOpenCheck className="size-4 text-accent" />
              <h2 className="text-[13.5px] font-semibold">Approved answers</h2>
              <Badge tone="neutral" className="ml-auto">
                {kb?.items.length ?? 0}
              </Badge>
            </div>
            {isLoading ? (
              <div className="mt-3 flex flex-col gap-2">
                <Skeleton className="h-8" />
                <Skeleton className="h-8" />
                <Skeleton className="h-8" />
              </div>
            ) : categories.length === 0 ? (
              <p className="mt-3 text-[12.5px] text-muted">Nothing approved yet. Add answers in Settings.</p>
            ) : (
              <div className="mt-3 flex flex-col gap-3">
                {categories.map((category) => (
                  <div key={category}>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-faint">{category}</p>
                    <ul className="mt-1 flex flex-col">
                      {kb?.items
                        .filter((entry) => entry.category === category)
                        .map((entry) => (
                          <li key={entry.id}>
                            <button
                              type="button"
                              onClick={() => send(entry.question)}
                              className="w-full rounded-[7px] px-1.5 py-1.5 text-left text-[12.5px] text-muted transition-colors hover:bg-surface-2 hover:text-fg"
                            >
                              {entry.question}
                            </button>
                          </li>
                        ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
            <Link to="/faq" className="mt-3 inline-flex text-[12px] font-medium text-accent hover:underline">
              Manage approved answers
            </Link>
          </Card>

          <Card className="p-4">
            <div className="flex items-center gap-2 text-muted">
              <Info className="size-4" />
              <h2 className="text-[13px] font-semibold text-fg">How this works</h2>
            </div>
            <p className="mt-2 text-[12px] leading-relaxed text-muted">
              Questions are matched against your institute-approved answers on this server. There is no external AI provider, no API key and no invented information. If a question
              does not match, the assistant asks you to escalate to a counsellor.
            </p>
          </Card>
        </div>
      </div>
    </div>
  )
}
