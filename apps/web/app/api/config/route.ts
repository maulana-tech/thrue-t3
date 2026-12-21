import { contractName, LLM_HOST } from '@thrue/t3n/names'

export const dynamic = 'force-dynamic'

/** What the browser needs to reach the gateway contract. Nothing here is secret; this server holds no T3N key. */
export function GET() {
  const tenant_did = process.env.THRUE_TENANT_DID
  if (!tenant_did) return Response.json({ configured: false }, { status: 503 })
  try {
    return Response.json({ configured: true, tenant_did, contract: contractName(tenant_did), llm_host: LLM_HOST, base_path: '/api/t3n' })
  } catch {
    return Response.json({ configured: false }, { status: 503 })
  }
}
