// Bundles the CLI into dist/thrue-scan.js for npm: Node does not strip TypeScript types inside node_modules. The T3N
// clients stay separate dependencies, and the engine is read from ../engine at run time.
import { chmod } from 'node:fs/promises'
import { build } from 'esbuild'

const outfile = new URL('./dist/thrue-scan.js', import.meta.url).pathname
await build({
  entryPoints: [new URL('./bin/thrue-scan.ts', import.meta.url).pathname],
  outfile,
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
  external: ['@terminal3/*'],
  legalComments: 'none',
  logLevel: 'warning',
})
await chmod(outfile, 0o755)
process.stdout.write(`built ${outfile}\n`)
