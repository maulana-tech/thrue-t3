'use client'
import { ask, parseEndpoint } from '@thrue/ai-guard/gateway'
import { CheckIcon, PlugIcon } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Field, field, Options, Submit, TextInput, useAction } from '@/components/form'
import { Banner, Card } from '@/components/pieces'
import { useSession } from '@/components/session'
import { Button } from '@/components/ui/button'
import { explain } from '@/lib/text'
import { cn } from '@/lib/utils'

const PROVIDERS = [
  { name: 'OpenAI', baseUrl: 'https://api.openai.com/v1' },
  { name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1' },
  { name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1' },
  { name: 'Featherless', baseUrl: 'https://api.featherless.ai/v1' },
]
const CHOICES: { value: 'default' | 'own'; title: string; body: string }[] = [
  { value: 'default', title: 'Built in', body: 'Featherless. No key needed' },
  { value: 'own', title: 'My own provider', body: 'Your endpoint, key and model' },
]

/** Which model answers. The key stays in this tab's memory; endpoint and model are remembered in the browser. */
export function ModelPicker() {
  const { call, preview, model, setModel, allowModelHost } = useSession()
  const [endpoint, setEndpoint] = useState(model?.baseUrl ?? '')
  const [name, setName] = useState(model?.model ?? '')
  const [key, setKey] = useState('')
  const connect = useAction(async () => {
    const target = parseEndpoint(endpoint)
    if (!target) throw new Error('Enter an address such as https://api.example.com/v1. It needs https and a public name, without a port.')
    const provider = { baseUrl: target.baseUrl, apiKey: key.trim(), model: name.trim() }
    await allowModelHost(target.host)
    const test = await ask(call, { instruction: 'Reply with the word OK.', input: 'Connection test.', preset: 'code-review', provider })
    if (test.status === 'failed') throw new Error(explain(test.code))
    setModel(provider)
    setKey('')
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void connect.start()
  }
  const known = PROVIDERS.find(p => p.baseUrl === endpoint)
  return (
    <Card title="Model">
      <div className="grid gap-5">
        <Options
          label="Who answers"
          value={model ? 'own' : 'default'}
          options={CHOICES}
          disabled={connect.pending}
          onChange={v => setModel(v === 'own' ? (model ?? { baseUrl: endpoint, model: name }) : null)}
        />
        {model?.apiKey ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-sm font-medium">
                <CheckIcon className="size-4 text-primary" /> Connected
              </p>
              <p className="mt-1 font-mono text-xs break-all text-muted-foreground">
                {parseEndpoint(model.baseUrl)?.host} · {model.model}
              </p>
            </div>
            <Button size="sm" variant="outline" onClick={() => setModel({ baseUrl: model.baseUrl, model: model.model })}>
              Change
            </Button>
          </div>
        ) : (
          model && (
            <form onSubmit={submit} className="grid gap-5" autoComplete="off">
              <Field label="Provider" htmlFor="provider">
                <select
                  id="provider"
                  className={cn(field, 'h-9')}
                  disabled={preview}
                  value={known?.baseUrl ?? ''}
                  onChange={e => setEndpoint(e.target.value)}
                >
                  <option value="">Other</option>
                  {PROVIDERS.map(p => (
                    <option key={p.name} value={p.baseUrl}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                label="Endpoint URL"
                htmlFor="endpoint"
                hint="It has to accept OpenAI's chat format. A model on your own computer cannot be reached."
              >
                <TextInput
                  id="endpoint"
                  required
                  inputMode="url"
                  placeholder="https://api.example.com/v1"
                  className="font-mono text-xs"
                  readOnly={preview}
                  value={endpoint}
                  onChange={e => setEndpoint(e.target.value)}
                />
              </Field>
              <Field label="Model name" htmlFor="model" hint="Exactly as your provider writes it.">
                <TextInput
                  id="model"
                  required
                  maxLength={128}
                  pattern="\s*\S+\s*"
                  title="A name without spaces"
                  className="font-mono text-xs"
                  readOnly={preview}
                  value={name}
                  onChange={e => setName(e.target.value)}
                />
              </Field>
              <Field
                label="API key"
                htmlFor="api-key"
                hint="Goes encrypted to the enclave with each question and from there to your provider. We do not store it, so you enter it again after a reload."
              >
                <TextInput
                  id="api-key"
                  type="password"
                  required
                  maxLength={1024}
                  autoComplete="off"
                  data-1p-ignore
                  data-lpignore="true"
                  className="font-mono text-xs"
                  readOnly={preview}
                  value={key}
                  onChange={e => setKey(e.target.value)}
                />
              </Field>
              <Submit pending={connect.pending} disabled={preview} icon={<PlugIcon />} className="justify-self-start">
                Connect and test
              </Submit>
              <p className="text-xs leading-relaxed text-muted-foreground">
                This allows the gateway to reach that address for your account and sends one short test question.
              </p>
              {connect.error && (
                <Banner tone="bad" role="alert">
                  {connect.error}
                </Banner>
              )}
            </form>
          )
        )}
      </div>
    </Card>
  )
}
