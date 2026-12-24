# thrue-scan

Find leaked secrets, personal data, and risky payment code before you share or merge it.

thrue-scan runs the Thrue-T3 sec-guard rules on your own machine. It is the same Rust code that runs inside the Terminal 3 confidential enclave, compiled to WebAssembly. By default the scan is fully local and sends nothing anywhere.

## Quick start

You need Node.js 24 or newer. Check your version:

```sh
node --version
```

Run thrue-scan in any git repository, with nothing to install:

```sh
npx thrue-scan
```

That scans every file git tracks. If it finds a leaked API key, a card number, personal data, or a risky payment pattern, it prints the line with the value masked and exits with code 1. If nothing serious is found, it exits with code 0.

Check the version or read the help at any time:

```sh
npx thrue-scan --version
npx thrue-scan --help
```

## Install

Use npx if you only need it occasionally. Install it if you want the command always available.

Global install:

```sh
npm install -g thrue-scan
thrue-scan
```

Project install, so the version is pinned with your project:

```sh
npm install -D thrue-scan
npx thrue-scan
```

You can also add it to your package.json scripts:

```json
{
  "scripts": {
    "scan": "thrue-scan"
  }
}
```

Then run it with:

```sh
npm run scan
```

## What to scan

Scan the whole repository:

```sh
npx thrue-scan
```

Scan specific files or folders:

```sh
npx thrue-scan src/ config.yml
```

Scan only what changed since a git ref, which is handy before opening a pull request:

```sh
npx thrue-scan --changed-since origin/main
```

Choose what kind of findings you care about:

```sh
npx thrue-scan --mode secrets
npx thrue-scan --mode pii
npx thrue-scan --mode finance
npx thrue-scan --mode all
```

The default mode is all.

Flag your own company terms or project names as well:

```sh
npx thrue-scan --term "Project Falcon"
```

The --term option can be repeated.

## Reading the results

Findings show the file, the line, the severity, and the line itself with the sensitive value replaced by its type, for example [API_KEY]. Each finding also has a fingerprint that holds no secret, so reports are safe to share with your team.

Exit codes:

- 0 means no finding at the --fail-on level or above.
- 1 means findings were reported.
- 2 means the scan could not run.

The default fail level is high. Change it when you need stricter or looser checks:

```sh
npx thrue-scan --fail-on critical
npx thrue-scan --fail-on medium
npx thrue-scan --fail-on none
```

## What it does not flag

Some values look sensitive but are normal in code, so they are left out on purpose:

- e-mail addresses at documentation domains such as `example.com`, `.test`, `.invalid` and `.localhost`
- wallet addresses and amounts
- a payment call that sends an exact amount, such as `transfer(to, amount)`
- well-known public test keys (web3.js, Hardhat) are reported as medium, not critical

To try the scan with a fake e-mail address, use a domain that is not reserved, such as `rina@contoh.co.id`.

## Reports

Text output is the default. Other formats are available for tooling:

```sh
npx thrue-scan --format json
npx thrue-scan --format sarif
npx thrue-scan --output report.txt
npx thrue-scan --changed-since origin/main --sarif thrue-scan.sarif
```

SARIF output can be uploaded to GitHub code scanning.

## Configuration

Create a .thrue-scan.json file at the root of your repository:

```json
{
  "mode": "all",
  "failOn": "high",
  "ignorePaths": ["**/test/**"],
  "ignore": ["3f1a0c9e5b7d2e41"],
  "terms": ["Project Falcon"]
}
```

- mode sets the default scan mode.
- failOn sets the severity that fails the command.
- ignorePaths lists path patterns to skip.
- ignore lists fingerprints of findings you have reviewed and accepted.
- terms lists extra words that should always be reported.

If your repository already has known findings and you only want new ones to fail, record a baseline:

```sh
npx thrue-scan --baseline
```

That adds every current finding to the ignore list in your config and exits with code 0.

## Try it on a sample

Create a throwaway file with fake values, never real secrets:

```sh
mkdir -p /tmp/thrue-scan-demo
cat > /tmp/thrue-scan-demo/example.js << 'EOF'
const apiKey = "sk-example-fake-1234567890";
const card = "4111 1111 1111 1111";
EOF
npx thrue-scan /tmp/thrue-scan-demo/example.js
```

You should see an API key finding and a card number finding, both masked.

## Run it in the T3N enclave

Local scanning is the default and needs no account. If you want the same rules to run inside the Thrue-T3 gateway on Terminal 3, with the call recorded in your own history as counts by type and never the code, add --enclave.

You need your own T3N key. Free test credits are available at https://www.terminal3.io/claim-page

```sh
export T3N_API_KEY=your-t3n-key
npx thrue-scan --enclave
```

Good to know:

- The public Thrue-T3 gateway is the default. Set THRUE_TENANT_DID to point at another gateway.
- A scan reaches no host outside the enclave, asks for no permission, and writes nothing but its audit entry.
- Each call needs 10,000 credits available and uses far fewer.
- Code is sent in batches below 32 KiB. With T3N_API_KEY it is sealed to the enclave, the way the Thrue-T3 app talks to it. With an agent key it goes to the T3N node over TLS, not sealed.
- Each scan shows the id of its audit entry. It holds counts by type, never the code.

For CI without a personal key, use an agent key together with the DID of the owner who allowed that agent to scan. The owner allows it in the Thrue-T3 app under Agents, signed in with their own T3N wallet, and can revoke it there at any time:

```sh
export THRUE_AGENT_KEY=your-agent-key
export THRUE_OWNER_DID=owner-did
npx thrue-scan --enclave
```

Keep keys in environment variables or CI secrets. Never commit a real key to your repository.

## GitHub Action

Add thrue-scan to your workflow:

```yaml
# .github/workflows/thrue-scan.yml
name: thrue-scan
on: [push, pull_request]

jobs:
  scan:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      security-events: write
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: maulana-tech/thrue-t3/packages/scan-cli@thrue-scan-v0.2.0
        with:
          fail-on: high
```

Available inputs:

| Input          | Default | What it does                                                                 |
| -------------- | ------- | ---------------------------------------------------------------------------- |
| `mode`         | `all`   | `secrets`, `pii`, `finance` or `all`                                         |
| `fail-on`      | `high`  | `critical`, `high`, `medium` or `none`                                       |
| `changed-only` | `true`  | in a pull request, scan only the files it changes (needs `fetch-depth: 0`)   |
| `sarif`        | `true`  | upload the findings to GitHub code scanning (needs `security-events: write`) |
| `enclave`      | `false` | run the rules in the T3N enclave instead of on the runner                    |

For enclave mode, store your key as a repository secret and pass it to the step:

```yaml
- uses: maulana-tech/thrue-t3/packages/scan-cli@thrue-scan-v0.2.0
  with:
    enclave: true
  env:
    T3N_API_KEY: ${{ secrets.T3N_API_KEY }}
```

Pin the action to a release tag, as above, so a change in the repository cannot change your CI.

## Troubleshooting

- Command not found after a global install: make sure the npm global bin folder is on your PATH, or simply use npx thrue-scan.
- Node.js is too old: thrue-scan needs Node.js 24 or newer.
- Too much or too little was scanned: inside a git repository it scans the files git tracks; outside one it scans the current folder, skipping folders such as node_modules. Pass paths to scan only those, and use ignorePaths for the rest.
- Enclave mode refuses to run: check that T3N_API_KEY is set, or the THRUE_AGENT_KEY and THRUE_OWNER_DID pair for CI.
- Enclave mode says too little credit: the key's T3N account needs 10,000 credits available. Claim free test credits at https://www.terminal3.io/claim-page.
- Old findings keep failing CI: review them, then record a baseline with npx thrue-scan --baseline if they are accepted.

## License

MIT. See [LICENSE](./LICENSE).

## Links

- npm package: https://www.npmjs.com/package/thrue-scan
- Source repository: https://github.com/maulana-tech/thrue-t3
- Thrue-T3 app: https://thrue-seven.vercel.app
- Free T3N test credits: https://www.terminal3.io/claim-page
