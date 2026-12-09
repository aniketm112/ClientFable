import { Copy, ExternalLink, Globe2 } from 'lucide-react'
import { useState } from 'react'

import { Badge, Button, Card, useToast } from './ui'
import { api, useApiMutation, useMe } from '../lib/api'

/** Settings/FAQ-manager card: opt in to a public FAQ page and copy its link. */
export function PublicFaqCard({ canManage }: { canManage: boolean }) {
  const { data: me } = useMe()
  const toast = useToast()
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const current = me?.workspace.publicFaqEnabled ?? false
  const slug = me?.workspace.publicFaqSlug ?? null
  const value = enabled ?? current
  const url = slug ? `${window.location.origin}/faq/${slug}` : null

  const toggle = useApiMutation(
    (next: boolean) => api<{ enabled: boolean; slug: string | null }>('/workspace/public-faq', { method: 'PATCH', json: { enabled: next } }),
    ['me'],
    {
      onSuccess: (result) => {
        setEnabled(result.enabled)
        toast(result.enabled ? 'Public FAQ page enabled' : 'Public FAQ page turned off')
      },
      onError: (error) => {
        setEnabled(null)
        toast(error.message, 'danger')
      },
    },
  )

  async function copy() {
    if (!url) return
    try {
      await navigator.clipboard.writeText(url)
      toast('Public link copied')
    } catch {
      toast('Copy failed — select the link manually', 'danger')
    }
  }

  return (
    <Card className="mt-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex gap-3">
          <span className="grid size-9 place-items-center rounded-[10px] bg-accent-soft text-accent">
            <Globe2 className="size-4" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-[13.5px] font-semibold">Public FAQ page</h2>
              <Badge tone={value ? 'success' : 'neutral'}>{value ? 'Live' : 'Off'}</Badge>
            </div>
            <p className="mt-0.5 max-w-xl text-[12px] leading-relaxed text-muted">
              A shareable page with search and a chatbot that answers only from approved FAQs. It shows your business name and contact details — never leads, pending answers or internal notes.
            </p>
          </div>
        </div>
        <Button
          variant={value ? 'ghost' : 'primary'}
          size="sm"
          disabled={!canManage || toggle.isPending}
          onClick={() => toggle.mutate(!value)}
        >
          {toggle.isPending ? 'Saving…' : value ? 'Turn off' : 'Enable public page'}
        </Button>
      </div>

      {value && url && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-control border border-line bg-surface-2/50 px-3 py-2">
          <code className="min-w-0 flex-1 truncate text-[12px] text-muted">{url}</code>
          <Button size="sm" variant="secondary" onClick={copy}>
            <Copy /> Copy link
          </Button>
          <a href={url} target="_blank" rel="noreferrer">
            <Button size="sm" variant="ghost">
              <ExternalLink /> Open
            </Button>
          </a>
        </div>
      )}
      {!value && (
        <p className="mt-3 text-[11.5px] text-faint">
          While off, the public link returns “not found”. Approved answers are still available to your signed-in team.
        </p>
      )}
    </Card>
  )
}
