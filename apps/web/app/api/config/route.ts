import { contractName, LLM_HOST } from '@thrue/t3n/names'
import { sponsorConfig } from '@/lib/server/sponsor'

export const dynamic = 'force-dynamic'

/**
 * What the browser needs to reach the gateway contract. Nothing here is secret. `sponsored` says this server can sign
 * people in and call the gateway for them; otherwise people sign in with their own T3N wallet.
 */
export function GET() {
  const tenant_did = process.env.THRUE_TENANT_DID
  if (!tenant_did) return Response.json({ configured: false }, { status: 503 })
  try {
    const sponsor = sponsorConfig()
    return Response.json({
      configured: true,
      tenant_did,
      contract: contractName(tenant_did),
      llm_host: LLM_HOST,
      base_path: '/api/t3n',
      sponsored: Boolean(sponsor),
      sponsor_hosts: sponsor ? [LLM_HOST, ...sponsor.hosts] : [],
    })
  } catch {
    return Response.json({ configured: false }, { status: 503 })
  }
}
