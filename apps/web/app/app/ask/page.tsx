'use client'
import { ask, type Preset } from '@thrue/ai-guard/gateway'
import { SendIcon } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Counts } from '@/components/audit-table'
import { Field, Options, Submit, TextArea, TextInput, useAction } from '@/components/form'
import { ModelPicker } from '@/components/model-picker'
import { Banner, Card, Empty, PageHeader } from '@/components/pieces'
import { useSession } from '@/components/session'
import { SAMPLE } from '@/lib/preview'
import { explain } from '@/lib/text'

const PRESETS: { value: Preset; title: string; body: string }[] = [
  { value: 'payroll', title: 'Payroll', body: 'Strictest: every larger number is hidden' },
  { value: 'invoice', title: 'Invoice', body: 'Hides amounts, accounts and contacts' },
  { value: 'code-review', title: 'Code review', body: 'Hides secrets, keeps amounts' },
]

const splitTerms = (s: string) =>
  s
    .split(',')
    .map(t => t.trim())
    .filter(Boolean)

export default function AskPage() {
  const { call, preview, model } = useSession()
  const [instruction, setInstruction] = useState(preview ? SAMPLE.instruction : '')
  const [input, setInput] = useState(preview ? SAMPLE.input : '')
  const [terms, setTerms] = useState(preview ? SAMPLE.terms : '')
  const [preset, setPreset] = useState<Preset>(preview ? 'invoice' : 'payroll')
  const { pending, data, error, start } = useAction(async () => {
    // the button is off then too; falling back to the built-in model would send the text to someone the user did not choose
    if (model && !model.apiKey) throw new Error('Connect your provider first, or choose the built-in model.')
    const provider = model?.apiKey ? { ...model, apiKey: model.apiKey } : undefined
    return ask(call, { instruction, input, preset, provider, redactTerms: splitTerms(terms) })
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void start()
  }
  return (
    <>
      <PageHeader label="ai-guard" title="Ask a model, keep the values">
        The enclave replaces sensitive values, asks the model, then puts the values back into the answer.
      </PageHeader>
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <div className="grid gap-6">
          <ModelPicker />
          <Card title="Your text">
            <form onSubmit={submit} className="grid gap-5">
              <Options label="Kind of text" value={preset} options={PRESETS} onChange={setPreset} disabled={preview} />
              <Field label="Task" htmlFor="instruction">
                <TextInput
                  id="instruction"
                  required
                  maxLength={4000}
                  readOnly={preview}
                  value={instruction}
                  onChange={e => setInstruction(e.target.value)}
                  placeholder="Summarise this e-mail"
                />
              </Field>
              <Field label="Text or code" htmlFor="input" hint="Up to 32 KiB.">
                <TextArea id="input" required rows={9} readOnly={preview} value={input} onChange={e => setInput(e.target.value)} />
              </Field>
              <Field
                label="Also hide"
                htmlFor="terms"
                hint="Names of people and companies are not recognised on their own. List them here, separated by commas."
              >
                <TextInput id="terms" readOnly={preview} value={terms} onChange={e => setTerms(e.target.value)} />
              </Field>
              <Submit pending={pending} disabled={!!model && !model.apiKey} icon={<SendIcon />} className="justify-self-start">
                Ask
              </Submit>
              {model && !model.apiKey && (
                <p className="text-xs text-muted-foreground">Connect your provider above first, or choose the built-in model.</p>
              )}
            </form>
          </Card>
        </div>
        <Card title="Answer">
          {error ? (
            <Banner tone="bad" role="alert">
              {error}
            </Banner>
          ) : data ? (
            <div className="grid gap-5">
              {data.status === 'ok' ? (
                <p className="text-sm leading-relaxed whitespace-pre-wrap">{data.answer}</p>
              ) : (
                <Banner tone="bad" role="alert">
                  {explain(data.code)}
                </Banner>
              )}
              {data.status === 'ok' && data.truncated && <Banner tone="warn">The answer was cut off at the length limit.</Banner>}
              {data.status === 'ok' && data.unresolved_placeholders + data.withheld_placeholders > 0 && (
                <Banner tone="warn">
                  Some placeholders were not turned back into values, because the model changed them or put them in a link.
                </Banner>
              )}
              <div className="grid gap-2 border-t pt-4">
                <p className="text-xs text-muted-foreground">Hidden from the model</p>
                <Counts counts={data.redactions} />
                <p className="font-mono text-[11px] break-all text-muted-foreground">Audit {data.audit_ref}</p>
              </div>
            </div>
          ) : (
            <Empty title={pending ? 'Working in the enclave…' : 'No answer yet'}>
              {pending
                ? 'This can take up to 30 seconds.'
                : 'Detection is a safeguard, not a guarantee. Read your text before you send it.'}
            </Empty>
          )}
        </Card>
      </div>
    </>
  )
}
