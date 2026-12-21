'use client'
import { type Finding, type ScanMode, scan } from '@thrue/sec-guard'
import { RadarIcon } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Field, Options, Submit, TextArea, TextInput, useAction } from '@/components/form'
import { Banner, Card, Empty, PageHeader } from '@/components/pieces'
import { useSession } from '@/components/session'
import { Badge } from '@/components/ui/badge'
import { SAMPLE } from '@/lib/preview'
import { label } from '@/lib/text'

const MODES: { value: ScanMode; title: string; body: string }[] = [
  { value: 'all', title: 'Everything', body: 'All rules' },
  { value: 'secrets', title: 'Secrets', body: 'Keys, tokens, passwords' },
  { value: 'pii', title: 'Personal data', body: 'Contacts, ids, accounts' },
  { value: 'finance', title: 'Money risks', body: 'Risky payment code' },
]
const TONE = { critical: 'bad', high: 'warn', medium: 'info' } as const

function FindingRow({ f }: { f: Finding }) {
  return (
    <li className="grid gap-2 border-b py-4 first:pt-0 last:border-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={TONE[f.severity]}>{label(f.severity)}</Badge>
        <span className="font-mono text-xs text-muted-foreground">Line {f.line}</span>
        <span className="text-sm font-medium">{label(f.type)}</span>
      </div>
      <p className="text-sm text-muted-foreground">{f.message}</p>
      <code className="block overflow-x-auto rounded-md bg-muted px-3 py-2 font-mono text-xs whitespace-pre">{f.redactedExcerpt}</code>
    </li>
  )
}

export default function ScanPage() {
  const { call, preview } = useSession()
  const [code, setCode] = useState(preview ? SAMPLE.code : '')
  const [terms, setTerms] = useState('')
  const [mode, setMode] = useState<ScanMode>('all')
  const redactTerms = terms
    .split(',')
    .map(t => t.trim())
    .filter(Boolean)
  const { pending, data, error, start } = useAction(() => scan(call, code, { mode, redactTerms }))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void start()
  }
  return (
    <>
      <PageHeader label="sec-guard" title="Check code before you share it">
        Finds leaked secrets, personal data and risky payment code. The code is not stored and not sent to a model.
      </PageHeader>
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Card title="Your code">
          <form onSubmit={submit} className="grid gap-5">
            <Options label="Look for" value={mode} options={MODES} onChange={setMode} disabled={preview} />
            <Field label="Code" htmlFor="code" hint="Up to 32 KiB.">
              <TextArea
                id="code"
                required
                rows={14}
                spellCheck={false}
                readOnly={preview}
                className="font-mono text-xs"
                value={code}
                onChange={e => setCode(e.target.value)}
              />
            </Field>
            <Field label="Also report" htmlFor="scan-terms" hint="Names or other values to look for, separated by commas.">
              <TextInput id="scan-terms" readOnly={preview} value={terms} onChange={e => setTerms(e.target.value)} />
            </Field>
            <Submit pending={pending} icon={<RadarIcon />} className="justify-self-start">
              Scan
            </Submit>
          </form>
        </Card>
        <Card title={data ? `${data.findings.length} ${data.findings.length === 1 ? 'finding' : 'findings'}` : 'Findings'}>
          {error ? (
            <Banner tone="bad" role="alert">
              {error}
            </Banner>
          ) : data?.findings.length ? (
            <>
              {data.truncated && (
                <Banner tone="warn" className="mb-4">
                  Only the first {data.findings.length} findings are shown.
                </Banner>
              )}
              <ol>
                {data.findings.map(f => (
                  <FindingRow key={`${f.line}-${f.type}`} f={f} />
                ))}
              </ol>
            </>
          ) : (
            <Empty title={data ? 'No known pattern found' : pending ? 'Scanning in the enclave…' : 'No scan yet'}>
              {data && 'This does not prove that the code is safe.'}
            </Empty>
          )}
        </Card>
      </div>
    </>
  )
}
