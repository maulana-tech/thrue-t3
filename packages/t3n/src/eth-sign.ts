/** An EIP-1193 wallet, such as a Privy wallet or `window.ethereum`. */
export type Eip1193 = { request: (r: { method: string; params?: unknown[] }) => Promise<unknown> }

const LIFETIME_MS = 5 * 60_000
const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const fromBase64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0))

/**
 * The sign-in message T3N checks (EIP-4361), in the form the SDK's own handler writes. The SDK's handler only signs with
 * `window.ethereum` or a raw key, so a wallet from a login provider needs this one.
 */
export function signInMessage(address: string, challenge: Uint8Array, { domain, now }: { domain: string; now: Date }): string {
  if (challenge.length !== 32) throw new Error(`The T3N challenge has ${challenge.length} bytes, not 32`)
  return [
    `${domain} wants you to sign in with your Ethereum account:`,
    address.toLowerCase(),
    '',
    '',
    'URI: https://t3n.io',
    'Version: 1',
    'Chain ID: 1',
    `Nonce: 0x${hex(challenge)}`,
    `Issued At: ${now.toISOString()}`,
    `Expiration Time: ${new Date(now.getTime() + LIFETIME_MS).toISOString()}`,
  ].join('\n')
}

/** A T3N `EthSign` handler that asks an EIP-1193 wallet to sign with `personal_sign`. */
export function walletSigner(wallet: Eip1193, address: string, domain = globalThis.location?.host ?? 'localhost') {
  return async (request: Record<string, unknown>): Promise<Uint8Array> => {
    if (typeof request.challenge !== 'string') throw new Error('T3N sent no challenge')
    const message = signInMessage(address, fromBase64(request.challenge), { domain, now: new Date() })
    const payload = `0x${hex(new TextEncoder().encode(message))}`
    const signature = await wallet.request({ method: 'personal_sign', params: [payload, address] })
    if (typeof signature !== 'string' || !/^0x[0-9a-fA-F]{130}$/.test(signature)) throw new Error('The wallet returned no signature')
    const bytes = Uint8Array.from(signature.slice(2).match(/../g)!, b => Number.parseInt(b, 16))
    return new TextEncoder().encode(JSON.stringify({ host_to_guest: 'EthSign', message, signature: base64(bytes) }))
  }
}
