'use client'
import { getTerms, type SavedTerms } from '@thrue/ai-guard/gateway'
import { ArrowRightIcon, LockIcon } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useSession } from '@/components/session'

/**
 * The words always hidden for this account, as a short summary. They are kept and edited on their own page,
 * so a task or a conversation shows only what applies and where to change it.
 */
export function HiddenWords() {
  const { call, preview } = useSession()
  const [saved, setSaved] = useState<SavedTerms | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    const load = preview ? Promise.resolve({ version: 1, updated_at: 0, terms: ['PT Contoh Maju', 'Rina'] }) : getTerms(call)
    load.then(s => live && setSaved(s)).catch(() => live && setFailed(true))
    return () => {
      live = false
    }
  }, [call, preview])
  const terms = saved?.terms ?? []
  return (
    <div className="grid gap-2 rounded-lg border bg-muted/30 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-medium">
          <LockIcon className="size-3.5 text-primary" /> Always hidden
          <span className="font-normal text-muted-foreground">
            {saved ? `${terms.length} ${terms.length === 1 ? 'word' : 'words'}` : failed ? 'could not be loaded' : '…'}
          </span>
        </p>
        <Link href="/app/words" className="inline-flex items-center gap-1 text-xs text-primary underline-offset-4 hover:underline">
          Manage <ArrowRightIcon className="size-3" />
        </Link>
      </div>
      {terms.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {terms.slice(0, 8).map(t => (
            <span key={t} className="rounded bg-info px-1.5 py-0.5 text-[11px] text-info-foreground animate-in fade-in-0">
              {t}
            </span>
          ))}
          {terms.length > 8 && <span className="px-1 text-[11px] text-muted-foreground">+{terms.length - 8} more</span>}
        </div>
      )}
      {saved && !terms.length && (
        <p className="text-xs text-muted-foreground">Names of people, companies and projects that detection cannot know.</p>
      )}
    </div>
  )
}
