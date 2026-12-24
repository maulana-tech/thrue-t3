import { type BoundGrant, fanOutGrant, withContractVersion } from '@terminal3/t3n-sdk'
import { type Call, GatewayError, type RetryOptions, retryRateLimited, toGatewayError } from './call.ts'
import {
  AGENT_FUNCTIONS,
  type AgentFunction,
  CHAIN_FUNCTIONS,
  CHAIN_HOST,
  contractName,
  type GatewayFunction,
  LLM_HOST,
  MODEL_FUNCTIONS,
  PUBLIC_FUNCTIONS,
  tenantHex,
  USER_FUNCTIONS,
} from './names.ts'
import type { Session } from './session.ts'

export { RATE_LIMIT_WAITS_MS, type RetryOptions, retryRateLimited } from './call.ts'

export function gateway(session: Pick<Session, 'client' | 'baseUrl'>, tenantDid: string, retry?: RetryOptions): Call {
  const contract_id = contractName(tenantDid)
  return <T>(function_name: GatewayFunction, input: Record<string, unknown>) =>
    retryRateLimited(
      () =>
        withContractVersion(session.baseUrl, contract_id, contract_version =>
          session.client.executeAndDecode<T>({ contract_id, contract_version, function_name, input }),
        ),
      retry,
    )
}

type RowOptions = { days?: number; hosts?: readonly string[] }

const rows = (grantee: string, tenantDid: string, functions: readonly string[], { days, hosts = [] }: RowOptions = {}): BoundGrant[] =>
  functions.map(
    fn =>
      fanOutGrant<BoundGrant>(
        {
          grantee,
          contract_id: contractName(tenantDid),
          scopes: [],
          // only the function that calls the model may reach the model
          ...(MODEL_FUNCTIONS.includes(fn) ? { allowed_hosts: [...new Set([LLM_HOST, ...hosts])] } : {}),
          ...(CHAIN_FUNCTIONS.includes(fn) ? { allowed_hosts: [CHAIN_HOST] } : {}),
          ...(days ? { window: validity(days) } : {}),
        },
        [fn],
      )[0]!,
  )

function validity(days: number): NonNullable<BoundGrant['window']> {
  const now = Math.floor(Date.now() / 1000)
  return { valid_from_secs: now - 60, valid_until_secs: now + days * 86_400 }
}

/**
 * The user's own functions that leave the enclave: model calls, and payout confirmations, which read the chain.
 * T3N asks a permission only for these. A user's other calls, on their own data, need none, and T3N refuses a
 * permission of more than 20 rows, so naming every function would stop the user from signing in at all.
 */
export const EGRESS_FUNCTIONS: readonly string[] = USER_FUNCTIONS.filter(fn => MODEL_FUNCTIONS.includes(fn) || CHAIN_FUNCTIONS.includes(fn))

/** The user lets the gateway reach the model and the chain for them. Needed once per user; T3N lets it expire after 90 days. */
export const selfGrants = (userDid: string, tenantDid: string, hosts?: readonly string[]) =>
  rows(userDid, tenantDid, EGRESS_FUNCTIONS, { hosts })

/** The user lets an agent ask for payments, scans or answers. Approving and policy changes stay with the user. */
export function agentGrants(
  agentDid: string,
  tenantDid: string,
  functions: readonly AgentFunction[] = ['guard-action'],
  { days = 30, hosts }: RowOptions = {},
) {
  const refused = functions.filter(f => !AGENT_FUNCTIONS.includes(f))
  if (refused.length) throw new Error(`An agent cannot be given: ${refused.join(', ')}`)
  return rows(agentDid, tenantDid, functions, { days, hosts })
}

/**
 * The operator's own server (the sponsor agent): models for its users' calls, the public link functions, and payout
 * and card confirmations, which read the chain. `hosts` are extra model hosts.
 */
export const sponsorGrants = (agentDid: string, tenantDid: string, { days = 89, hosts }: RowOptions = {}) =>
  rows(agentDid, tenantDid, [...MODEL_FUNCTIONS, ...PUBLIC_FUNCTIONS, 'payout-confirm', 'card-confirm'], { days, hosts })

/** `hosts` are the user's own model providers. T3N replaces a function's row, so hosts left out here are no longer allowed. */
export async function allowGateway(session: Session, tenantDid: string, hosts?: readonly string[]): Promise<void> {
  const contract_id = contractName(tenantDid)
  try {
    // an earlier version named every function; T3N keeps those rows and counts them against its 20, so they go first
    const { grants } = await session.client.getMemberDelegation()
    if (grants.some(g => g.grantee === session.did && g.contract_id === contract_id && !EGRESS_FUNCTIONS.includes(g.function)))
      await session.client.removeMemberDelegationGrants([{ grantee: session.did, contract_id }])
    await session.client.updateMemberDelegation(selfGrants(session.did, tenantDid, hosts))
  } catch (e) {
    throw toGatewayError(e)
  }
}

/** Lets the gateway reach the user's own provider. Writes only when the permission does not cover the host yet. */
export async function allowModelHost(session: Session, tenantDid: string, host: string): Promise<void> {
  const contract = contractName(tenantDid)
  let covered: boolean
  try {
    const { grants } = await session.client.getMemberDelegation()
    const now = Date.now() / 1000
    // every function that calls a model must reach the host
    covered = MODEL_FUNCTIONS.every(fn =>
      grants.some(
        g =>
          g.grantee === session.did &&
          g.contract_id === contract &&
          g.function === fn &&
          g.allowed_hosts?.includes(host) &&
          (g.window?.valid_until_secs ?? Number.POSITIVE_INFINITY) > now,
      ),
    )
  } catch (e) {
    throw toGatewayError(e)
  }
  if (!covered) await allowGateway(session, tenantDid, [host])
}

export type AgentAccess = {
  did: string
  functions: string[]
  /** Unix seconds; the earliest one if they differ. Null when T3N's own limit applies. */
  expires_at: number | null
  /** Model providers it may reach. */
  hosts: string[]
}

/** Who else may call this gateway for the user, from the user's whole grant list. */
export function agentsIn(grants: readonly BoundGrant[], userDid: string, tenantDid: string): AgentAccess[] {
  const contract = contractName(tenantDid)
  const agents = new Map<string, AgentAccess>()
  for (const g of grants) {
    if (g.contract_id !== contract || g.grantee === userDid) continue
    const a = agents.get(g.grantee) ?? { did: g.grantee, functions: [], expires_at: null, hosts: [] }
    a.functions.push(g.function)
    a.hosts = [...new Set([...a.hosts, ...(g.allowed_hosts ?? [])])]
    const until = g.window?.valid_until_secs
    if (until) a.expires_at = Math.min(a.expires_at ?? until, until)
    agents.set(g.grantee, a)
  }
  return [...agents.values()]
}

export async function listAgents(session: Session, tenantDid: string): Promise<AgentAccess[]> {
  try {
    return agentsIn((await session.client.getMemberDelegation()).grants, session.did, tenantDid)
  } catch (e) {
    throw toGatewayError(e)
  }
}

/** Takes away everything an agent may do here. Its access to other contracts stays. */
export async function revokeAgent(session: Session, tenantDid: string, agentDid: string): Promise<void> {
  // the user's own permission is stored the same way and must not be removed as if it were an agent's
  if (agentDid === session.did) throw new GatewayError('own_did', 'This is your own DID, not an agent')
  try {
    await session.client.removeMemberDelegationGrants([{ grantee: agentDid, contract_id: contractName(tenantDid) }])
  } catch (e) {
    throw toGatewayError(e)
  }
}

/** Gives the operator's server its grants. Replaces what it had, like `allowAgent`. */
export async function allowSponsor(session: Session, tenantDid: string, agentDid: string, options?: RowOptions): Promise<void> {
  tenantHex(agentDid)
  await revokeAgent(session, tenantDid, agentDid)
  try {
    await session.client.updateMemberDelegation(sponsorGrants(agentDid, tenantDid, options))
  } catch (e) {
    throw toGatewayError(e)
  }
}

/** Gives an agent exactly these functions. T3N merges grants, so the old ones are removed first; a failure leaves less access, not more. */
export async function allowAgent(
  session: Session,
  tenantDid: string,
  agentDid: string,
  functions?: readonly AgentFunction[],
  options?: RowOptions,
): Promise<void> {
  tenantHex(agentDid)
  const grants = agentGrants(agentDid, tenantDid, functions, options)
  await revokeAgent(session, tenantDid, agentDid)
  try {
    await session.client.updateMemberDelegation(grants)
  } catch (e) {
    throw toGatewayError(e)
  }
}
