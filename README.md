# Thrue-T3

Send finance text or code to an LLM without sending the sensitive parts. Thrue-T3 is a gateway that runs inside a [Terminal 3](https://www.terminal3.io) confidential enclave (Intel TDX), so the rules are enforced by the contract and not by a prompt or by client code.

> **Status: prototype on testnet.** The contract runs on the T3N testnet (`thrue-gateway` 0.9.8, deployment 1433) and the app is live at **<https://thrue-seven.vercel.app>**. Do not use real customer data.

| Guard         | What it does                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------ |
| **ai-guard**  | Replaces detected accounts, amounts, contacts and keys, asks the model, then puts the values back into the answer. |
| **ops-guard** | Checks a payment against your allowlist, limits and a sanctions list. An agent can ask; only you can approve.      |
| **sec-guard** | Scans code for leaked secrets, personal data and risky payment patterns. No model is involved.                     |

ai-guard uses Featherless by default. Users can also bring their own provider (endpoint URL, API key and model name) if it speaks OpenAI's chat format. Their key is sent encrypted with each call and is not stored.

All three write to one history that holds types and counts, never your text.

Around the guards, the app also has Card Pay (company cards whose budgets, limits and merchants are checked in the enclave, paid in USDC and settled when the chain shows the transfer), chat and quick tasks, sealed documents (PDF, Word and text, read in the browser; only the text is kept), hidden words, payments and payroll, scheduled payments, invoices and payment links, identity with wallet proofs, and agents you allow to act for you.

## Limits

- Detection follows fixed patterns. It is a safeguard, not a guarantee, and names are only hidden when you list them.
- ops-guard decides and keeps a receipt. It does not move money, and receipts are not signed yet.
- Card Pay holds and checks spends in the enclave; the company's own card account wallet sends the USDC, because T3N gives tenant contracts no signing interface.
- As the operator, we can open stored records. Payment receipts contain names and amounts.

See [docs/system-design.md](docs/system-design.md) for who can see what, and why.

## Try it

You need Node 24 and corepack.

```sh
corepack pnpm@10 install
corepack pnpm@10 dev
```

Open <http://localhost:3000>, choose **Open the app**, then **Look around with sample data**. No wallet or key is needed. The docs at `/docs` explain every page and flow; `/docs/own-wallet` explains how to get test credits for a real account.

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

## Deploy the web app to Vercel

The project is `thrue` on Vercel, linked from the repository root, with Root Directory `apps/web`, files outside it included, and Node 24. Production: <https://thrue-seven.vercel.app>.

```sh
npx vercel@69.8.0 login
npx vercel@69.8.0 link --project thrue   # once; writes .vercel/, which git ignores
npx vercel@69.8.0 deploy                 # a preview
npx vercel@69.8.0 deploy --prod          # production
```

Deploy from the repository root, so the workspace packages are uploaded too. `.vercelignore` keeps every `.env` file, `my-t3n-app/` and build folders out of the upload; Vercel does not read `.gitignore`.

Set these for Production and Preview (`vercel env add <name> <environment> --sensitive`, with the value piped in so it never shows):

| Variable                   | Value                                                                |
| -------------------------- | -------------------------------------------------------------------- |
| `THRUE_TENANT_DID`         | The tenant that runs the contract                                    |
| `THRUE_SPONSOR_API_KEY`    | The sponsor agent's API key (secret)                                 |
| `THRUE_SESSION_SECRET`     | `openssl rand -hex 32` (secret). Changing it signs everyone in again |
| `NEXT_PUBLIC_PRIVY_APP_ID` | Optional: e-mail, Google and passkey sign-in. Read at build time     |
| `UPSTASH_REDIS_REST_*`     | Optional: one rate limit across all server instances                 |

The sponsor agent pays for every sponsored call, and the node refuses a call when it has less than about 10,000 credits. Fund it from the tenant before it runs out. See [docs/deploy.md](docs/deploy.md) for the sponsor grant, the Cloudflare runner and the rest.

Built with Rust, WebAssembly and TypeScript.

## License

MIT. See [LICENSE](./LICENSE).
