import { GatewayError } from '@thrue/t3n/call'

/** Contract and node codes in plain words. Anything else shows its own message. */
const CODES: Record<string, string> = {
  not_configured: 'The operator has not connected a model yet.',
  egress_not_granted: 'Your account does not allow the gateway to reach the model. Renew the permission on the overview page.',
  insufficient_credit: 'Your T3N account has too little credit. A call needs 10,000 test credits available. See "Getting started".',
  provider_unreachable: 'The model provider could not be reached or did not answer in time. Try again.',
  provider_auth: 'The model provider refused the API key. With your own provider, check the key.',
  provider_no_credit: 'The model provider reports too little credit on the account of this API key.',
  provider_rejected: 'The model provider did not accept the request. With your own provider, check the endpoint and the model name.',
  provider_busy: 'The model is busy. Try again in a minute.',
  provider_error: 'The model gave no usable answer.',
  too_many_values: 'There are too many sensitive values for one call. Split the text.',
  redaction_failed: 'The text could not be redacted safely, so nothing was sent.',
  no_policy: 'There is no policy yet, so every payment is denied.',
  paused: 'Payments are paused in the policy.',
  screening_unavailable: 'No sanctions list is loaded, so every payment is denied.',
  currency_not_allowed: 'The policy has no limit for this currency.',
  sanctioned:
    'The counterparty is on the sanctions list. The testnet list includes 0x1111…1111, the first wallet in the sample, so you can see a refusal.',
  counterparty_not_allowed: 'The counterparty is not on the allowlist.',
  unverified_counterparty: 'The policy pays only wallets their holder proved, and this one is not proven.',
  above_limit: 'The amount is above the maximum for one payment.',
  daily_limit: 'The daily maximum would be exceeded.',
  above_approval_threshold: 'The amount needs your approval.',
  above_counterparty_limit: 'The amount is above the limit you set for this counterparty.',
  above_agent_limit: 'The amount is above what this agent may ask for in one payment.',
  agent_daily_limit: 'This agent would go over its daily maximum.',
  agent_needs_approval: 'Your policy asks you about every agent request.',
  invalid_policy: 'The policy is not valid. Check the limits.',
  too_many: 'You have reached the most schedules allowed (50).',
  not_found: 'It no longer exists. Reload the page.',
  duplicate_reference: 'This invoice or payroll period was already cleared or is waiting.',
  within_policy: 'Within the policy.',
  approved_by_owner: 'Approved by you.',
  rejected_by_owner: 'Rejected by you.',
  approval_expired: 'Nobody approved it within 24 hours.',
  policy_changed: 'The policy was changed elsewhere. Reload it before saving.',
  contract_not_registered: 'The gateway contract is not deployed on this network.',
  no_card_account: 'Set up the card account first. If you just did, wait a moment and try again.',
  over_unallocated: 'The card account does not hold enough free money for this budget. Deposit first, or lower another card’s budget.',
  below_used: 'The budget cannot go below what the card has already held and spent.',
  card_closed: 'The card is closed.',
  card_in_use: 'Pay or void the card’s held spends before closing it.',
  account_in_use: 'Withdraw the card account’s money and settle or void its spends before changing it.',
  not_your_card: 'An agent can spend only on the card given to it.',
  not_open: 'This spend was already decided.',
  not_authorized: 'Only an authorized spend can be paid.',
  request_id_reused: 'This request was already used for another spend. Try again.',
  timeout: 'T3N did not answer in time. The model may be slow right now. Try again.',
  forbidden: 'The user has not allowed this agent to do this.',
  unauthorized: 'T3N did not accept this API key.',
  rate_limited: 'T3N is busy with too many calls this minute. Try again in a minute.',
  too_many_requests: 'You sent many requests this minute. Wait a minute and try again.',
  not_cleared: 'Only an allowed or approved payment can be paid out.',
  not_on_chain: 'Only USDC lines paid to a 0x wallet can be paid on chain.',
  already_paid: 'This line is already paid.',
  tx_already_used: 'This transaction was already recorded.',
  tx_not_found: 'The chain does not show this transaction yet.',
  tx_failed: 'The transaction failed on the chain, so nothing was paid.',
  no_transfer_to_recipient: 'This transaction did not send USDC to this wallet.',
  several_payers: 'This transaction moved money from several accounts.',
  before_decision: 'This transfer was made before the payment was cleared.',
  wrong_amount: 'The amount sent does not match the line.',
  chain_unreachable: 'The chain could not be reached. Try again in a minute.',
  chain_error: 'The chain gave an answer that could not be read. Try again.',
  code_taken: 'That link code is taken. Choose another.',
  too_many_links: 'You have 100 links and invoices. Close or void some first.',
  id_changed: 'Your profile was changed in another tab. Load it again, then save.',
  bad_signature: 'The wallet’s signature does not match. Sign again with the wallet you add.',
  signature_expired: 'The signature is too old. Sign again.',
  wallet_taken: 'Another account proved this wallet. It has to remove it first.',
  too_many_wallets: 'You can prove up to 10 wallets.',
  no_profile: 'Fill in your profile first.',
  claim_does_not_hold: 'A claim you chose is not true for your profile, so no proof was made.',
  too_many_proofs: 'You have 100 proofs. Revoke some first.',
  terms_changed: 'Your words to hide were changed in another tab. Load them again, then save.',
  too_many_terms: 'You can keep up to 200 words to hide.',
  sign_in_failed: 'The sign-in could not be checked. Sign in again.',
  session_expired: 'Your session ended. Sign in again.',
  not_sponsor: 'The gateway does not accept this server as the operator. The operator needs to run pnpm t3n sponsor.',
  not_sponsored: 'This server cannot sign you in by itself.',
  needs_wallet: 'Agents act through your own T3N account. Sign in with a T3N wallet to allow one.',
  host_not_offered: 'This server cannot reach that model provider for you. Ask the operator to add it.',
}

export const explain = (code: string) => CODES[code] ?? code.replaceAll('_', ' ')

export function errorText(e: unknown): string {
  if (e instanceof GatewayError) return CODES[e.code] ?? e.message
  return e instanceof Error && e.message ? e.message : 'Something went wrong.'
}

export const formatTime = (secs: number) =>
  new Date(secs * 1000).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })

export const label = (code: string) => {
  const words = code
    .replaceAll('_', ' ')
    .toLowerCase()
    .replace(/\b(api|iban|jwt|pem|aws)\b/g, w => w.toUpperCase())
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** 49.000000 reads as 49.00, 1.234500 as 1.2345: at least two decimals, no trailing zeros past them. */
export const tidy = (amount: string) => amount.replace(/(\.\d\d\d*?)0+$/, '$1')
