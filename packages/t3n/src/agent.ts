// Calls the gateway as an organisation agent, with its API key. This uses T3N's stateless client only: no WebAssembly
// and no session, so it runs in Node, in a browser and in a Cloudflare Worker. The input goes to the node over TLS; it
// is not sealed to the enclave as a signed-in user's call is.
import { ContractVersionNotCurrentError, invoke, NODE_URLS } from '@terminal3/t3n-client'
import { type Call, GatewayError, type RetryOptions, retryRateLimited, toGatewayError } from './call.ts'
import { contractName, type GatewayFunction } from './names.ts'

export type AgentOptions = {
  /** The agent's API key (`t3n_key_…`). */
  apiKey: string
  /** The tenant that runs the gateway. */
  tenantDid: string
  /**
   * The T3N user the agent acts for, who must have allowed the agent. Leave it out for the agent's own calls, such as the
   * operator's server acting for a sponsored user with `for_user`.
   */
  ownerDid?: string
  /** The node's base URL; testnet by default. */
  baseUrl?: string
  fetch?: typeof fetch
  retry?: RetryOptions
  /** How long one call may take. A model call can take most of a minute; T3N's own default is 30 s. */
  timeoutMs?: number
}

/** The version a call must name, from the node's public registry. */
export async function currentVersion(baseUrl: string, contract: string, send: typeof fetch = fetch): Promise<string> {
  const res = await send(`${baseUrl}/api/contracts/current?name=${encodeURIComponent(contract)}`, { signal: AbortSignal.timeout(15_000) })
  if (res.status === 404) throw new GatewayError('contract_not_registered', `${contract} is not registered on this node`)
  if (!res.ok) throw new GatewayError('unavailable', `The contract registry answered HTTP ${res.status}`)
  const version = ((await res.json()) as { current_version?: unknown }).current_version
  if (typeof version !== 'string' || !version) throw new GatewayError('unavailable', 'The contract registry gave no version')
  return version
}

/** A `Call` for an agent acting for `ownerDid`, or as itself. */
export function agentCall({
  apiKey,
  tenantDid,
  ownerDid,
  baseUrl = NODE_URLS.testnet,
  fetch: send,
  retry,
  timeoutMs = 80_000,
}: AgentOptions): Call {
  const contract_id = contractName(tenantDid)
  const extra = send ? { fetch: send } : {}
  let version: string | undefined
  // the same public lookup the SDK's withContractVersion uses; describe.contract is not open to an agent's key
  const current = async (fresh: boolean) => {
    if (fresh || !version) version = await currentVersion(baseUrl, contract_id, send)
    return version
  }
  const once = async <T>(function_name: GatewayFunction, input: Record<string, unknown>, fresh: boolean): Promise<T> => {
    const contract_version = await current(fresh)
    return invoke<T>({
      baseUrl,
      apiKey,
      timeoutMs,
      ...extra,
      request: { contract_id, contract_version, function_name, ...(ownerDid ? { pii_did: ownerDid } : {}), input },
    })
  }
  return <T>(fn: GatewayFunction, input: Record<string, unknown>) =>
    retryRateLimited(async () => {
      try {
        try {
          return await once<T>(fn, input, false)
        } catch (e) {
          // a new version was registered since the last call: look it up once and send again
          if (!(e instanceof ContractVersionNotCurrentError)) throw e
          return await once<T>(fn, input, true)
        }
      } catch (e) {
        throw toGatewayError(e)
      }
    }, retry)
}
