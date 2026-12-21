# packages/ai-guard

Copied from ELISE (`packages/ai-guard`, commit `874bf4a`), without the remediation module. It is the reference for the Rust detectors in the T3N contract and the source of their first test cases.

**This is not the Thrue-Term security boundary.** It runs in ordinary Node, so raw text is visible to the server. Do not route Gateway traffic through it: masking must happen inside the enclave (see `PRD.md`).

- `secrets.ts`: masks keys, tokens, passwords, e-mail, phone and 16-digit numbers; checks model output for leaks
- `privacy.ts`: replaces values with placeholders and restores them; fences untrusted text
- `guard.ts`: rate limit, timeout, schema check and hash-only audit around a model call
- `text.ts`: checks on model output (unknown placeholders, numbers, links, raw identifiers)
- `providers.ts`: model providers, including Featherless (`THRUE_AI_PROVIDER`, default `off`)
- `schema.ts`, `pdf-text.ts`: JSON schema subset, PDF text layer

Known gaps to close in the Rust version: IBAN, card numbers that are not 16 digits, a Luhn check, seed phrases, and `0x…` private keys in fields without a secret-like name.

```sh
node --test packages/ai-guard/test/*.test.ts
```
