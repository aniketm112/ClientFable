/**
 * One safe reader for JSON request bodies.
 *
 * Everything a client can get wrong is a client error with a specific status:
 * a missing body, malformed JSON, a non-object, the wrong content type, or an
 * oversized payload. Nothing here throws, so a bad request can never reach the
 * 500 handler and a stack trace is never involved.
 */
export const MAX_JSON_BYTES = 8 * 1024

export type JsonBodyFailure = {
  ok: false
  status: 400 | 413 | 415
  error: string
  message: string
}

export type JsonBodyResult = { ok: true; value: Record<string, unknown> } | JsonBodyFailure

function fail(status: JsonBodyFailure['status'], error: string, message: string): JsonBodyFailure {
  return { ok: false, status, error, message }
}

function isJsonContentType(value: string | null): boolean {
  // An absent type is tolerated: the body still has to parse, and some clients
  // omit the header. An explicit non-JSON type is refused.
  if (!value) return true
  const type = value.split(';')[0]?.trim().toLowerCase() ?? ''
  return type === 'application/json' || (type.startsWith('application/') && type.endsWith('+json'))
}

export async function readJsonObject(request: Request, maxBytes = MAX_JSON_BYTES): Promise<JsonBodyResult> {
  if (!isJsonContentType(request.headers.get('content-type'))) {
    return fail(415, 'unsupported_content_type', 'Send JSON with content-type application/json.')
  }
  const declared = Number(request.headers.get('content-length') ?? '')
  if (Number.isFinite(declared) && declared > maxBytes) {
    return fail(413, 'payload_too_large', 'The request body is too large.')
  }
  let text: string
  try {
    text = await request.text()
  } catch {
    // Body already consumed or aborted mid-stream.
    return fail(400, 'invalid_json', 'The request body could not be read.')
  }
  if (!text.trim()) return fail(400, 'body_required', 'Send a JSON object in the request body.')
  // A chunked body has no declared length, so measure what actually arrived.
  if (new TextEncoder().encode(text).length > maxBytes) {
    return fail(413, 'payload_too_large', 'The request body is too large.')
  }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return fail(400, 'invalid_json', 'The request body is not valid JSON.')
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return fail(400, 'invalid_body', 'The request body must be a JSON object.')
  }
  return { ok: true, value: value as Record<string, unknown> }
}

/** True for the SyntaxError that JSON.parse raises, used by the app error handler. */
export function isJsonParseError(error: unknown): boolean {
  return error instanceof SyntaxError && /json|unexpected/i.test(error.message)
}
