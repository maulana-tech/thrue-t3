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

export type Network = 'testnet' | 'production'

export type Signer =
  /** A key held by a script. */
  | { key: string }
  /** The browser wallet (`window.ethereum`) with this address. */
  | { wallet: string }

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
  const address = 'key' in signer ? eth_get_address(signer.key) : signer.wallet
  const client = new T3nClient({
    baseUrl: url,
    trustAnchor,
    wasmComponent: await loadWasmComponent(),
    handlers: { EthSign: metamask_sign(address, undefined, 'key' in signer ? signer.key : undefined) },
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
