import { describe, expect, test } from 'bun:test'

import { matchFaq, type MatchEntry } from '../src/worker/faq-match'

const entries: MatchEntry[] = [
  {
    id: '1',
    category: 'Fees & payments',
    question: 'What is the fee for Class 10?',
    answer: 'The Class 10 fee is ₹18,000 per year, payable in two instalments.',
    keywords: ['charges', 'tuition', 'cost'],
  },
  {
    id: '2',
    category: 'Batches & timings',
    question: 'What are the evening batch timings?',
    answer: 'Evening batches run 5:30 pm to 7:30 pm, Monday to Friday.',
    keywords: [],
  },
  {
    id: '3',
    category: 'Documents',
    question: 'Which documents are needed for admission?',
    answer: 'Bring the last report card, a birth certificate copy and two photographs.',
    keywords: ['papers', 'certificates'],
  },
]

describe('FAQ matching', () => {
  test('answers an exact approved question', () => {
    const result = matchFaq(entries, 'What is the fee for Class 10?')
    expect(result.matched).toBe(true)
    expect(result.answer).toContain('₹18,000')
    expect(result.sources[0]?.id).toBe('1')
  })

  test('keyword synonyms match without changing the answer', () => {
    const result = matchFaq(entries, 'What are the tuition charges?')
    expect(result.matched).toBe(true)
    expect(result.answer).toBe(entries[0].answer)
  })

  test('a loosely related question does not invent an answer', () => {
    const result = matchFaq(entries, 'Do you provide a hostel facility?')
    expect(result.matched).toBe(false)
    expect(result.answer).toBeNull()
    expect(result.sources).toHaveLength(0)
    expect(result.suggestions.length).toBeGreaterThan(0)
  })

  test('an unrelated sentence stays unmatched even if words appear in answers', () => {
    const result = matchFaq(entries, 'Please cancel my credit card subscription immediately')
    expect(result.matched).toBe(false)
    expect(result.answer).toBeNull()
  })

  test('empty knowledge base returns suggestions and no answer', () => {
    const result = matchFaq([], 'What is the fee?')
    expect(result.matched).toBe(false)
    expect(result.suggestions).toEqual([])
  })

  test('related questions are offered for an answered question', () => {
    const result = matchFaq(entries, 'documents needed admission certificate photographs')
    expect(result.matched).toBe(true)
    expect(result.related.every((entry) => entry.id !== '3')).toBe(true)
  })
})
