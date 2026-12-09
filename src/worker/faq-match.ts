// Local FAQ matching shared by the internal assistant and the public chatbot.
// It uses only the entries the caller passes in (always approved + published for
// public callers). There is no external AI provider and no generated text: the
// reply is either an approved answer verbatim or an honest "not covered".

export type MatchEntry = {
  id: string
  category: string
  question: string
  answer: string
  keywords: string[]
}

export type MatchResult = {
  matched: boolean
  answer: string | null
  confidence: number
  sources: { id: string; question: string; category: string }[]
  related: { id: string; question: string; category: string }[]
  suggestions: string[]
}

const STOP = new Set([
  'the', 'and', 'for', 'are', 'what', 'which', 'how', 'does', 'did', 'can', 'you', 'your', 'our', 'with', 'from',
  'this', 'that', 'there', 'have', 'has', 'was', 'were', 'will', 'would', 'about', 'any', 'all', 'please', 'tell',
  'need', 'want', 'know', 'much', 'many', 'when', 'where', 'who', 'why', 'is', 'it', 'to', 'of', 'in', 'on', 'at',
  'do', 'we', 'i', 'a', 'an', 'be', 'if', 'my', 'me', 'us', 'or', 'not', 'get', 'give',
])

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 2 && !STOP.has(word))
}

export function matchFaq(entries: MatchEntry[], question: string): MatchResult {
  const queryTokens = new Set(tokenize(question).slice(0, 40))
  if (!entries.length || !queryTokens.size) {
    return { matched: false, answer: null, confidence: 0, sources: [], related: [], suggestions: entries.slice(0, 6).map((entry) => entry.question) }
  }

  const scored = entries
    .map((entry) => {
      const q = new Set(tokenize(entry.question))
      const a = new Set(tokenize(entry.answer))
      const cat = new Set(tokenize(entry.category))
      const keys = new Set(entry.keywords.flatMap((keyword) => tokenize(keyword)))
      let score = 0
      let keyHits = 0
      let covered = 0
      for (const token of queryTokens) {
        if (keys.has(token)) {
          score += 5
          keyHits += 1
          covered += 1
        } else if (q.has(token)) {
          score += 4
          keyHits += 1
          covered += 1
        } else if (cat.has(token)) {
          score += 2.5
          keyHits += 1
          covered += 1
        } else if (a.has(token)) {
          score += 1
          covered += 1
        }
      }
      return { entry, score, keyHits, coverage: covered / queryTokens.size }
    })
    .filter((row) => row.score > 0)
    .sort((a, b) => b.coverage - a.coverage || b.score - a.score)

  const best = scored[0]
  // An answer-word hit alone is not evidence the question is covered: require a
  // hit on an approved question, keyword or its category, and meaningful coverage.
  const matched = Boolean(best && best.score >= 3.5 && best.keyHits > 0 && best.coverage >= 0.3)
  const confidence = best ? Math.min(0.97, Math.round((best.score / Math.max(4, queryTokens.size * 4)) * 100) / 100) : 0

  return {
    matched,
    answer: matched && best ? best.entry.answer : null,
    confidence: matched ? confidence : 0,
    sources: matched && best ? [{ id: best.entry.id, question: best.entry.question, category: best.entry.category }] : [],
    related: scored
      .filter((row) => matched && row.entry.id !== best?.entry.id)
      .slice(0, 2)
      .map((row) => toRef(row.entry)),
    suggestions: [...new Set(entries.map((entry) => entry.question))].slice(0, 6),
  }
}

function toRef(entry: MatchEntry) {
  return { id: entry.id, question: entry.question, category: entry.category }
}
