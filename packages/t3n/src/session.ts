import {
  createEthAuthInput,
  eth_get_address,
  getNodeUrl,
  loadWasmComponent,
  metamask_sign,
  resolveTrustAnchor,
  setEnvironment,
  T3nClient,
} from '@terminal3/t3n-sdk'
import { type Eip1193, walletSigner } from './eth-sign.ts'

export type Network = 'testnet' | 'production'

/** How long a client waits for one call. */
export const CALL_TIMEOUT_MS = 75_000

export type Signer =
  /** A key held by a script. */
  | { key: string }
  /** The browser wallet (`window.ethereum`) with this address. */
  | { wallet: string }
  /** Any EIP-1193 wallet, such as one from Privy, with this address. */
  | { provider: Eip1193; address: string }

export type Session = { client: T3nClient; did: string; baseUrl: string }

export type SessionOptions = {
  signer: Signer
  network?: Network
  /** The node, or our relay in a browser: the node refuses requests from other web origins. */
  baseUrl?: string
}

/** A client whose channel ends inside an enclave that was checked against the operator's signed manifest. */
export async function handshake({ signer, network = 'testnet', baseUrl }: SessionOptions) {
  setEnvironment(network)
  const url = baseUrl ?? getNodeUrl()
  const trustAnchor = await resolveTrustAnchor(network, { baseUrl: url })
  // the SDK returns this opt-out for networks without a pinned key; finance text must not go to an unchecked server
  if ('unsafe_trust_server' in trustAnchor) throw new Error(`T3N has no verified trust anchor for ${network}`)
  const address = 'key' in signer ? eth_get_address(signer.key) : 'provider' in signer ? signer.address.toLowerCase() : signer.wallet
  const client = new T3nClient({
    baseUrl: url,
    // a model call can take longer than the SDK's 30 s default; the relay waits a little longer than this
    timeout: CALL_TIMEOUT_MS,
    trustAnchor,
    wasmComponent: await loadWasmComponent(),
    handlers: {
      EthSign:
        'provider' in signer
          ? walletSigner(signer.provider, address)
          : metamask_sign(address, undefined, 'key' in signer ? signer.key : undefined),
    },
  })
  await client.handshake()
  return { client, address, baseUrl: url }
}

export async function connect(options: SessionOptions): Promise<Session> {
  const { client, address, baseUrl } = await handshake(options)
  // the DID comes from the session; it cannot be derived from the address
  const did = await client.authenticate(createEthAuthInput(address))
  return { client, did: did.value, baseUrl }
}
