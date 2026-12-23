'use client'
import { type Finding, type ScanMode, type SourceFile, scan } from '@thrue/sec-guard'
import {
  ClipboardPasteIcon,
  EyeOffIcon,
  FileCode2Icon,
  FolderUpIcon,
  GitBranchIcon,
  RadarIcon,
  SquareIcon,
  UploadIcon,
  XIcon,
} from 'lucide-react'
import Link from 'next/link'
import { type DragEvent, type FormEvent, useEffect, useRef, useState } from 'react'
import { Field, Options, Submit, TextArea, TextInput } from '@/components/form'
import { Banner, Card, Empty, PageHeader } from '@/components/pieces'
import { useSession } from '@/components/session'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Terminal, useTerminal } from '@/components/ui/terminal'
import { toast } from '@/components/ui/toast'
import { SAMPLE } from '@/lib/preview'
import { batches, type Loaded, parseRepo, readPicked, readRepo } from '@/lib/scan-sources'
import { errorText, label } from '@/lib/text'
import { cn } from '@/lib/utils'

const MODES: { value: ScanMode; title: string; body: string }[] = [
  { value: 'all', title: 'Everything', body: 'All rules' },
  { value: 'secrets', title: 'Secrets', body: 'Keys, tokens, passwords' },
  { value: 'pii', title: 'Personal data', body: 'Contacts, ids, accounts' },
  { value: 'finance', title: 'Money risks', body: 'Risky payment code' },
]
const TONE = { critical: 'bad', high: 'warn', medium: 'info' } as const
const SEVERITY = { critical: 0, high: 1, medium: 2 } as const
type Source = 'paste' | 'files' | 'repo'
const SOURCES: { value: Source; label: string; icon: typeof ClipboardPasteIcon }[] = [
  { value: 'paste', label: 'Paste', icon: ClipboardPasteIcon },
  { value: 'files', label: 'Upload', icon: UploadIcon },
  { value: 'repo', label: 'Repository', icon: GitBranchIcon },
]
const kib = (n: number) => `${(n / 1024).toFixed(n < 10_240 ? 1 : 0)} KiB`
const sizeOf = (files: SourceFile[]) => files.reduce((s, f) => s + new TextEncoder().encode(f.code).length, 0)

/** "Not a problem" fingerprints, per account, in this browser. They hold no value. */
const ignoreKey = (did: string) => `tt-scan-ignore:${did}`
function loadIgnored(did: string): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(ignoreKey(did)) ?? '[]')
    return Array.isArray(list) ? list.filter(f => typeof f === 'string' && /^[0-9a-f]{16}$/.test(f)).slice(-1000) : []
  } catch {
    return []
  }
}

/** Reads every file of a dropped folder, as the picker would. */
async function dropped(e: DragEvent): Promise<File[]> {
  const out: File[] = []
  const walk = async (entry: FileSystemEntry, prefix: string): Promise<void> => {
    if (entry.isFile) {
      const f = await new Promise<File>((ok, bad) => (entry as FileSystemFileEntry).file(ok, bad))
      Object.defineProperty(f, 'webkitRelativePath', { value: `${prefix}${f.name}` })
      out.push(f)
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader()
      for (;;) {
        const part = await new Promise<FileSystemEntry[]>((ok, bad) => reader.readEntries(ok, bad))
        if (!part.length) break
        for (const child of part) await walk(child, `${prefix}${entry.name}/`)
      }
    }
  }
  const entries = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry?.()).filter((x): x is FileSystemEntry => !!x)
  if (!entries.length) return [...e.dataTransfer.files]
  for (const entry of entries) await walk(entry, '')
  return out
}

function FindingRow({ f, onIgnore }: { f: Finding; onIgnore?: () => void }) {
  return (
    <li className="grid gap-2 border-b py-4 first:pt-0 last:border-0 last:pb-0 animate-in fade-in-0 slide-in-from-bottom-1">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={TONE[f.severity]}>{label(f.severity)}</Badge>
        <span className="font-mono text-xs text-muted-foreground">
          {f.path ? `${f.path}:` : 'Line '}
          {f.line}
        </span>
        <span className="text-sm font-medium">{label(f.type)}</span>
        {onIgnore && (
          <Button size="sm" variant="ghost" className="ml-auto h-7 text-xs" onClick={onIgnore}>
            <EyeOffIcon /> Not a problem
          </Button>
        )}
      </div>
      <p className="text-sm text-muted-foreground">{f.message}</p>
      <code className="block overflow-x-auto rounded-md bg-muted px-3 py-2 font-mono text-xs whitespace-pre">{f.redactedExcerpt}</code>
    </li>
  )
}

function FilesPicker({ loaded, onLoaded, disabled }: { loaded: Loaded | null; onLoaded: (l: Loaded | null) => void; disabled?: boolean }) {
  const files = useRef<HTMLInputElement>(null)
  const folder = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const take = async (list: Iterable<File>) => {
    const l = await readPicked(list)
    onLoaded(l)
    if (!l.files.length) toast.bad('Nothing to scan', 'No text or code files were in what you picked.')
  }
  useEffect(() => folder.current?.setAttribute('webkitdirectory', ''), [])
  return (
    <div className="grid gap-3">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a drop zone; the buttons inside do the same */}
      <div
        onDragOver={e => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={async e => {
          e.preventDefault()
          setOver(false)
          if (!disabled) await take(await dropped(e))
        }}
        className={cn(
          'grid place-items-center gap-3 rounded-xl border-2 border-dashed px-6 py-8 text-center transition-[background-color,border-color,scale] duration-150',
          over ? 'scale-[1.01] border-primary bg-info/40' : 'border-border hover:border-ring',
        )}
      >
        <span className={cn('grid size-10 place-items-center rounded-full bg-muted transition-transform', over && '-translate-y-0.5')}>
          <UploadIcon className="size-5 text-muted-foreground" />
        </span>
        <div>
          <p className="text-sm font-medium">Drop files or a folder here</p>
          <p className="text-xs text-muted-foreground">
            Code and config files up to 32 KiB each. node_modules, builds and lock files are left out.
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => files.current?.click()}>
            <FileCode2Icon /> Choose files
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => folder.current?.click()}>
            <FolderUpIcon /> Choose a folder
          </Button>
        </div>
        <input ref={files} type="file" multiple hidden onChange={e => e.target.files && void take(e.target.files)} />
        <input ref={folder} type="file" multiple hidden onChange={e => e.target.files && void take(e.target.files)} />
      </div>
      {loaded && loaded.files.length > 0 && <Picked loaded={loaded} onClear={() => onLoaded(null)} />}
    </div>
  )
}

function Picked({ loaded, onClear }: { loaded: Loaded; onClear?: () => void }) {
  return (
    <div className="grid gap-2 rounded-lg border bg-card p-3 text-sm animate-in fade-in-0 slide-in-from-top-1">
      <div className="flex items-center gap-2">
        <span className="font-medium">
          {loaded.files.length} {loaded.files.length === 1 ? 'file' : 'files'}
        </span>
        <span className="text-muted-foreground">
          · {kib(sizeOf(loaded.files))}
          {loaded.skipped.length > 0 && ` · ${loaded.skipped.length} left out`}
        </span>
        {onClear && (
          <button
            type="button"
            aria-label="Remove the files"
            onClick={onClear}
            className="ml-auto grid size-6 place-items-center rounded text-muted-foreground hover:bg-muted"
          >
            <XIcon className="size-3.5" />
          </button>
        )}
      </div>
      <ul className="max-h-32 overflow-auto font-mono text-xs text-muted-foreground">
        {loaded.files.slice(0, 200).map(f => (
          <li key={f.path} className="truncate">
            {f.path}
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function ScanPage() {
  const { call, preview, did } = useSession()
  const [source, setSource] = useState<Source>('paste')
  const [code, setCode] = useState(preview ? SAMPLE.code : '')
  const [picked, setPicked] = useState<Loaded | null>(null)
  const [repo, setRepo] = useState('')
  const [token, setToken] = useState('')
  const [terms, setTerms] = useState('')
  const [mode, setMode] = useState<ScanMode>('all')
  const [ignored, setIgnored] = useState<string[]>([])
  const [findings, setFindings] = useState<Finding[] | null>(null)
  const [running, setRunning] = useState(false)
  const [exit, setExit] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [command, setCommand] = useState('thrue scan')
  const term = useTerminal()
  const stop = useRef<AbortController | null>(null)
  useEffect(() => setIgnored(preview ? [] : loadIgnored(did)), [did, preview])

  const ignore = (fingerprint: string) => {
    const next = [...new Set([...ignored, fingerprint])].slice(-1000)
    setIgnored(next)
    if (!preview) localStorage.setItem(ignoreKey(did), JSON.stringify(next))
    toast.info('Marked as not a problem', 'Only in this browser.')
  }
  const forget = () => {
    setIgnored([])
    localStorage.removeItem(ignoreKey(did))
  }
  const redactTerms = terms
    .split(',')
    .map(t => t.trim())
    .filter(Boolean)
  const shown = (findings ?? []).filter(f => !ignored.includes(f.fingerprint)).sort((a, b) => SEVERITY[a.severity] - SEVERITY[b.severity])
  const hidden = findings ? findings.length - shown.length : 0
  const parsed = parseRepo(repo)
  const ready = source === 'paste' ? code.trim().length > 0 : source === 'files' ? !!picked?.files.length : !!parsed

  const run = async () => {
    const ctl = new AbortController()
    stop.current = ctl
    const { write } = term
    term.clear()
    setFindings(null)
    setError(null)
    setExit(null)
    setRunning(true)
    const flag = `--mode ${mode}${redactTerms.length ? ` --terms ${redactTerms.length}` : ''}`
    try {
      let files: SourceFile[]
      if (source === 'paste') {
        setCommand(`thrue scan ${flag} <pasted>`)
        files = [{ path: '', code }]
      } else if (source === 'files') {
        setCommand(`thrue scan ${flag} ./${picked?.files[0]?.path.split('/')[0] ?? 'files'}`)
        files = picked?.files ?? []
        for (const s of picked?.skipped.slice(0, 20) ?? [])
          write({ text: '  skip ', tone: 'muted' }, s.path, { text: `  ${s.why}`, tone: 'muted' })
      } else {
        if (!parsed) throw new Error('Write the repository as owner/name or a github.com link.')
        const slug = `${parsed.owner}/${parsed.name}${parsed.ref ? `@${parsed.ref}` : ''}`
        setCommand(`thrue scan ${flag} github:${slug}`)
        write({ text: '→ ', tone: 'info' }, 'Connecting to ', { text: `github.com/${parsed.owner}/${parsed.name}`, tone: 'strong' })
        const r = await readRepo(parsed, token, s => write({ text: '  ', tone: 'muted' }, { text: s, tone: 'muted' }), ctl.signal)
        write({ text: '✓ ', tone: 'ok' }, `${r.ref} @ ${r.sha.slice(0, 7)}: `, {
          text: `${r.files.length} of ${r.total} files to scan`,
          tone: 'strong',
        })
        for (const s of r.skipped.slice(0, 20)) write({ text: '  skip ', tone: 'muted' }, s.path, { text: `  ${s.why}`, tone: 'muted' })
        if (r.skipped.length > 20) write({ text: `  … ${r.skipped.length - 20} more left out`, tone: 'muted' })
        files = r.files
      }
      if (!files.length) throw new Error('There is nothing to scan.')
      const groups = source === 'paste' ? [files] : batches(files)
      write('')
      write(
        { text: ' RUN ', tone: 'strong' },
        {
          text: `${files.length} ${files.length === 1 ? 'file' : 'files'}, ${kib(sizeOf(files))}, ${groups.length} ${groups.length === 1 ? 'call' : 'calls'} to the enclave`,
          tone: 'muted',
        },
      )
      const all: Finding[] = []
      let rules = ''
      for (const [i, group] of groups.entries()) {
        if (ctl.signal.aborted) throw new DOMException('stopped', 'AbortError')
        const t = performance.now()
        const r = source === 'paste' ? await scan(call, code, { mode, redactTerms }) : await scan(call, group, { mode, redactTerms })
        rules = r.scanned_rules_version
        const ms = Math.round(performance.now() - t)
        all.push(...r.findings)
        setFindings([...all])
        const byPath = new Map<string, Finding[]>()
        for (const f of r.findings) byPath.set(f.path ?? '', [...(byPath.get(f.path ?? '') ?? []), f])
        if (source === 'paste') {
          write(r.findings.length ? { text: ' ✗ ', tone: 'bad' } : { text: ' ✓ ', tone: 'ok' }, 'pasted code ', {
            text: `(${r.findings.length} findings) ${ms}ms`,
            tone: 'muted',
          })
        } else {
          for (const f of group) {
            const hit = byPath.get(f.path) ?? []
            if (hit.length)
              write({ text: ' ✗ ', tone: 'bad' }, f.path, {
                text: ` (${hit.length} ${hit.length === 1 ? 'finding' : 'findings'})`,
                tone: 'bad',
              })
          }
          const clean = group.filter(f => !byPath.has(f.path)).length
          write(
            { text: ' ✓ ', tone: 'ok' },
            { text: `call ${i + 1}/${groups.length}: ${clean} of ${group.length} files clean`, tone: 'muted' },
            { text: ` ${ms}ms`, tone: ms > 1500 ? 'warn' : 'muted' },
          )
        }
        for (const f of r.findings.slice(0, 30))
          write(
            { text: `   ${f.severity === 'critical' ? '●' : f.severity === 'high' ? '▲' : '·'} `, tone: TONE[f.severity] },
            { text: `${f.path ? `${f.path}:` : 'line '}${f.line} `, tone: 'muted' },
            { text: label(f.type), tone: TONE[f.severity] },
          )
        if (r.truncated) write({ text: '   only the first findings of this call came back', tone: 'warn' })
      }
      const crit = all.filter(f => f.severity === 'critical').length
      write('')
      write(
        { text: '  Findings ', tone: 'muted' },
        all.length ? { text: `${all.length}`, tone: crit ? 'bad' : 'warn' } : { text: 'none', tone: 'ok' },
        { text: crit ? `  (${crit} critical)` : '', tone: 'bad' },
      )
      write({ text: '     Rules ', tone: 'muted' }, rules, { text: '  · the code was not stored and not sent to a model', tone: 'muted' })
      write({
        text: '  Not flagged on purpose: addresses at example or test domains, wallet addresses, amounts, and payment calls that send an exact amount.',
        tone: 'muted',
      })
      setExit(all.length ? 1 : 0)
      if (!all.length) toast.ok('No known pattern found', `${files.length} ${files.length === 1 ? 'file' : 'files'} scanned`)
    } catch (e) {
      const stopped = e instanceof DOMException && e.name === 'AbortError'
      const msg = stopped ? 'Stopped.' : errorText(e)
      write({ text: stopped ? ' ■ ' : ' ERR ', tone: 'bad' }, msg)
      setExit(stopped ? 130 : 2)
      if (!stopped) setError(msg)
    } finally {
      setRunning(false)
      stop.current = null
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void run()
  }

  return (
    <>
      <PageHeader
        label="Protect"
        title="Check code before you share it"
        actions={
          <Link href="/docs/scan-your-project" className="font-mono text-xs text-primary underline-offset-4 hover:underline">
            From your terminal: thrue-scan --enclave →
          </Link>
        }
      >
        Finds leaked secrets, personal data and risky payment code. The code is read in your browser, checked in the enclave, not stored and
        not sent to a model.
      </PageHeader>
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Card title="What to scan">
          <form onSubmit={submit} className="grid gap-5">
            <div className="inline-flex w-fit rounded-lg border bg-muted/40 p-0.5" role="tablist" aria-label="Source">
              {SOURCES.map(({ value, label: name, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={source === value}
                  onClick={() => setSource(value)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-[background-color,color,box-shadow] duration-150',
                    source === value ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Icon className="size-4" /> {name}
                </button>
              ))}
            </div>
            <div key={source} className="animate-in fade-in-0 slide-in-from-bottom-1 duration-200">
              {source === 'paste' ? (
                <Field label="Code" htmlFor="code" hint="Up to 32 KiB.">
                  <TextArea
                    id="code"
                    rows={12}
                    spellCheck={false}
                    readOnly={preview}
                    className="font-mono text-xs"
                    value={code}
                    onChange={e => setCode(e.target.value)}
                  />
                </Field>
              ) : source === 'files' ? (
                <FilesPicker loaded={picked} onLoaded={setPicked} disabled={preview} />
              ) : (
                <div className="grid gap-4">
                  <Field
                    label="Repository"
                    htmlFor="repo"
                    hint="A GitHub link or owner/name. Add /tree/<branch> for a branch other than the default."
                  >
                    <TextInput
                      id="repo"
                      readOnly={preview}
                      value={repo}
                      onChange={e => setRepo(e.target.value)}
                      placeholder="github.com/acme/payments-api"
                      spellCheck={false}
                    />
                  </Field>
                  <Field
                    label="Access token (only for a private repository)"
                    htmlFor="gh-token"
                    hint="A fine-grained token with read access to contents. It goes only to api.github.com from this page and is forgotten when you leave."
                  >
                    <TextInput
                      id="gh-token"
                      type="password"
                      autoComplete="off"
                      readOnly={preview}
                      value={token}
                      onChange={e => setToken(e.target.value)}
                      placeholder="github_pat_…"
                    />
                  </Field>
                  {repo && !parsed && <p className="text-xs text-bad-foreground">Write it as owner/name or github.com/owner/name.</p>}
                </div>
              )}
            </div>
            <Options label="Look for" value={mode} options={MODES} onChange={setMode} disabled={preview} />
            <Field label="Also report" htmlFor="scan-terms" hint="Names or other values to look for, separated by commas.">
              <TextInput id="scan-terms" readOnly={preview} value={terms} onChange={e => setTerms(e.target.value)} />
            </Field>
            <div className="flex items-center gap-2">
              <Submit pending={running} disabled={!ready} icon={<RadarIcon />}>
                Scan
              </Submit>
              {running && source !== 'paste' && (
                <Button type="button" variant="outline" className="animate-in fade-in-0" onClick={() => stop.current?.abort()}>
                  <SquareIcon /> Stop
                </Button>
              )}
            </div>
          </form>
        </Card>
        <div className="grid gap-6">
          <Terminal
            lines={term.lines}
            command={command}
            running={running}
            exitCode={exit}
            onClear={term.clear}
            height={300}
            empty="Pick what to scan and press Scan."
          />
          <Card title={findings ? `${shown.length} ${shown.length === 1 ? 'finding' : 'findings'}` : 'Findings'}>
            {ignored.length > 0 && (
              <p className="mb-4 text-xs text-muted-foreground">
                {hidden > 0
                  ? `${hidden} ${hidden === 1 ? 'finding is' : 'findings are'} hidden because you marked ${hidden === 1 ? 'it' : 'them'} as not a problem. `
                  : `${ignored.length} marked as not a problem. `}
                <button type="button" className="text-primary underline underline-offset-4" onClick={forget}>
                  Show them again
                </button>
              </p>
            )}
            {error && (
              <Banner tone="bad" role="alert" className="mb-4">
                {error}
              </Banner>
            )}
            {shown.length ? (
              <ol>
                {shown.map(f => (
                  <FindingRow key={`${f.path ?? ''}-${f.fingerprint}`} f={f} onIgnore={() => ignore(f.fingerprint)} />
                ))}
              </ol>
            ) : (
              <Empty title={findings && !running ? 'No known pattern found' : running ? 'Scanning in the enclave…' : 'No scan yet'}>
                {findings && !running && 'This does not prove that the code is safe.'}
              </Empty>
            )}
          </Card>
        </div>
      </div>
    </>
  )
}
