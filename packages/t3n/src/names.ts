/** Names shared with `contracts/gateway`. Map tails must match `core.rs`. */
export const CONTRACT_TAIL = 'thrue-gateway'
/** The operator's provider, used when a caller brings none. */
export const LLM_HOST = 'api.featherless.ai'

export const MAPS = {
  secrets: 'tt-secrets',
  config: 'tt-config',
  audit: 'tt-audit',
  events: 'tt-events',
  policies: 'tt-policies',
  decisions: 'tt-decisions',
  decisionIndex: 'tt-decision-index',
  references: 'tt-references',
  spend: 'tt-spend',
  sanctions: 'tt-sanctions',
  schedules: 'tt-schedules',
  links: 'tt-links',
  linkCodes: 'tt-link-codes',
  linkPayments: 'tt-link-payments',
  chainTxs: 'tt-chain-txs',
  payouts: 'tt-payouts',
  terms: 'tt-terms',
  id: 'tt-id',
  idWallets: 'tt-id-wallets',
  idProofs: 'tt-id-proofs',
  idProofIds: 'tt-id-proof-ids',
  docs: 'tt-docs',
  docTexts: 'tt-doc-texts',
  userAgents: 'tt-user-agents',
  cards: 'tt-cards',
  cardSpends: 'tt-card-spends',
  cardSpendIndex: 'tt-card-spend-index',
  cardLedger: 'tt-card-ledger',
} as const

/** Written by the operator, read by the contract. The contract itself may not write them. */
export const OPERATOR_MAPS: readonly string[] = [MAPS.secrets, MAPS.config, MAPS.sanctions]

/** What a user can call for themselves. `stats` is for the operator only. */
export const USER_FUNCTIONS = [
  'safe-llm-call',
  'safe-chat',
  'terms-get',
  'terms-set',
  'doc-list',
  'doc-get',
  'doc-put',
  'doc-delete',
  'scan',
  'policy-get',
  'policy-set',
  'guard-action',
  'resolve-action',
  'decisions',
  'schedule-set',
  'schedule-list',
  'schedule-delete',
  'run-due',
  'link-create',
  'link-list',
  'link-close',
  'link-payments',
  'payout-confirm',
  'payouts',
  'id-get',
  'id-set',
  'id-wallet-add',
  'id-wallet-remove',
  'id-prove',
  'id-proofs',
  'id-revoke',
  'card-get',
  'card-program-set',
  'card-set',
  'card-spend',
  'card-resolve',
  'card-confirm',
  'card-spends',
  'history',
] as const

/** What a user may hand to an agent. The contract refuses the rest on a delegated call. */
export const AGENT_FUNCTIONS = [
  'safe-llm-call',
  'safe-chat',
  'scan',
  'guard-action',
  'run-due',
  'card-spend',
  'card-get',
  'card-spends',
] as const

/** The functions that call a model, and so need the model's host in their grant. */
export const MODEL_FUNCTIONS: readonly string[] = ['safe-llm-call', 'safe-chat']

/** Anyone may call these: a link's code is what its owner shares, and the chain decides what was paid. */
export const PUBLIC_FUNCTIONS = ['link-get', 'link-pay', 'id-verify'] as const

/** The chain the gateway reads transfers from, and the functions that read it. */
export const CHAIN_HOST = 'sepolia.base.org'
export const CHAIN_FUNCTIONS: readonly string[] = ['link-pay', 'payout-confirm', 'card-confirm']

/** What the operator's own server may call for a user who signed in to this app (sponsored). */
export const SPONSORED_FUNCTIONS = USER_FUNCTIONS

export type GatewayFunction = (typeof USER_FUNCTIONS)[number] | (typeof PUBLIC_FUNCTIONS)[number] | 'stats' | 'due-users' | 'user-agent'
export type AgentFunction = (typeof AGENT_FUNCTIONS)[number]

const DID = /^did:t3n:([0-9a-f]{40})$/

export function tenantHex(did: string): string {
  const hex = DID.exec(did)?.[1]
  if (!hex) throw new Error('A DID must look like did:t3n:<40 hex characters>')
  return hex
}

export const contractName = (tenantDid: string) => `z:${tenantHex(tenantDid)}:${CONTRACT_TAIL}`
