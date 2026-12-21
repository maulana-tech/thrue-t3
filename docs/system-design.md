# Thrue-Term system design

Status: built and tested locally. **Not yet deployed to the T3N testnet**: that needs a funded `T3N_API_KEY` and a `FEATHERLESS_API_KEY`.

## The three guards

One T3N contract, `z:<tenant>:thrue-gateway` (`contracts/gateway`), holds all three. They share the detectors and the audit trail.

| Guard     | PRD scope        | Contract functions                                                        | Client                    |
| --------- | ---------------- | ------------------------------------------------------------------------- | ------------------------- |
| ai-guard  | B, LLM Gateway   | `safe-llm-call`                                                           | `@thrue/ai-guard/gateway` |
| ops-guard | A, Finance & Ops | `policy-get`, `policy-set`, `guard-action`, `resolve-action`, `decisions` | `@thrue/ops-guard`        |
| sec-guard | C, Security      | `scan`                                                                    | `@thrue/sec-guard`        |
| shared    | audit            | `history`, `stats` (operator only)                                        | `@thrue/t3n`              |

## Path of a request

```
browser ──encrypted for the enclave──▶ /api/t3n relay ──▶ T3N node ──▶ contract in the enclave
                                        (cannot read it)                 │ redact, check for leaks
                                                                         ▼
                                                              api.featherless.ai, or the user's own provider
                                                              (placeholders only)
                                                                         │
browser ◀──encrypted──────────────────────────────────────── restore ◀──┘ write audit entry
```

- The user signs in with their own wallet, so each user has their own DID and pays their own credits.
- The relay exists because the node refuses browser requests from other origins. It allows five fixed paths and forwards no cookie or credential of ours.
- The web server holds no T3N key.
- An agent acts for a user only through a grant the user sets at `/app/agents`: chosen functions, with an end date. T3N merges grants, so changing one removes the old grant first.

## Who can see what

| Party             | Sees                                                                                    |
| ----------------- | --------------------------------------------------------------------------------------- |
| Enclave           | everything, for the length of one call                                                  |
| LLM provider      | the text with placeholders, and **anything the detectors missed**; its own API key      |
| Our web server    | encrypted traffic, timing, sizes, IP addresses                                          |
| T3N node operator | that a DID called a contract, credits, activity labels (guard, preset, outcome, counts) |
| Us, as tenant     | sealed key, settings and stored rows, because T3N lets an owner access their own maps   |

Stored rows hold types, counts and codes, never input text. The exception is ops-guard: payment receipts contain counterparty, reference and amount, because an approver has to see them.

## ai-guard

- Detects credentials, seed phrases, IBAN, cards, 16-digit ids, accounts, wallets, e-mail, phone, amounts and the caller's own terms. Names and companies are **not** detected; pass them as `redact_terms`.
- The default provider is Featherless with the operator's sealed key. A caller can bring their own instead: `provider: { base_url, api_key, model }`, for any provider with OpenAI's chat format. The contract appends `/chat/completions`.
- The two never mix. The sealed key only goes to a constant address, an own endpoint needs its own key, and no failure falls back from one to the other.
- An own API key lives in the memory of the browser tab, travels encrypted with each call, and is not written to a map, log or audit entry. Endpoint and model name are kept in the browser; the history shows the host and the model.
- An own endpoint must be `https` with a public DNS name: no port, login, query or IP address. T3N also blocks every host the user's permission does not name; connecting a provider adds its host and drops the one before.
- Redaction is the same for every provider. For own providers only the model name and messages are sent, because models disagree on fields such as `max_tokens`.
- Amounts are redacted for `invoice` and `payroll`, not for `code-review`. `payroll` is the default because it is the strictest.
- The call stops, without sending anything, if redaction fails or a detected value is still in the outgoing text.
- A placeholder inside a link is not restored, so text in the data cannot make the model leak a value through a URL.
- Failures after the checks return `status: "failed"` instead of an error: T3N rolls back a call that errors, which would delete its audit entry.
- T3N may re-run a call when two writes conflict, and an HTTP request already sent is not undone. Each call therefore writes only its own rows.

## ops-guard

Taken from thia-term: vendor, invoice, payroll and agent payments, sanctions screening, and pausing. Changed:

| thia-term                                                 | Here                                                                              |
| --------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `process_payment` signs without checking any policy       | Every request is decided in the enclave; what the policy does not cover is denied |
| A failed T3N call gets a `demo_…` hash and is marked paid | No fallback; no receipt, no payment                                               |
| Supplier status is taken from the client's request        | Not accepted. Allowlist and sanctions list only                                   |
| Payroll pays the good lines and marks the batch completed | One bad line denies the whole batch, and the receipt names the line               |
| Amounts are floating point                                | Whole minor units                                                                 |

Order of checks: policy exists, not paused, sanctions list loaded, currency, each line (sanctioned, on the allowlist, per-payment maximum), daily total, approval threshold, duplicate invoice or payroll period. Approval repeats the policy, sanctions and daily checks. An agent can request but never approve or edit the policy.

It decides; it does not move funds. Whoever pays must check the receipt and pay each `request_id` once. A receipt that is only read by a client can be forged by that client, so the payer should fetch it itself.

## sec-guard

Text rules, not a parser: leaked secrets, personal data (e-mail, phone, 16-digit id, card, IBAN, account number), hardcoded recipient, unlimited approval, `tx.origin` checks, missing caller check, caller-chosen `transferFrom` source, unchecked call, state change after sending value. The limit is 32 KiB per scan. No finding does not mean safe.

Excerpts carry no personal data that was detected, and the text of every string and comment is replaced by `…`, because names there cannot be recognised. A name used elsewhere, such as in an unquoted YAML value, is only hidden when it is passed in `redact_terms`. The code is not stored and is not sent to a model; the audit entry holds types and counts.

## Differences from the PRD

1. **Receipts are not signed.** T3N does not offer its signing interface to tenant contracts yet. Receipts carry a SHA-256 that is bound to the ledger entry of the call. Affects A-FO-04 and the A.5 criteria.
2. **The audit trail is not tamper-proof against us**, since an owner can write their own maps. T3N's activity log is the independent record.
3. **Cross-tenant counterparty proof (A-FO-06, P1) is not built.** It needs the signing interface.
4. **`GET /api/t3n-usage` became the static file `/t3n-usage.json`**, written by `pnpm t3n stats`, so the web server needs no key; `/usage` shows it from the next build on. It counts calls and users; credits are paid by each user and are not visible to us.

## Running it

```sh
corepack pnpm@10 verify                    # everything that can be checked without keys
export T3N_API_KEY=…  FEATHERLESS_API_KEY=…   # in the shell only
corepack pnpm@10 contract:build
corepack pnpm@10 t3n deploy
corepack pnpm@10 t3n seal
corepack pnpm@10 t3n sanctions <file>      # without a list, ops-guard denies everything
corepack pnpm@10 t3n smoke
```

After changing the contract, raise `version` in `Cargo.toml`, build and deploy again. Commit `contracts/gateway/deployment.testnet.json`: T3N shows the contract id only once.
