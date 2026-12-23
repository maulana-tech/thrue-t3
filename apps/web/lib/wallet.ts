// The browser wallet (MetaMask and the like) paying USDC on Base Sepolia. Thrue never holds the money: the wallet sends
// it straight to the recipient, and the enclave reads the transfer from the chain afterwards.

type Ethereum = { request: (a: { method: string; params?: unknown[] }) => Promise<unknown> }

export const browserWallet = () => (typeof window === 'undefined' ? undefined : (window as unknown as { ethereum?: Ethereum }).ethereum)

export const BASE_SEPOLIA = {
  chainId: '0x14a34',
  chainName: 'Base Sepolia',
  rpcUrls: ['https://sepolia.base.org'],
  blockExplorerUrls: ['https://sepolia.basescan.org'],
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
}
export const USDC = '0x036cbd53842c5426634e7929541ec2318f3dcf7e'
export const EXPLORER_TX = 'https://sepolia.basescan.org/tx/'
export const isAddress = (a: string) => /^0x[0-9a-fA-F]{40}$/.test(a)
export const isTx = (t: string) => /^0x[0-9a-fA-F]{64}$/.test(t)

/** The ERC-20 `transfer(to, amount)` call. `units` is in the token's smallest unit. */
export function transferData(to: string, units: bigint): string {
  const word = (hex: string) => hex.padStart(64, '0')
  return `0xa9059cbb${word(to.slice(2).toLowerCase())}${word(units.toString(16))}`
}

/** amount_minor (two decimals) to the token's smallest unit. */
export const toUnits = (minor: number, decimals = 6) => BigInt(minor) * 10n ** BigInt(decimals - 2)

export const NO_ANSWER = 'Your wallet did not answer. Open it to see if a request is waiting, or pay from it yourself and paste the hash.'

/** One wallet request that gives up after `ms`, or when `signal` aborts: a wallet that never shows its prompt must not
 * leave the page waiting for ever. The request may still show up in the wallet later; nothing is sent without a click there. */
function ask(eth: Ethereum, args: { method: string; params?: unknown[] }, ms: number, signal?: AbortSignal): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const stop = (e: Error) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', aborted)
      reject(e)
    }
    const aborted = () => stop(new Error('Stopped waiting for the wallet.'))
    const timer = setTimeout(() => stop(new Error(NO_ANSWER)), ms)
    if (signal?.aborted) return aborted()
    signal?.addEventListener('abort', aborted, { once: true })
    eth.request(args).then(
      v => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', aborted)
        resolve(v)
      },
      e => stop(e),
    )
  })
}

export async function connectWallet(signal?: AbortSignal): Promise<string> {
  const eth = browserWallet()
  if (!eth) throw new Error('No wallet in this browser.')
  const [from] = (await ask(eth, { method: 'eth_requestAccounts' }, 90_000, signal)) as string[]
  if (!from) throw new Error('The wallet gave no account.')
  return from
}

/** Sends `minor` USDC to `to` and returns the transaction hash. `onStep` tells the person what the wallet waits for;
 * `signal` stops the wait. */
export async function sendUsdc(
  to: string,
  minor: number,
  onStep: (text: string) => void = () => {},
  token = USDC,
  signal?: AbortSignal,
): Promise<string> {
  const eth = browserWallet()
  if (!eth) throw new Error('No wallet in this browser.')
  try {
    onStep('Connect your wallet…')
    const from = await connectWallet(signal)
    onStep('Switch to Base Sepolia…')
    try {
      await ask(eth, { method: 'wallet_switchEthereumChain', params: [{ chainId: BASE_SEPOLIA.chainId }] }, 90_000, signal)
    } catch (e) {
      if ((e as { code?: number }).code !== 4902) throw e
      await ask(eth, { method: 'wallet_addEthereumChain', params: [BASE_SEPOLIA] }, 90_000, signal)
    }
    onStep('Confirm the payment in your wallet…')
    return (await ask(
      eth,
      { method: 'eth_sendTransaction', params: [{ from, to: token, data: transferData(to, toUnits(minor)) }] },
      180_000,
      signal,
    )) as string
  } catch (e) {
    if ((e as { code?: number }).code === 4001) throw new Error('You cancelled in your wallet.')
    throw e instanceof Error ? e : new Error('The wallet did not send the payment.')
  }
}

/** Asks `check` until the chain shows the transaction: a new one can take a few seconds to appear. */
export async function untilOnChain<T extends { status: string; code?: string }>(check: () => Promise<T>, ms = 120_000): Promise<T> {
  const until = Date.now() + ms
  for (;;) {
    const r = await check()
    if (r.status === 'ok' || r.code !== 'tx_not_found' || Date.now() > until) return r
    await new Promise(res => setTimeout(res, 4000))
  }
}
