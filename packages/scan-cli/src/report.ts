// Output formats: text for people, JSON for scripts, SARIF for GitHub code scanning.
import type { Finding, Severity } from './engine.ts'

export const RANK: Record<Severity, number> = { medium: 1, high: 2, critical: 3 }

export function failing(findings: Finding[], failOn: Severity | 'none') {
  return failOn === 'none' ? [] : findings.filter(f => RANK[f.severity] >= RANK[failOn])
}

export type Summary = {
  files: number
  findings: Finding[]
  ignored: number
  truncated: boolean
  skipped: number
  rulesVersion: string
  where: 'local' | 'enclave'
  /** An enclave run: the audit entries it wrote, and whose history they are in. */
  audit?: { refs: string[]; account?: string }
}

export function text(s: Summary): string {
  const out: string[] = []
  for (const f of s.findings) {
    out.push(`${f.path ?? '-'}:${f.line}  ${f.severity.toUpperCase()}  ${f.type}  ${f.message}`)
    out.push(`    ${f.redactedExcerpt}`)
    out.push(`    fingerprint ${f.fingerprint}`)
  }
  const counts = (['critical', 'high', 'medium'] as const).map(k => `${s.findings.filter(f => f.severity === k).length} ${k}`).join(', ')
  out.push(
    `${s.files} files scanned ${s.where === 'local' ? 'on this machine' : 'in the T3N enclave'}: ${counts}` +
      `${s.ignored ? `, ${s.ignored} ignored` : ''}${s.skipped ? `, ${s.skipped} files skipped` : ''}. Rules ${s.rulesVersion}.`,
  )
  if (s.truncated) out.push('Some files had more findings than are listed.')
  if (s.audit?.refs.length) {
    const who = s.audit.account ? ` of ${s.audit.account}` : ''
    out.push(`Recorded in the history${who}: ${s.audit.refs.join(', ')}. It holds the counts, never the code.`)
    out.push('See it under Account › Activity at https://thrue-seven.vercel.app/app, signed in with the same key.')
  }
  if (!s.findings.length) out.push('No known pattern was found. That is not proof the code is safe.')
  return out.join('\n')
}

export function sarif(s: Summary, version: string) {
  const rules = [...new Map(s.findings.map(f => [f.type, f])).values()].map(f => ({
    id: f.type,
    shortDescription: { text: f.message },
    defaultConfiguration: { level: f.severity === 'medium' ? 'warning' : 'error' },
  }))
  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: { driver: { name: 'thrue-scan', version, semanticVersion: version, rules } },
        results: s.findings.map(f => ({
          ruleId: f.type,
          level: f.severity === 'medium' ? 'warning' : 'error',
          message: { text: `${f.message} (${f.severity})` },
          locations: [{ physicalLocation: { artifactLocation: { uri: f.path ?? 'input' }, region: { startLine: f.line } } }],
          partialFingerprints: { 'thrueScan/v1': f.fingerprint },
          properties: { severity: f.severity },
        })),
      },
    ],
  }
}
