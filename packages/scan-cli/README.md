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

With `--enclave` the same rules run inside the Thrue-Term gateway on T3N, and the call is recorded in your own history
there: counts by type, never the code.

```sh
export T3N_API_KEY=…        # your T3N key; free test credits at https://www.terminal3.io/claim-page
npx thrue-scan --enclave
```

That is all it needs: the public gateway is the default (`THRUE_TENANT_DID` points at another one). A scan reaches no
host outside the enclave, so it asks for no permission and writes nothing but its audit entry. Each call needs 10,000
credits available and uses far fewer. Code is sent in batches below 32 KiB, sealed to the enclave.

For CI without a personal key, give an agent's key in `THRUE_AGENT_KEY` and, in `THRUE_OWNER_DID`, the account that
allowed that agent to scan.

## GitHub Action

```yaml
permissions:
  contents: read
  security-events: write # for the SARIF upload
steps:
  - uses: actions/checkout@v4
    with:
      fetch-depth: 0
  - uses: maulana-tech/thrue-t3/packages/scan-cli@thrue-scan-v0.2.0
    with:
      fail-on: high
      # enclave: "true"
    # env:
    #   T3N_API_KEY: ${{ secrets.T3N_API_KEY }}
```

Inputs: `mode`, `fail-on`, `changed-only`, `sarif`, `enclave`. In a pull request only the changed files are scanned.
