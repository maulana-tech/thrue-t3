'use client'
import { CheckIcon, CopyIcon } from 'lucide-react'
import Link from 'next/link'
import { useId, useState } from 'react'
import { ArrowLink, MonoLabel } from '@/components/pieces'

type Line = { text: string; tone?: 'critical' | 'high' | 'dim' | 'ok' }

// The output is the tool's own format, shortened; the values in it are the fake ones from the docs.
const MODES: { key: string; label: string; command: string; copy?: string; note: string; output: Line[] }[] = [
  {
    key: 'local',
    label: 'On your machine',
    command: 'npx thrue-scan',
    note: 'No account, nothing sent anywhere. The same rules run on your machine.',
    output: [
      { text: 'pay.ts:1  CRITICAL  PRIVATE_KEY  Private key', tone: 'critical' },
      { text: '    const PRIVATE_KEY = "[PRIVATE_KEY]"', tone: 'dim' },
      { text: 'pay.ts:3  HIGH  UNBOUNDED_APPROVAL  Unlimited token approval', tone: 'high' },
      { text: '    token.approve(spender, type(uint256).max)', tone: 'dim' },
      { text: '42 files scanned on this machine: 1 critical, 1 high, 0 medium.' },
    ],
  },
  {
    key: 'enclave',
    label: 'In the enclave',
    command: 'T3N_API_KEY=… npx thrue-scan --enclave',
    copy: 'npx thrue-scan --enclave',
    note: 'With your T3N key the scan runs in the enclave, and your history keeps the counts, never the code.',
    output: [
      { text: 'example.js:1  CRITICAL  API_KEY  API key', tone: 'critical' },
      { text: '    const apiKey = "[API_KEY]";', tone: 'dim' },
      { text: '1 files scanned in the T3N enclave: 1 critical, 0 high, 0 medium.' },
      { text: 'Recorded in the history of did:t3n:…. It holds the counts, never the code.', tone: 'ok' },
    ],
  },
  {
    key: 'ci',
    label: 'In CI',
    command: 'npx thrue-scan --changed-since origin/main --sarif thrue-scan.sarif',
    note: 'Only what the branch changes, with a report for GitHub code scanning. Or use the GitHub Action.',
    output: [
      { text: 'config.ts:12  HIGH  SECRET  Value assigned to a secret-looking name', tone: 'high' },
      { text: '    const webhookSecret = "[SECRET]"', tone: 'dim' },
      { text: '6 files scanned on this machine: 0 critical, 1 high, 0 medium.' },
      { text: '$ echo $?', tone: 'dim' },
      { text: '1' },
    ],
  },
]

const TONE = { critical: 'text-[#ff9b8f]', high: 'text-[#ffd48a]', dim: 'text-white/55', ok: 'text-[#9be7b4]' }

export function ScanCli() {
  return (
    <section id="cli" data-tone="dark" className="scroll-mt-20 bg-ink px-4 pt-[14vh] pb-[16vh] md:px-6">
      <div className="grid gap-12 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <MonoLabel className="text-white/90">In your terminal</MonoLabel>
          <h2 data-split className="mt-8 text-[clamp(2.4rem,5vw,6.5rem)] leading-[1] font-normal tracking-[-0.015em]">
            Scan before you push.
          </h2>
          <p data-fade className="mt-6 max-w-[30rem] text-[clamp(1rem,1vw,1.2rem)] leading-[1.35] text-white/90">
            One command finds leaked keys, personal data and risky payment code in your repository, with the value hidden in the output. It
            exits with 1 when it finds something, so it can stop a push or a pull request.
          </p>
          <div data-fade className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
            <ArrowLink href="/docs/scan-your-project">Scan your project</ArrowLink>
            <Link href="https://www.npmjs.com/package/thrue-scan" className="font-mono text-xs text-white/80 underline underline-offset-4">
              thrue-scan on npm
            </Link>
          </div>
        </div>
        <div data-fade className="min-w-0 lg:col-span-7">
          <Terminal />
        </div>
      </div>
    </section>
  )
}

function Terminal() {
  const [active, setActive] = useState(0)
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle')
  const panel = useId()
  const mode = MODES[active]
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(mode.copy ?? mode.command)
      setCopied('copied')
    } catch {
      setCopied('failed')
    }
    setTimeout(() => setCopied('idle'), 1600)
  }
  return (
    <div className="overflow-hidden rounded-[6px] border border-white/15 bg-[#0b1020] shadow-[0_30px_80px_-30px_rgba(0,0,0,0.7)]">
      <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3">
        <span className="flex gap-1.5" aria-hidden>
          <span className="size-2.5 rounded-full bg-white/20" />
          <span className="size-2.5 rounded-full bg-white/20" />
          <span className="size-2.5 rounded-full bg-white/20" />
        </span>
        <div role="tablist" aria-label="Where it runs" className="flex min-w-0 gap-1 overflow-x-auto">
          {MODES.map((m, i) => (
            <button
              key={m.key}
              type="button"
              role="tab"
              aria-selected={i === active}
              aria-controls={panel}
              onClick={() => {
                setActive(i)
                setCopied('idle')
              }}
              className={`shrink-0 rounded-[3px] px-2.5 py-1 font-mono text-[11px] transition-colors ${
                i === active ? 'bg-white/15 text-white' : 'text-white/60 hover:text-white'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>
      <div id={panel} role="tabpanel" className="p-4 md:p-6">
        <div className="flex items-start justify-between gap-3 rounded-[4px] bg-white/[0.06] px-3 py-2.5">
          <code className="min-w-0 font-mono text-[13px] break-words text-white">
            {mode.command.split(' ').map((word, i) => (
              <span key={word} className="whitespace-nowrap">
                {i > 0 ? ' ' : <span className="text-white/45 select-none">$ </span>}
                {word}
              </span>
            ))}
          </code>
          <button
            type="button"
            onClick={copy}
            aria-label="Copy the command"
            className="grid size-7 shrink-0 place-items-center rounded-[3px] text-white/70 transition-colors hover:bg-white/10 hover:text-white"
          >
            {copied === 'copied' ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
          </button>
        </div>
        <span className="sr-only" aria-live="polite">
          {copied === 'copied' ? 'Copied' : copied === 'failed' ? 'Could not copy' : ''}
        </span>
        <pre
          key={mode.key}
          className="mt-4 min-h-[9.5rem] font-mono text-[12px] leading-[1.7] break-words whitespace-pre-wrap animate-in fade-in-0 duration-300"
        >
          {mode.output.map(l => (
            <div key={l.text} className={l.tone ? TONE[l.tone] : 'text-white/85'}>
              {l.text}
            </div>
          ))}
        </pre>
        <p className="mt-4 border-t border-white/10 pt-4 text-sm text-white/70">{mode.note}</p>
      </div>
    </div>
  )
}
