/** The text a wallet signs to sign in to this app's server without Privy. Shared by the browser and the server. */
export const walletMessage = (domain: string, address: string, issued: Date) =>
  `Sign in to Thrue-Term\nDomain: ${domain}\nAddress: ${address.toLowerCase()}\nIssued: ${issued.toISOString()}`

export const WALLET_MESSAGE = /^Sign in to Thrue-Term\nDomain: ([^\n]+)\nAddress: (0x[0-9a-f]{40})\nIssued: ([0-9T:.-]+Z)$/
