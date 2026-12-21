import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ask, parseEndpoint } from '../src/gateway.ts'

test('endpoints: what people paste becomes a base URL, the rest is refused', () => {
  const good: Record<string, [string, string]> = {
    'https://api.openai.com/v1': ['https://api.openai.com/v1', 'api.openai.com'],
    ' https://API.OpenAI.com/v1/ ': ['https://api.openai.com/v1', 'api.openai.com'],
    'https://openrouter.ai/api/v1/chat/completions': ['https://openrouter.ai/api/v1', 'openrouter.ai'],
    'https://llm.example': ['https://llm.example', 'llm.example'],
  }
  for (const [text, [baseUrl, host]] of Object.entries(good)) assert.deepEqual(parseEndpoint(text), { baseUrl, host })
  for (const bad of [
    '',
    'api.openai.com/v1',
    'http://api.openai.com/v1',
    'https://localhost/v1',
    'https://127.0.0.1/v1',
    'https://api.openai.com:8443/v1',
    'https://me:pw@evil.example/v1',
    'https://evil.example/v1?a=b',
    'https://evil.example/../v1',
    'https://evil.example//v1',
    `https://evil.example/${'a'.repeat(200)}`,
  ])
    assert.equal(parseEndpoint(bad), null, bad)
})

test('the provider is only sent when the user has one', async () => {
  const sent: Record<string, unknown>[] = []
  const call = (async (_fn: string, input: Record<string, unknown>) => void sent.push(input)) as never
  await ask(call, { instruction: 'a', input: 'b' })
  await ask(call, { instruction: 'a', input: 'b', provider: { baseUrl: 'https://api.openai.com/v1', apiKey: 'k', model: 'm' } })
  assert.equal('provider' in sent[0]!, false)
  assert.deepEqual(sent[1]!.provider, { base_url: 'https://api.openai.com/v1', api_key: 'k', model: 'm' })
})
