/**
 * Passes a browser's T3N traffic to the node, which refuses other web origins. The body is already encrypted for the
 * enclave, so this server cannot read it, and it never logs or stores a request.
 */
const ROUTES: Record<string, readonly string[]> = {
  GET: ['status', 'api/trust-manifest', 'api/contracts/current'],
  POST: ['api/rpc', 'api/logout'],
}
const MAX_BODY = 512 * 1024
const REQUEST_HEADERS = ['content-type', 'accept', 'session-id']
const RESPONSE_HEADERS = ['content-type', 'session-id']
/** Keeps a session on the node that opened it. No other cookie of ours is passed on. */
const AFFINITY = 'GCLB'

const refuse = (status: number, error: string) => Response.json({ error }, { status, headers: { 'cache-control': 'no-store' } })

export type RelayOptions = { nodeUrl: string; fetch?: typeof fetch; timeoutMs?: number }

export async function relay(request: Request, path: string, { nodeUrl, fetch: send = fetch, timeoutMs = 90_000 }: RelayOptions) {
  if (!ROUTES[request.method]?.includes(path)) return refuse(404, 'not_found')
  const site = request.headers.get('sec-fetch-site')
  if (site && site !== 'same-origin') return refuse(403, 'cross_origin')

  let body: Uint8Array<ArrayBuffer> | undefined
  if (request.method === 'POST') {
    const read = await readLimited(request)
    if (!read) return refuse(413, 'too_large')
    body = read
  }
  const headers = new Headers()
  for (const h of REQUEST_HEADERS) {
    const v = request.headers.get(h)
    if (v) headers.set(h, v)
  }
  const cookie = new RegExp(`(?:^|;\\s*)${AFFINITY}=([^;]*)`).exec(request.headers.get('cookie') ?? '')
  if (cookie) headers.set('cookie', `${AFFINITY}=${cookie[1]}`)

  const url = new URL(path, `${nodeUrl.replace(/\/+$/, '')}/`)
  url.search = new URL(request.url).search
  let answer: Response
  try {
    answer = await send(url, { method: request.method, headers, body, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) })
  } catch {
    return refuse(502, 'node_unreachable')
  }
  const out = new Headers({ 'cache-control': 'no-store' })
  for (const h of RESPONSE_HEADERS) {
    const v = answer.headers.get(h)
    if (v) out.set(h, v)
  }
  const affinity = answer.headers.getSetCookie().find(c => c.startsWith(`${AFFINITY}=`))
  if (affinity) out.set('set-cookie', `${affinity.split(';')[0]}; Path=/api/t3n; HttpOnly; SameSite=Strict`)
  return new Response(answer.body, { status: answer.status, headers: out })
}

async function readLimited(request: Request): Promise<Uint8Array<ArrayBuffer> | null> {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return null
  const chunks: Uint8Array[] = []
  let size = 0
  const reader = request.body?.getReader()
  while (reader) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > MAX_BODY) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const all = new Uint8Array(size)
  let at = 0
  for (const c of chunks) {
    all.set(c, at)
    at += c.length
  }
  return all
}
