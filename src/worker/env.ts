import type { FreebuffUser } from '@freebuff/auth'

import type { PlatformRole, WorkspaceRole } from '../shared/types'

export interface Env {
  ASSETS: Fetcher
  // Attached by Freebuff Sites once provisioned (sites_add_storage). Optional so
  // the app can explain what is missing instead of crashing.
  DB?: D1Database
  FILES?: R2Bucket
  // Injected on deploy once Sign in with Freebuff is enabled (sites_enable_auth).
  FREEBUFF_CLIENT_ID?: string
  FREEBUFF_ISSUER?: string
  APP_ORIGIN?: string
  // WhatsApp Business Platform readiness. Set only when a real Meta app exists;
  // without them the webhook route reports that it is not configured.
  WHATSAPP_VERIFY_TOKEN?: string
  WHATSAPP_APP_SECRET?: string
  // Cloud API connection. WHATSAPP_TOKEN_KEY (base64, 32 bytes) enables
  // encrypted token storage. Sending stays disabled unless the owner sets
  // WHATSAPP_SEND_ENABLED to exactly "true".
  WHATSAPP_TOKEN_KEY?: string
  WHATSAPP_SEND_ENABLED?: string
  WHATSAPP_API_VERSION?: string
  WHATSAPP_GRAPH_URL?: string
  // Explicit super-admin bootstrap. Comma-separated Freebuff user ids (subs) or
  // verified email addresses. An empty list means nobody is a platform admin;
  // the first person to sign in is never promoted automatically.
  PLATFORM_ADMIN_SUBS?: string
  PLATFORM_ADMIN_EMAILS?: string
  // Production safety. Set ENVIRONMENT=production and SCHEMA_AUTO_MIGRATE=false
  // so no request can change the schema; apply migrations deliberately.
  ENVIRONMENT?: string
  SCHEMA_AUTO_MIGRATE?: string
}

export type Variables = {
  user: FreebuffUser
  db: D1Database
  /** Resolved tenant for this request. All data queries scope by this. */
  workspaceId: string
  role: WorkspaceRole
  platformRole: PlatformRole
  email: string | null
  /** True when a platform admin is reading a workspace they do not belong to. */
  platformAccess: boolean
}

export type AppContext = { Bindings: Env; Variables: Variables }
