# thrue-scan

Finds leaked secrets, personal data and risky payment code before you share or merge it. It runs the Thrue-Term
sec-guard rules: the same Rust code that runs in the T3N enclave, compiled to WebAssembly.

```sh
npx thrue-scan                          # every file git tracks
npx thrue-scan src/ config.yml          # these paths only
npx thrue-scan --changed-since origin/main --sarif thrue-scan.sarif
npx thrue-scan --enclave                # the same rules, run in the T3N enclave
```

The scan runs on your machine and sends nothing anywhere, unless you add `--enclave`. Findings show the line with the
value replaced by its type (`"[API_KEY]"`) and a fingerprint that holds no secret.

Exit codes: `0` nothing at or above `--fail-on` (default `high`), `1` findings, `2` the scan could not run.

## Configuration

`.thrue-scan.json` at the root of the repository:

```json
{
  "mode": "all",
  "failOn": "high",
  "ignorePaths": ["**/test/**"],
  "ignore": ["3f1a0c9e5b7d2e41"],
  "terms": ["Project Falcon"]
}
```

`ignore` lists fingerprints of findings that are not a problem. `--baseline` writes the current findings there, so only
new ones fail.

## In the T3N enclave

Set `THRUE_TENANT_DID`, then either a wallet key in `T3N_API_KEY`, or an agent's key in `THRUE_AGENT_KEY` with
`THRUE_OWNER_DID`, the user who allowed that agent to scan. Code is sent in batches below 32 KiB.

## GitHub Action

```yaml
- uses: actions/checkout@v4
  with:
    fetch-depth: 0
- uses: OWNER/thrue-t3/packages/scan-cli@main
  with:
    fail-on: high
```

Inputs: `mode`, `fail-on`, `changed-only`, `sarif`, `enclave`.
