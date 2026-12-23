# Run your own

Thrue-Term has no backend of its own: the guards run as one contract on T3N, the web app only reaches it, and a small Worker runs schedules. This page is the order of setup; [`docs/deploy.md`](https://github.com/maulana-tech/thrue-t3/blob/main/docs/deploy.md) has every detail.

## What runs where

| Part                              | Where                            | Holds                                                  |
| --------------------------------- | -------------------------------- | ------------------------------------------------------ |
| The contract, `thrue-gateway`     | T3N testnet                      | everything kept, sealed                                |
| Web app, relay, sponsored gateway | Vercel, `apps/web`               | the sponsor's key and the session secret; no user data |
| Scheduler                         | Cloudflare Worker, `apps/runner` | the runner agent's key                                 |

## Order of setup

```flow
Contract :: Build, deploy, seal the model key, load the sanctions list, smoke test.
Agent :: Create and fund one T3N agent: the sponsor and the runner.
Sponsor :: Allow the agent to act for sponsored people.
Web app :: Deploy `apps/web` to Vercel with its variables.
Runner :: Deploy the Worker with the agent's key.
Check :: Run the live tests, sign in, watch one runner tick.
```

You need Node 24 with corepack, and Rust with the `wasm32-wasip2` target.

## 1. The contract

Keys come from the shell and are never written to the repository.

```sh
read -s "T3N_API_KEY?T3N key: " && export T3N_API_KEY    # zsh
corepack pnpm@10 contract:build
corepack pnpm@10 t3n deploy            # registers the version, creates the maps
FEATHERLESS_API_KEY=… corepack pnpm@10 t3n seal
corepack pnpm@10 t3n sanctions <file>  # one address per line; without it every payment is denied
corepack pnpm@10 t3n smoke             # all three guards once, with invented data
```

A contract change needs a new `version` in `contracts/gateway/Cargo.toml`. `t3n deploy` writes the new deployment id to `contracts/gateway/deployment.testnet.json`; the web app picks up the current version by itself.

## 2. The agent

Create one agent in your organisation without initial credits, then fund it from your own balance, for example 100,000 credits. The node wants about 10,000 credits available before it runs a call, and the sponsor pays for **every** sponsored call, so check its balance and top it up before it runs out.

## 3. The sponsor

```sh
corepack pnpm@10 t3n sponsor did:t3n:<agent>                 # Featherless only
corepack pnpm@10 t3n sponsor did:t3n:<agent> api.openai.com  # and other model hosts
```

T3N caps a grant at 90 days: run it again before the date it prints, and after a deploy that adds functions.

## 4. The web app on Vercel

Deploy from the repository root, with Root Directory `apps/web`, files outside it included, and Node 24.

```sh
npx vercel@69.8.0 login
npx vercel@69.8.0 link --project <name>
npx vercel@69.8.0 deploy --prod
```

`.vercelignore` keeps every `.env` file, `my-t3n-app/` and build folders out of the upload: Vercel does not read `.gitignore`.

| Variable                                             |                                                                      |
| ---------------------------------------------------- | -------------------------------------------------------------------- |
| `THRUE_TENANT_DID`                                   | the tenant that runs the contract                                    |
| `THRUE_SPONSOR_API_KEY`                              | the sponsor agent's API key (secret)                                 |
| `THRUE_SESSION_SECRET`                               | `openssl rand -hex 32` (secret); changing it signs everyone in again |
| `THRUE_SESSION_SECONDS`                              | optional, 7200                                                       |
| `NEXT_PUBLIC_PRIVY_APP_ID`                           | optional: e-mail, Google and passkey sign-in; read at build time     |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | optional: one rate limit across all instances                        |
| `THRUE_SPONSOR_HOSTS`                                | optional: model hosts sponsored people may bring their own key for   |

Add them with `vercel env add <name> production --sensitive`, piping the value in so it never shows. Without the sponsor variables, the app runs in own-wallet mode: people sign in with their own T3N wallet and the server holds nothing.

## 5. The runner on Cloudflare

```sh
cd apps/runner
npx wrangler@4 secret put AGENT_API_KEY
npx wrangler@4 deploy --var TENANT_DID:did:t3n:… --var OWNER_DIDS:did:t3n:…,did:t3n:…
```

The Worker has no public URL and runs on a five-minute cron. It calls `run-due` for each listed owner who allowed it, and for the sponsored people the contract says have runs due. Its log has one line per person, with counts by decision and no amounts or counterparties.

## 6. Check

```sh
THRUE_TENANT_DID=did:t3n:… corepack pnpm@10 e2e:live
```

Then sign in on your Vercel address, ask one question, and watch one runner tick in the Cloudflare logs.

## The live deployment

|          |                                                          |
| -------- | -------------------------------------------------------- |
| Tenant   | `did:t3n:02153a2434e7972d33573f024aedfc530c76a3a3`       |
| Contract | `thrue-gateway` 0.9.1, deployment 1379                   |
| Web app  | [thrue-seven.vercel.app](https://thrue-seven.vercel.app) |
| Chain    | Base Sepolia, Circle's test USDC                         |
