import { relay } from '@thrue/t3n/relay'
import { NODE_URL } from '@/lib/config'

async function handle(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params
  return relay(request, path.join('/'), { nodeUrl: NODE_URL })
}

export { handle as GET, handle as POST }
