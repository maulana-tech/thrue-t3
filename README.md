<p align="center">
  <img src="apps/web/public/brand/icon-512.png" alt="Thrue-T3" width="96" height="96">
</p>

<h1 align="center">Thrue-T3</h1>

<p align="center">
  <b>Put AI to work on your finances. Keep the account numbers to yourself.</b><br>
  A gateway inside a Terminal 3 enclave that hides what a model should not see, checks what an agent may pay, and scans code for leaks.
</p>

<p align="center">
  <a href="https://thrue-seven.vercel.app"><b>Live app</b></a> ·
  <a href="https://thrue-seven.vercel.app/docs"><b>Docs</b></a> ·
  <a href="https://thrue-seven.vercel.app/usage"><b>Usage</b></a> ·
  <a href="https://www.npmjs.com/package/thrue-scan"><b>thrue-scan on npm</b></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Terminal%203-T3N%20enclave-0647b3?style=flat-square" height="22">
  <img src="https://img.shields.io/badge/did%3At3n-identity-6fe3ff?style=flat-square" height="22">
  <img src="https://img.shields.io/badge/Rust-wasm32--wasip2-151515?style=flat-square" height="22">
  <img src="https://img.shields.io/badge/Next.js-16-151515?style=flat-square" height="22">
  <img src="https://img.shields.io/badge/USDC-Base%20Sepolia-0647b3?style=flat-square" height="22">
  <img src="https://img.shields.io/badge/license-MIT-6fe3ff?style=flat-square" height="22">
</p>

> **Status: prototype on testnet.** The contract runs on the T3N testnet (`thrue-gateway` 0.9.8, deployment 1433) and the app is live at **<https://thrue-seven.vercel.app>**. Do not use real customer data.

---

## Contents

- [The problem](#the-problem)
- [What Thrue-T3 does](#what-thrue-t3-does)
- [How it works](#how-it-works)
- [Terminal 3 integration](#terminal-3-integration)
- [Features](#features)
- [Limits](#limits)
- [Repository](#repository)
- [Try it](#try-it)
- [Deploy](#deploy-to-the-testnet)
- [License](#license)

---

## The problem

Finance teams want a model to draft the invoice reply, question the payroll run or review the contract. Agents are starting to pay for things. Both mean handing over the parts that should stay private:

- **The model sees everything.** Paste an invoice and the IBAN, the amount and the customer's e-mail go to the provider with it.
- **An agent's limits live in its own code.** A prompt or a client check is all that stands between an agent and a payment it should not make.
- **Keys leak before anyone looks.** A private key or an unlimited token approval gets pushed, and nobody notices until the money moves.
- **Nobody can show what happened** without keeping the very text they meant to protect.

## What Thrue-T3 does

Every rule runs in one contract inside a Terminal 3 confidential enclave (Intel TDX), so it is enforced there, not by a prompt or by the client.

| Guard         | What it does                                                                                                                       |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| **ai-guard**  | Replaces detected accounts, amounts, contacts and keys with placeholders, asks the model, then puts the real values back.          |
| **ops-guard** | Checks every payment against your allowlist, limits and a sanctions list. An agent can ask; only you approve above your threshold. |
| **sec-guard** | Scans code for leaked secrets, personal data and risky payment patterns. No model is involved.                                     |

All three write to one history that holds types and counts, never your text.

## How it works

```mermaid
flowchart LR
    subgraph Browser["Your browser"]
        UI["Thrue-T3 app<br/>Next.js"]
    end
    subgraph Server["Web server (Vercel)"]
        Relay["Relay<br/>passes sealed calls on"]
        Pool["Trial agents<br/>one T3N agent per trial user"]
    end
    subgraph T3N["Terminal 3 network · enclave"]
        Gateway["thrue-gateway contract<br/>Rust → WASM"]
        Maps["Private maps<br/>policy · cards · documents · history"]
    end
    Model["Model provider<br/>Featherless or your own"]
    Chain["Base Sepolia<br/>USDC"]

    UI -- "encrypted for the enclave" --> Relay --> Gateway
    Pool -. "acts only for its own user" .-> Gateway
    Gateway --> Maps
    Gateway -- "placeholders only" --> Model
    Gateway -- "reads transfers" --> Chain
```

A model call:

```mermaid
sequenceDiagram
    participant You
    participant Enclave as thrue-gateway (enclave)
    participant Model
    You->>Enclave: "Please pay EUR 5,000 to DE89 3704…" (encrypted)
    Note over Enclave: ai-guard replaces the IBAN and the amount with placeholders
    Enclave->>Model: text with placeholders
    Model-->>Enclave: reply that uses the placeholders
    Note over Enclave: values put back; the history records "IBAN 1, AMOUNT 1"
    Enclave-->>You: the reply, with the real values, to you alone
```

A card spend:

```mermaid
sequenceDiagram
    participant Agent as Agent or employee
    participant Enclave as thrue-gateway (enclave)
    participant Wallet as Card account wallet
    participant Chain as Base Sepolia
    Agent->>Enclave: card-spend 49.00 USDC to a merchant
    Note over Enclave: budget, per spend / day / month, merchant, category, sanctions
    Enclave-->>Agent: authorized (held), pending approval, or declined with a reason
    Wallet->>Chain: send exactly 49.00 USDC to the merchant
    Enclave->>Chain: read the transfer
    Note over Enclave: from the card account, exact amount, after the spend: settled
```

## Terminal 3 integration

| What                      | Where                                                                                                            | How                                                                                                                                                                                    |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **The contract**          | [`contracts/gateway`](contracts/gateway)                                                                         | One Rust component for `wasm32-wasip2` with 45 functions, registered on the T3N testnet by [`scripts/t3n.ts`](scripts/t3n.ts) `deploy`. Each caller is checked by the contract itself. |
| **Sign-in and `did:t3n`** | [`packages/t3n/src/session.ts`](packages/t3n/src/session.ts)                                                     | `@terminal3/t3n-sdk` handshake and Ethereum sign-in. Each user has their own `did:t3n`, and their data sits under it.                                                                  |
| **Permissions**           | [`packages/t3n/src/gateway.ts`](packages/t3n/src/gateway.ts)                                                     | The user grants the gateway exactly the functions and outbound hosts it needs, for 90 days, and can see and revoke every agent they allowed.                                           |
| **Agents**                | [`packages/t3n/src/agent.ts`](packages/t3n/src/agent.ts)                                                         | An agent you allow can call only the functions you chose, such as asking for a payment or spending on its own card.                                                                    |
| **Trial agents**          | [`apps/web/lib/server/sponsor.ts`](apps/web/lib/server/sponsor.ts)                                               | A visitor without a T3N wallet gets a funded T3N agent of their own, so their calls are signed by their own DID from the first click.                                                  |
| **Private maps**          | [`contracts/gateway/src/core.rs`](contracts/gateway/src/core.rs)                                                 | Policies, cards, sealed documents, hidden words and the history live in the tenant's private maps. The provider key is sealed there and never leaves.                                  |
| **Outbound calls**        | [`ai_guard/llm.rs`](contracts/gateway/src/ai_guard/llm.rs), [`pay/chain.rs`](contracts/gateway/src/pay/chain.rs) | The enclave reaches the model host and the Base Sepolia RPC only where the user's permission allows it.                                                                                |
| **The relay**             | [`packages/t3n/src/relay.ts`](packages/t3n/src/relay.ts)                                                         | The web server passes encrypted calls on to the node without reading them.                                                                                                             |

## Features

| Area     | Feature                                                                      | Runs on                       |
| -------- | ---------------------------------------------------------------------------- | ----------------------------- |
| Ask AI   | Chat and quick tasks, with values hidden from the model                      | ai-guard, outbound model call |
| Ask AI   | Sealed documents (PDF, Word, text), asked about again in a chat              | Private maps                  |
| Ask AI   | Hidden words: names and terms you list are always replaced                   | Private maps                  |
| Pay      | Payment rules: allowlist, limits, approvals, sanctions                       | ops-guard                     |
| Pay      | Payments, payroll and scheduled payments, with a receipt for each decision   | ops-guard                     |
| Pay      | **Card Pay**: company cards with budgets, limits and merchants, paid in USDC | Enclave checks, chain reads   |
| Get paid | Invoices and payment links, marked paid when the transfer lands on chain     | Chain reads                   |
| Protect  | Scan code in the app, from a GitHub repository, or with `npx thrue-scan`     | sec-guard                     |
| Account  | Identity with wallet proofs, agents you allow, one history of counts         | `did:t3n`, permissions        |

### thrue-scan

The scan rules also ship as a command line tool and a GitHub Action:

```sh
npx thrue-scan                 # on your machine, no account
npx thrue-scan --enclave       # in the T3N enclave, with T3N_API_KEY
```

See [packages/scan-cli](packages/scan-cli) and [Scan your project](https://thrue-seven.vercel.app/docs/scan-your-project).

## Limits

- Detection follows fixed patterns. It is a safeguard, not a guarantee, and names are only hidden when you list them.
- ops-guard decides and keeps a receipt. It does not move money, and receipts are not signed yet.
- Card Pay holds and checks spends in the enclave; the company's own card account wallet sends the USDC, because T3N gives tenant contracts no signing interface.
- As the operator, we can open stored records. Payment receipts contain names and amounts.

See [docs/system-design.md](docs/system-design.md) for who can see what, and why.

## Repository

| Folder              | Holds                                                      |
| ------------------- | ---------------------------------------------------------- |
| `contracts/gateway` | The Rust/WASM contract: the three guards and Card Pay      |
| `packages/t3n`      | T3N session, permissions, agents, audit and the web relay  |
| `packages/*-guard`  | A typed client for each guard                              |
| `packages/scan-cli` | `thrue-scan`, the command line tool and GitHub Action      |
| `apps/web`          | Next.js site, app and docs                                 |
| `apps/runner`       | Cloudflare Worker that runs scheduled payments             |
| `scripts/t3n.ts`    | Operator commands: deploy, seal, sanctions, sponsor, stats |

## Try it

Open <https://thrue-seven.vercel.app>, choose **Open the app**, then **Look around with sample data**. No wallet or key is needed. Sign in to get a T3N agent of your own, or connect your own T3N wallet; [/docs/own-wallet](https://thrue-seven.vercel.app/docs/own-wallet) explains how to get test credits.

To run it locally you need Node 24 and corepack:

```sh
corepack pnpm@10 install
corepack pnpm@10 dev
```

## Work on it

```sh
corepack pnpm@10 verify   # lint, types, tests, contract and web build
```

This also needs Rust with the `wasm32-wasip2` target.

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

## License

MIT. See [LICENSE](./LICENSE).
