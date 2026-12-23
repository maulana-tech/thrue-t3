import type { Call } from '@thrue/t3n/call'
import { browserWallet, connectWallet } from '@/lib/wallet'

export type Kind = 'business' | 'person'
export type Profile = {
  kind: Kind
  legal_name: string
  country: string
  registration_number?: string
  tax_id?: string
  website?: string
}
export type Wallet = { address: string; proven_at: number }
export type Identity = { version: number; created_at: number; updated_at: number; profile?: Profile; wallets: Wallet[] }

export type Claim =
  | { type: 'kind'; is: Kind }
  | { type: 'country'; in: string[] }
  | { type: 'registered' }
  | { type: 'legal_name'; is: string }
  | { type: 'controls_wallet'; address: string }
  | { type: 'not_sanctioned' }
  | { type: 'known_for_days'; at_least: number }

export type Checked = { claim: Claim; holds: boolean; basis: 'declared' | 'checked' }
export type Proof = {
  id: string
  did: string
  claims: Checked[]
  note?: string
  issued_at: number
  expires_at: number
  revoked_at?: number
  screening_version?: string
}
export type ProofState = 'valid' | 'expired' | 'revoked'

export const getIdentity = (call: Call) => call<{ identity: Identity; did: string; now: number }>('id-get', {})
export const setProfile = (call: Call, baseVersion: number, profile: Profile) =>
  call<{ identity: Identity }>('id-set', { base_version: baseVersion, profile })
export const removeWallet = (call: Call, address: string) => call<{ identity: Identity }>('id-wallet-remove', { address })
export const prove = (call: Call, claims: Claim[], note?: string, days?: number) =>
  call<{ proof: Proof; audit_ref: string }>('id-prove', { claims, ...(note ? { note } : {}), ...(days ? { days } : {}) })
export const listProofs = (call: Call) => call<{ proofs: Proof[]; now: number }>('id-proofs', {})
export const revokeProof = (call: Call, id: string) => call<{ proof: Proof }>('id-revoke', { id })

/** What the wallet signs; the enclave rebuilds the same text, so it must match to the byte. */
export const walletMessage = (address: string, did: string, issuedAt: number) =>
  `Thrue-Term wallet proof\nWallet: ${address.toLowerCase()}\nAccount: ${did}\nIssued: ${issuedAt}`

const utf8Hex = (text: string) => `0x${[...new TextEncoder().encode(text)].map(b => b.toString(16).padStart(2, '0')).join('')}`

/** Asks the browser wallet to sign for this account, then has the enclave check the signature. */
export async function proveWallet(call: Call, did: string, onStep: (text: string) => void = () => {}) {
  const eth = browserWallet()
  if (!eth) throw new Error('No wallet in this browser. Install one such as MetaMask, then try again.')
  onStep('Connecting the wallet…')
  const address = (await connectWallet()).toLowerCase()
  const issuedAt = Math.floor(Date.now() / 1000)
  onStep('Sign the message in your wallet…')
  const signature = (await eth.request({
    method: 'personal_sign',
    params: [utf8Hex(walletMessage(address, did, issuedAt)), address],
  })) as string
  onStep('Checking the signature in the enclave…')
  return call<{ identity: Identity }>('id-wallet-add', { address, issued_at: issuedAt, signature })
}

export const COUNTRIES: Record<string, string> = {
  ID: 'Indonesia',
  SG: 'Singapore',
  MY: 'Malaysia',
  TH: 'Thailand',
  VN: 'Vietnam',
  PH: 'Philippines',
  JP: 'Japan',
  KR: 'South Korea',
  AU: 'Australia',
  IN: 'India',
  AE: 'United Arab Emirates',
  GB: 'United Kingdom',
  DE: 'Germany',
  FR: 'France',
  NL: 'Netherlands',
  US: 'United States',
  CA: 'Canada',
}
export const countryName = (c: string) => COUNTRIES[c] ?? c

/** A claim as a sentence about the subject. */
export function claimText(c: Claim): string {
  switch (c.type) {
    case 'kind':
      return c.is === 'business' ? 'Is a business' : 'Is a person'
    case 'country':
      return c.in.length === 1 ? `Is based in ${countryName(c.in[0] ?? '')}` : `Is based in one of ${c.in.map(countryName).join(', ')}`
    case 'registered':
      return 'Has a company registration number'
    case 'legal_name':
      return `Its legal name is “${c.is}”`
    case 'controls_wallet':
      return `Controls wallet ${c.address.slice(0, 6)}…${c.address.slice(-4)}`
    case 'not_sanctioned':
      return 'None of its wallets is on the sanctions list'
    case 'known_for_days':
      return `Has had this profile for at least ${c.at_least} days`
  }
}
