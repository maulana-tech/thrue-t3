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
  sanctioned: 'The counterparty is on the sanctions list.',
  counterparty_not_allowed: 'The counterparty is not on the allowlist.',
  above_limit: 'The amount is above the maximum for one payment.',
  daily_limit: 'The daily maximum would be exceeded.',
  above_approval_threshold: 'The amount needs your approval.',
  duplicate_reference: 'This invoice or payroll period was already cleared or is waiting.',
  within_policy: 'Within the policy.',
  approved_by_owner: 'Approved by you.',
  rejected_by_owner: 'Rejected by you.',
  approval_expired: 'Nobody approved it within 24 hours.',
  policy_changed: 'The policy was changed elsewhere. Reload it before saving.',
  contract_not_registered: 'The gateway contract is not deployed on this network.',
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
