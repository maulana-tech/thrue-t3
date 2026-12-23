# Scan code

sec-guard reads code for leaked secrets, personal data and risky payment patterns. No model is involved: it is pattern detection inside the enclave, so the code goes nowhere else.

## Choose what to scan

On **Protect › Scan code**, pick a source:

| Source         |                                                              |
| -------------- | ------------------------------------------------------------ |
| **Paste**      | one file's code                                              |
| **Upload**     | files or a whole folder, by picking or dropping it           |
| **Repository** | a GitHub repository by URL, public or, with a token, private |

Files that cannot hold code are skipped: images, archives, lock files, `node_modules`, build folders. You see what was skipped and why.

## What it looks for

| Mode                        | Finds                                                                                                                                                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Secrets** (`secrets`)     | private keys, seed phrases, API keys, tokens, JWTs, passwords, long random strings                                                                                                                           |
| **Personal data** (`pii`)   | e-mail addresses, phone numbers, IBANs, card and id numbers                                                                                                                                                  |
| **Money risks** (`finance`) | payment code that is easy to get wrong: a hard-coded recipient, treasury or beneficiary address, an unlimited token approval (`approve(…, type(uint256).max)`), and `tx.origin` used to check who is calling |
| **Everything** (`all`)      | everything above                                                                                                                                                                                             |

**Not flagged on purpose**, because code is full of them and none of them leaks anything: e-mail addresses at documentation domains (`example.com`, `.test`, `.invalid`, `.localhost`), wallet addresses, amounts, and a payment call that sends an exact amount, such as `transfer(to, amount)`. To test the scan with a fake address, use a domain that is not reserved, such as `sari@contoh.co.id`.

**Also report** takes names or other values to look for, separated by commas, for example a client's name that should not be in the code. They are reported like any finding.

Findings show the line with the value replaced, such as `const key = "[API_KEY]"`, so the page never shows the secret again.

## How a large scan is sent

One call holds at most **100 files** and **32 KiB** in all, and a path may have 300 characters. A larger upload or repository is split into batches that fit, and sent one after another; the log shows each batch.

```flow
Read :: Files are read in your browser, or fetched from GitHub by your browser.
Pack :: They are packed into batches of up to 100 files and 32 KiB.
Scan :: Each batch is scanned in the enclave.
Report :: Findings are merged and sorted by severity, with `path:line`.
```

Up to 400 files are read from one repository.

## Connecting a repository

- A **public** repository needs nothing.
- A **private** repository needs a GitHub token with read access to it. The token is kept in the page's memory only, sent only to `api.github.com`, and gone when you leave the page. It never reaches the enclave or our server.
- GitHub limits anonymous requests to 60 an hour; a token raises that.

## Findings

Each finding has a severity, a type, the file and line, and a fingerprint. Mark one **Not a problem** to hide it in later scans: the fingerprint, not the code, is remembered in this browser, up to 1,000 of them.

The terminal log shows each step and ends with an exit code: `0` for no findings, `1` for findings, `2` for an error, `130` when you stop it.

Scanning is also open to an [agent](/docs/agents) you allow, for example in a CI job.

## In CI

The same rules ship as a GitHub Action and a command line tool, `thrue-scan`, in `packages/scan-cli`.

```yaml
# .github/workflows/scan.yml
permissions:
  contents: read
  security-events: write
jobs:
  scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: maulana-tech/thrue-t3/packages/scan-cli@thrue-scan-v0.2.0
        with:
          fail-on: high
```

By default the rules run on the CI machine. With `enclave: "true"` they run in the T3N enclave instead, with your T3N key in `T3N_API_KEY`, or an agent key in `THRUE_AGENT_KEY` with `THRUE_OWNER_DID`. On your own machine, see [Scan your T3 project](/docs/scan-your-project).
