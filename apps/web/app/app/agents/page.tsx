'use client'
import { parseEndpoint } from '@thrue/ai-guard/gateway'
import { AGENT_FUNCTIONS, type AgentFunction, LLM_HOST } from '@thrue/t3n/names'
import { BotIcon, Trash2Icon } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Field, field, Submit, TextInput, useAction, useLoad } from '@/components/form'
import { Banner, Card, Empty, PageHeader } from '@/components/pieces'
import { useSession } from '@/components/session'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { formatTime } from '@/lib/text'
import { cn } from '@/lib/utils'

const CAN: Record<AgentFunction, { title: string; body: string }> = {
  'guard-action': { title: 'Request payments', body: 'Your policy decides. Large ones still wait for you.' },
  scan: { title: 'Scan code', body: 'Checks code for secrets and risky patterns.' },
  'safe-llm-call': { title: 'Ask a model', body: 'Sends redacted text to the model.' },
  'safe-chat': { title: 'Chat with a model', body: 'A conversation, redacted turn by turn.' },
  'run-due': { title: 'Run scheduled payments', body: 'Asks for what is due. Your policy decides each run; it cannot change schedules.' },
}
const nameOf = (fn: string) => (fn === '*' ? 'Everything' : (CAN[fn as AgentFunction]?.title ?? fn))

export default function AgentsPage() {
  const { agents, preview, did, sponsored } = useSession()
  const { data, error, reload } = useLoad(agents.list)
  const [agent, setAgent] = useState('')
  const [functions, setFunctions] = useState<AgentFunction[]>(['guard-action'])
  const [days, setDays] = useState(30)
  const [endpoint, setEndpoint] = useState('')
  const asks = functions.includes('safe-llm-call') || functions.includes('safe-chat')
  const allow = useAction(async () => {
    if (!functions.length) throw new Error('Choose at least one thing the agent may do.')
    if (agent.trim() === did) throw new Error('This is your own DID. Enter the DID of the agent.')
    const own = asks && endpoint.trim() ? parseEndpoint(endpoint) : undefined
    if (own === null) throw new Error('Enter the model endpoint as an address such as https://api.example.com/v1.')
    await agents.allow(agent.trim(), functions, { days, hosts: own ? [own.host] : [] })
    setAgent('')
    await reload()
  })
  const revoke = useAction(async (target: string) => {
    await agents.revoke(target)
    await reload()
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void allow.start()
  }
  const toggle = (fn: AgentFunction) => setFunctions(fs => (fs.includes(fn) ? fs.filter(f => f !== fn) : [...fs, fn]))
  const problem = error ?? revoke.error
  return (
    <>
      <PageHeader label="Account" title="Agents that act for you">
        An agent can only do what you allow here. It can never approve a payment, change your policy or read your history.
      </PageHeader>
      {sponsored && (
        <Banner tone="info">
          You signed in to Thrue-Term, which acts for you without a T3N account of your own. To let another agent act for you, sign in with
          a T3N wallet instead.
        </Banner>
      )}
      {problem && (
        <Banner tone="bad" role="alert">
          {problem}
        </Banner>
      )}
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Card title="Allowed agents">
          {data?.length ? (
            <ul className="grid gap-4">
              {data.map(a => (
                <li key={a.did} className="grid gap-3 rounded-lg border p-4">
                  <p className="font-mono text-xs break-all">{a.did}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {a.functions.map(f => (
                      <Badge key={f} tone="info">
                        {nameOf(f)}
                      </Badge>
                    ))}
                  </div>
                  {a.hosts.some(h => h !== LLM_HOST) && (
                    <p className="text-xs break-all text-muted-foreground">
                      May also reach {a.hosts.filter(h => h !== LLM_HOST).join(', ')}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-muted-foreground">
                      {a.expires_at
                        ? `${a.expires_at * 1000 < Date.now() ? 'Ended' : 'Ends'} ${formatTime(a.expires_at)} UTC`
                        : 'Ends when T3N expires it'}
                    </p>
                    <Button size="sm" variant="outline" disabled={preview || revoke.pending} onClick={() => revoke.start(a.did)}>
                      <Trash2Icon /> Remove access
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title={data ? 'No agent has access' : error ? 'Could not be loaded' : 'Loading…'} />
          )}
        </Card>
        <Card title="Allow an agent" description="For an agent that already has access, this replaces what it may do.">
          <form onSubmit={submit} className="grid gap-5">
            <Field label="Agent DID" htmlFor="agent" hint="You get it when you create the agent in your Terminal 3 organisation.">
              <TextInput
                id="agent"
                required
                pattern="\s*did:t3n:[0-9a-f]{40}\s*"
                title="did:t3n: followed by 40 characters (0-9, a-f)"
                placeholder="did:t3n:…"
                className="font-mono text-xs"
                readOnly={preview}
                value={agent}
                onChange={e => setAgent(e.target.value)}
              />
            </Field>
            <fieldset disabled={preview} className="grid gap-3">
              <legend className="mb-2 text-sm font-medium">It may</legend>
              {[...AGENT_FUNCTIONS].reverse().map(fn => (
                <label key={fn} className="flex items-start gap-3 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 accent-primary"
                    checked={functions.includes(fn)}
                    onChange={() => toggle(fn)}
                  />
                  <span>
                    <span className="block">{CAN[fn].title}</span>
                    <span className="text-xs text-muted-foreground">{CAN[fn].body}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {asks && (
              <Field
                label="Own model endpoint (optional)"
                htmlFor="agent-endpoint"
                hint="Only if the agent brings its own provider and key. The built-in model is always allowed."
              >
                <TextInput
                  id="agent-endpoint"
                  inputMode="url"
                  placeholder="https://api.example.com/v1"
                  className="font-mono text-xs"
                  readOnly={preview}
                  value={endpoint}
                  onChange={e => setEndpoint(e.target.value)}
                />
              </Field>
            )}
            <Field label="For" htmlFor="days">
              <select
                id="days"
                className={cn(field, 'h-9 max-w-40')}
                disabled={preview}
                value={days}
                onChange={e => setDays(Number(e.target.value))}
              >
                <option value={1}>1 day</option>
                <option value={7}>7 days</option>
                <option value={30}>30 days</option>
                <option value={90}>90 days</option>
              </select>
            </Field>
            <Submit pending={allow.pending} disabled={preview} icon={<BotIcon />} className="justify-self-start">
              Allow
            </Submit>
            {allow.error && (
              <Banner tone="bad" role="alert">
                {allow.error}
              </Banner>
            )}
          </form>
        </Card>
      </div>
      <Card title="Good to know">
        <ul className="grid max-w-2xl list-disc gap-2 pl-5 text-sm leading-relaxed text-muted-foreground">
          <li>The agent pays its calls from its own T3N credits, and a new agent starts with none.</li>
          <li>
            To act for you, it names your DID in each call: <span className="font-mono text-xs break-all">{did}</span>
          </li>
          <li>What it does shows up in your history, marked “Agent”.</li>
        </ul>
      </Card>
    </>
  )
}
