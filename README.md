# Thrue-Term

Send finance text or code to an LLM without sending the sensitive parts. Thrue-Term is a gateway that runs inside a [Terminal 3](https://www.terminal3.io) confidential enclave (Intel TDX), so the rules are enforced by the contract and not by a prompt or by client code.

> **Status: prototype.** Built and tested locally. The contract is not deployed to the T3N testnet yet. Do not use real customer data.

| Guard         | What it does                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------ |
| **ai-guard**  | Replaces detected accounts, amounts, contacts and keys, asks the model, then puts the values back into the answer. |
| **ops-guard** | Checks a payment against your allowlist, limits and a sanctions list. An agent can ask; only you can approve.      |
| **sec-guard** | Scans code for leaked secrets, personal data and risky payment patterns. No model is involved.                     |

ai-guard uses Featherless by default. Users can also bring their own provider (endpoint URL, API key and model name) if it speaks OpenAI's chat format. Their key is sent encrypted with each call and is not stored.

All three write to one history that holds types and counts, never your text.

## Limits

- Detection follows fixed patterns. It is a safeguard, not a guarantee, and names are only hidden when you list them.
- ops-guard decides and keeps a receipt. It does not move money, and receipts are not signed yet.
- As the operator, we can open stored records. Payment receipts contain names and amounts.

See [docs/system-design.md](docs/system-design.md) for who can see what, and why.

## Try it

You need Node 24 and corepack.

```sh
corepack pnpm@10 install
corepack pnpm@10 dev
```

Open <http://localhost:3000>, choose **Open the app**, then **Look around with sample data**. No wallet or key is needed. `/start` explains how to get test credits for a real account.

## Work on it

```sh
corepack pnpm@10 verify   # lint, types, tests, contract and web build
```

This also needs Rust with the `wasm32-wasip2` target.

| Folder              | Holds                                             |
| ------------------- | ------------------------------------------------- |
| `contracts/gateway` | The Rust/WASM contract with all three guards      |
| `packages/t3n`      | T3N session, permissions, audit and the web relay |
| `packages/*-guard`  | A typed client for each guard                     |
| `apps/web`          | Next.js site and app                              |
| `scripts/t3n.ts`    | Operator commands: deploy, seal, sanctions, stats |

## Deploy to the testnet

```sh
read -s "T3N_API_KEY?T3N key: " && export T3N_API_KEY                         # zsh; never put it in a file
read -s "FEATHERLESS_API_KEY?Featherless key: " && export FEATHERLESS_API_KEY
corepack pnpm@10 contract:build
corepack pnpm@10 t3n deploy             # prints THRUE_TENANT_DID for the web server
corepack pnpm@10 t3n seal
corepack pnpm@10 t3n sanctions <file>   # one address per line; without it every payment is refused
corepack pnpm@10 t3n smoke
```

`corepack pnpm@10 t3n stats` refreshes the figures on `/usage`. They are published with the next web build.

Built with Rust, WebAssembly and TypeScript.
