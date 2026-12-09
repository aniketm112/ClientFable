import { expect, test } from 'bun:test'

import { MAX_JSON_BYTES, isJsonParseError, readJsonObject } from '../src/worker/json-body'

function post(body: BodyInit | null, contentType?: string, extra: Record<string, string> = {}) {
  const headers: Record<string, string> = { ...extra }
  if (contentType) headers['content-type'] = contentType
  return new Request('https://app.example.test/api/public/faq/x/ask', { method: 'POST', headers, body })
}

test('a JSON object is accepted', async () => {
  const result = await readJsonObject(post(JSON.stringify({ question: 'Fees?' }), 'application/json'))
  expect(result.ok).toBe(true)
  if (result.ok) expect(result.value.question).toBe('Fees?')
})

test('vendor +json content types are accepted', async () => {
  const result = await readJsonObject(post('{"question":"x"}', 'application/merge-patch+json; charset=utf-8'))
  expect(result.ok).toBe(true)
})

test('a body without a content type is still parsed', async () => {
  const result = await readJsonObject(post('{"question":"x"}'))
  expect(result.ok).toBe(true)
})

test('malformed JSON is a 400, never a throw', async () => {
  for (const body of ['{"question":', 'not json', '{"a":1,}', "{'a':1}"]) {
    const result = await readJsonObject(post(body, 'application/json'))
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.status).toBe(400)
      expect(result.error).toBe('invalid_json')
      expect(result.message).not.toContain('at ') // no stack traces
    }
  }
})

test('an empty or whitespace body is a specific 400', async () => {
  for (const body of ['', '   ', '\n\t']) {
    const result = await readJsonObject(post(body, 'application/json'))
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.status).toBe(400)
      expect(result.error).toBe('body_required')
    }
  }
})

test('JSON that is not an object is refused', async () => {
  for (const body of ['[]', '[{"question":"x"}]', '"text"', '42', 'null', 'true']) {
    const result = await readJsonObject(post(body, 'application/json'))
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.status).toBe(400)
      expect(result.error).toBe('invalid_body')
    }
  }
})

test('an explicit non-JSON content type is a 415', async () => {
  for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data']) {
    const result = await readJsonObject(post('{"question":"x"}', type))
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.status).toBe(415)
      expect(result.error).toBe('unsupported_content_type')
    }
  }
})

test('an oversized declared body is refused before it is read', async () => {
  const result = await readJsonObject(
    post('{"question":"x"}', 'application/json', { 'content-length': String(MAX_JSON_BYTES + 1) }),
  )
  expect(result.ok).toBe(false)
  if (!result.ok) {
    expect(result.status).toBe(413)
    expect(result.error).toBe('payload_too_large')
  }
})

test('an oversized chunked body is refused after it arrives', async () => {
  const huge = JSON.stringify({ question: 'x'.repeat(MAX_JSON_BYTES + 10) })
  const result = await readJsonObject(post(huge, 'application/json'))
  expect(result.ok).toBe(false)
  if (!result.ok) expect(result.status).toBe(413)
})

test('a body at the limit is accepted', async () => {
  const payload = JSON.stringify({ question: 'ok' })
  const pad = MAX_JSON_BYTES - payload.length
  const body = JSON.stringify({ question: 'ok', pad: 'p'.repeat(pad > 0 ? pad - 9 : 0) })
  const result = await readJsonObject(post(body, 'application/json'))
  expect(result.ok).toBe(true)
})

test('an already consumed body is a 400 rather than a crash', async () => {
  const request = post('{"question":"x"}', 'application/json')
  await request.text()
  const result = await readJsonObject(request)
  expect(result.ok).toBe(false)
  if (!result.ok) expect(result.status).toBe(400)
})

test('only JSON parse errors are recognised by the error-handler backstop', () => {
  expect(isJsonParseError(new SyntaxError('Unexpected token } in JSON at position 1'))).toBe(true)
  expect(isJsonParseError(new SyntaxError('JSON Parse error: Unexpected identifier'))).toBe(true)
  expect(isJsonParseError(new TypeError('body used already'))).toBe(false)
  expect(isJsonParseError(new Error('D1_ERROR: no such table'))).toBe(false)
  expect(isJsonParseError('not an error')).toBe(false)
})
