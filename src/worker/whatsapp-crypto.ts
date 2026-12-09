import type { Env } from './env'

// WhatsApp Cloud API access tokens are encrypted at rest with AES-GCM. The key
// lives only in the Worker secret WHATSAPP_TOKEN_KEY (base64, 32 bytes). Without
// it no token can be stored, and no token is ever returned to a client.

function keyBytes(value: string): Uint8Array | null {
  try {
    const raw = atob(value.trim())
    const bytes = new Uint8Array(raw.length)
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
    return bytes.length === 32 ? bytes : null
  } catch {
    return null
  }
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.length)
  copy.set(bytes)
  return copy.buffer
}

async function importKey(secret: string): Promise<CryptoKey | null> {
  const bytes = keyBytes(secret)
  if (!bytes) return null
  return crypto.subtle.importKey('raw', toArrayBuffer(bytes), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function fromBase64(value: string): Uint8Array {
  const raw = atob(value)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

export function tokenStorageReady(env: Env): boolean {
  return Boolean(env.WHATSAPP_TOKEN_KEY && keyBytes(env.WHATSAPP_TOKEN_KEY))
}

export async function encryptToken(env: Env, token: string): Promise<{ cipher: string; iv: string } | null> {
  if (!env.WHATSAPP_TOKEN_KEY) return null
  const key = await importKey(env.WHATSAPP_TOKEN_KEY)
  if (!key) return null
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(token))
  return { cipher: toBase64(new Uint8Array(encrypted)), iv: toBase64(iv) }
}

export async function decryptToken(env: Env, cipher: string, iv: string): Promise<string | null> {
  if (!env.WHATSAPP_TOKEN_KEY) return null
  const key = await importKey(env.WHATSAPP_TOKEN_KEY)
  if (!key) return null
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(fromBase64(iv)) },
      key,
      toArrayBuffer(fromBase64(cipher)),
    )
    return new TextDecoder().decode(plain)
  } catch {
    return null
  }
}
