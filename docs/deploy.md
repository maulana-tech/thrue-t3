# Deploying Thrue-Term

Thrue-Term has no backend server of its own. The guards run as one contract on T3N; everything else only reaches it.

There are two ways to sign in:

- **Sponsored (the default when the server is set up for it).** People sign in with Privy or with a wallet signature and need no T3N account and no credits. The web server checks the sign-in and calls the gateway for them with one agent's API key, the _sponsor_, which pays. Each person's data is kept in the enclave under an id derived from their login. The contract takes that id only from the sponsor, and the sponsor can never reach a person who signs in with a T3N account of their own.
- **Own T3N wallet.** When the sponsor variables are not set, people sign in with their own T3N wallet and pay for their own calls. The server holds nothing.

What sponsored mode trusts: whoever holds the sponsor key can act for every sponsored person, so the key is a server secret. Policies, payments, history and the model key stay in the enclave either way, and personal data is still redacted before it reaches the model.

| Part                                                | Where                                                 | Holds                                                       |
| --------------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------- |
| Gateway contract (ai-guard, ops-guard, sec-guard)   | T3N                                                   | Policies, decisions, audit, schedules, the sealed model key |
| Web app, `/api/t3n` relay, sponsored `/api/gateway` | Vercel (`apps/web`)                                   | The sponsor's API key and the session secret; no user data  |
| Scheduler runner                                    | Cloudflare Worker with a cron trigger (`apps/runner`) | One agent API key, as a Worker secret                       |
| `thrue-scan` CLI and GitHub Action                  | npm, and the user's own CI (`packages/scan-cli`)      | Nothing: local mode makes no network call                   |
| Postgres, when a feature needs it                   | Neon, from the Vercel Marketplace                     | Non-sensitive data only                                     |
| Document vault files, when built                    | Cloudflare R2                                         | Files encrypted in the browser                              |

## Order of setup

1. **T3N:** deploy the contract, seal the model key, publish the sanctions list, run smoke (section 1).
2. **T3N:** create and fund the agent (section 3a). One agent can be both the sponsor and the runner.
3. **T3N:** make it the sponsor: `pnpm t3n sponsor did:t3n:<agent>` (section 2a).
4. **Vercel:** import the repository and set the variables (section 2).
5. **Cloudflare:** API token, agent secret, deploy the runner (sections 3b and 3c).
6. **GitHub:** add the secrets and variables, then push to main. CI, the self-scan and the runner deploy run on their own (section 4).
7. **Check:** `pnpm e2e:live` against the deployed contract, sign in on the Vercel URL, and watch one runner tick in the Cloudflare logs.

## 1. The contract (operator, once per version)

Keys come from the shell and are never written to the repository.

```sh
export T3N_API_KEY=…            # the operator's T3N key
pnpm contract:build
pnpm t3n deploy                  # registers the version, creates the maps, writes contracts/gateway/deployment.testnet.json
FEATHERLESS_API_KEY=… pnpm t3n seal
pnpm t3n sanctions <file>        # one address per line
pnpm t3n smoke                   # all three guards once, with invented data
THRUE_TENANT_DID=did:t3n:… pnpm e2e:live   # scan, limits, approval, scheduler; with AGENT_DID and AGENT_API_KEY, the agent too
```

A contract change needs a new `version` in `contracts/gateway/Cargo.toml`.

## 2. Web app on Vercel

Import the repository in Vercel, then set:

- **Root Directory:** `apps/web`, with "Include files outside the root directory" on (the app imports the workspace packages).
- **Framework:** Next.js. Install and build commands stay at their defaults; Vercel reads `packageManager` from the root `package.json` and uses pnpm 10.
- **Node.js version:** 24.
- **Environment variables:**
  - `THRUE_TENANT_DID`: the tenant that runs the gateway contract.
  - `THRUE_SPONSOR_API_KEY` (secret): the sponsor agent's API key. Set it, with the session secret, for sponsored sign-in.
  - `THRUE_SESSION_SECRET` (secret): at least 32 random characters, for example from `openssl rand -hex 32`. Changing it ends every session; the app then signs people in again on their next action.
  - `THRUE_SESSION_SECONDS`: optional, 7200 by default. A session lasts this long and through a reload of the tab. When it ends, the app signs in again by itself and resends the call: silent with Privy, one signature with a plain wallet. Closing the tab or signing out ends it.
  - `NEXT_PUBLIC_PRIVY_APP_ID`: optional. With it, people sign in with e-mail, Google, a passkey or a wallet through Privy. Without it, they sign with the browser's wallet. It is read when the site is built.
  - `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`: optional. They share the per-person limit (30 calls a minute) across all server instances. Without them each instance counts on its own.
  - `THRUE_SPONSOR_HOSTS`: optional, comma separated. The model providers sponsored people may bring their own key for. They must also be granted in `pnpm t3n sponsor` (section 2a).
  - `T3N_NODE_URL`: optional. The testnet node is the default.

The relay and gateway routes set `maxDuration = 90`, because a model call can take most of a minute. Check that your Vercel plan allows 90 seconds.

### 2a. The sponsor (operator, once, then every 89 days)

```sh
pnpm t3n sponsor did:t3n:<agent>                      # the agent may act for sponsored people, and reach Featherless for them
pnpm t3n sponsor did:t3n:<agent> api.openai.com       # the same, and also the hosts listed (comma separated)
```

The command stores the agent's DID in the gateway's config and grants it, from the operator's own account:

- `safe-llm-call` and `safe-chat` with the model hosts;
- `link-get`, and `link-pay` and `payout-confirm` with `sepolia.base.org`. The public payment page (`/l/<code>`) goes through `/api/links/<code>` and needs no sign-in. The enclave reads each transfer from the chain's RPC itself.

An agent's API key cannot write a grant for itself, and a call needs a grant to reach a host. T3N caps a grant at 90 days, so run the command again before the date it prints. Without it, sponsored model calls and link payments fail with `egress_not_granted`; everything else keeps working.

Payment links take USDC on Base Sepolia, Circle's test token `0x036cbd53842c5426634e7929541ec2318f3dcf7e`. Thrue never holds money: the payer sends straight to the owner's wallet. A transfer is recorded once, and it counts only when the chain shows it: successful, to the link's recipient, after the link was made, with the right amount and from a payer who is not on the sanctions list. A transfer outside these terms is still recorded, as `outside_terms`, because the money did move.

An invoice is a payment link with an `invoice` field: its number, who sends it, who it is billed to, its items and an optional due date. The enclave computes the amount from the items, so the owner cannot give another. It is paid once: a second transfer is recorded as `outside_terms` with the reason `already_paid`, so the owner sees it and can refund it. A payment after the due date still counts; the owner's list marks the invoice overdue until then.

Identity keeps a person's or business's profile sealed per account (`tt-id`); only its owner reads it. A wallet is added only with its `personal_sign` (EIP-191) of a message naming the account, which the enclave checks with secp256k1 recovery, so nobody can claim a wallet they do not hold, and a wallet belongs to one account at a time (`tt-id-wallets`). A proof (`id-prove`) states chosen claims and marks each as `declared` (the owner says so: kind, country, registration, legal name) or `checked` (the enclave verified it: wallet control, sanctions screening of the proven wallets, profile age). A claim that does not hold is refused rather than published as false, and a proof never holds the profile itself. Anyone with its id checks it through `id-verify`, which the sponsor calls for the public page `/id/<id>`; the owner can revoke it. A policy with `verified_wallets_only` refuses any payment line to a counterparty that is not a proven wallet, with the reason `unverified_counterparty`.

After a deploy that adds `id-verify`, run `pnpm t3n sponsor <sponsor DID>` again so the sponsor may call it.

Payroll pays out the same way. A batch is one `guard-action` with up to 100 wallets. Then the owner's wallet sends each line, and `payout-confirm` marks a line paid only for a transfer to that wallet, for that amount, made after the batch was cleared. Only an allowed or approved batch can be paid out. Names stay in the owner's browser.

The sponsor pays for every sponsored call. Watch its balance and fund it from the organisation (section 3a).

**Domain on Cloudflare:** point it at Vercel as **DNS only** (grey cloud). Cloudflare's proxy would cache in front of Vercel's and cuts requests at about 100 seconds.

`/usage` is rendered when the site is built, from `apps/web/public/t3n-usage.json` (`pnpm t3n stats` writes it). Commit the new file and redeploy to update it.

## 3. Scheduler runner on Cloudflare

A contract cannot wake itself. Every five minutes the Worker calls `run-due` for each listed user, as an organisation agent. If the agent is also the sponsor, it asks the contract which sponsored people have something due (`due-users`, which returns ids only) and runs those too; no list is needed for them. The contract decides every run against that user's policy at that moment. A repeated or late tick decides nothing twice.

The Worker uses `@terminal3/t3n-client` only: plain HTTPS, no WebAssembly. Workers cannot compile WebAssembly at run time, so the full SDK would not load there.

### 3a. The runner's T3N agent (once)

The agent is its own T3N identity. Every call it makes is billed to **its own** balance, not the user's.

1. With the operator key, find or create an organisation. Reuse one from `myOrgs()` if there is one.
2. Create the agent with `createAgent(orgDid, 'thrue-runner')` **without** `initialCredits`. `initialCredits` is paid from the organisation's balance, which starts at 0, so the call is refused and nothing is created.
3. Fund it from your own balance: `fundAgent(agentDid, toBaseUnits(100_000))`. One credit is 1,000,000 base units. The node wants about 10,000 credits available before it runs a call, and one call costs tens to hundreds.
4. Save `ORG_DID`, `AGENT_DID`, `AGENT_API_KEY` and the funding state in `my-t3n-app/.env`, which git ignores, so nothing is created or funded twice. The API key is shown only once.
5. Each user allows the agent to "Run scheduled payments" on the Agents page of the web app. That is the grant for `run-due` and nothing else.

### 3b. Cloudflare account (once)

1. Sign in at dash.cloudflare.com. Copy the **Account ID** from the right-hand side of the Workers & Pages overview.
2. Create an API token: My Profile → API Tokens → Create Token → template **Edit Cloudflare Workers**. Limit it to this account. Add R2 edit permission later, when the vault is built.
3. Log in locally, once: `npx wrangler@4 login`, or export `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the shell.
4. Store the agent key as a Worker secret. Wrangler asks for the value, so it never appears in the shell history:

   ```sh
   cd apps/runner
   npx wrangler@4 secret put AGENT_API_KEY
   ```

### 3c. Deploy the Worker

From your machine:

```sh
cd apps/runner
npx wrangler@4 deploy --var TENANT_DID:did:t3n:… --var OWNER_DIDS:did:t3n:…,did:t3n:…
```

Or from GitHub (`deploy-runner.yml`, on every push to main that touches the runner). In the repository settings:

- **Secrets and variables → Actions → Secrets:** `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`
- **Variables:** `THRUE_TENANT_DID`, and `RUNNER_OWNER_DIDS` (comma-separated)
- **Environments:** create `production`. Add required reviewers if a deploy should wait for approval.

`workers_dev = false` in `wrangler.toml`: the Worker has no public URL and runs only on its cron. To see what it did: Workers & Pages → thrue-runner → Logs, or `npx wrangler@4 tail` while it runs.

Adding a user means adding their DID to `OWNER_DIDS` and redeploying, after they have allowed the agent.

To try it locally against T3N:

```sh
CLOUDFLARE_INCLUDE_PROCESS_ENV=true AGENT_API_KEY=… npx wrangler@4 dev --test-scheduled \
  --var TENANT_DID:did:t3n:… --var OWNER_DIDS:did:t3n:…
curl "http://localhost:8787/__scheduled?cron=*/5+*+*+*+*"
```

The log has one line per user, with the number of runs by decision and no amounts or counterparties.

## 4. GitHub

| Workflow            | When                                      | Needs                                                                                                                                                           |
| ------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ci.yml`            | Every push to main and every pull request | Nothing. Runs `pnpm verify`, rebuilds the scan engine, installs the packed CLI in an empty folder, and bundles the runner                                       |
| `thrue-scan.yml`    | Every pull request and push to main       | Nothing. Scans this repository with its own scanner, using `.thrue-scan.json`. SARIF upload runs only on a public repository, unless you have Advanced Security |
| `release-cli.yml`   | A tag `thrue-scan-v<version>`, or by hand | `NPM_TOKEN` to publish, and `"private": true` removed from `packages/scan-cli/package.json`. Without both, it only builds the tarball as an artifact            |
| `deploy-runner.yml` | Push to main that touches the runner      | Secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Variables `THRUE_TENANT_DID` and `RUNNER_OWNER_DIDS`. Skips when the token is missing               |

## 5. Using thrue-scan elsewhere

```yaml
# .github/workflows/scan.yml in another repository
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
      - uses: maulana-tech/thrue-t3/packages/scan-cli@main
        with:
          fail-on: high
```

From a terminal: `npx thrue-scan`, once it is published. Run `npx thrue-scan --help` for options. `--enclave` runs the same rules in the T3N enclave, with a wallet key (`T3N_API_KEY`) or with an agent key (`THRUE_AGENT_KEY` and `THRUE_OWNER_DID`), plus `THRUE_TENANT_DID`.

## Testnet deployments

DIDs and contract ids are public. Keys are never written here.

| Tenant                                             | Contract                                                                                                                                                                                | Code                                                                                                                                                                                                                                                  | Notes                                                                                                                                                                             |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `did:t3n:02153a2434e7972d33573f024aedfc530c76a3a3` | 1379, `0.9.1` (1378 was `0.9.0`, built without documents; 1377 `0.8.0`, 1375 `0.7.0`, 1374 `0.6.0`, 1373 `0.5.0`, 1372 `0.4.0`, 1371 `0.3.2`, 1369 `0.3.1`, 1367 `0.2.0`, 1363 `0.1.0`) | `feat/t3n-guards`: sealed documents, identity and wallet proofs, invoices, saved words to hide, payroll payouts and payment links read from Base Sepolia, private chat (`safe-chat`), sponsored sign-in, scheduler, per-agent limits, multi-file scan | Funded operator account. Agent `did:t3n:b2a1a24b1116f8a38ed2c2d9d734bb269a74df69`, the sponsor and the runner, in organisation `did:t3n:79e48b001b33ead7fdba8567f47a0675fb4a0754` |
| `did:t3n:db79300e2399dde7fc60e2a4570896d0796646d8` | 1364, `0.1.0`                                                                                                                                                                           | `main` before the scheduler                                                                                                                                                                                                                           | About 15,800 credits, too few for regular use                                                                                                                                     |
| `did:t3n:d9f03a1f9a504e0045d8545d5cacb4b6985f537c` | 1361, `0.1.0`                                                                                                                                                                           | First deploy                                                                                                                                                                                                                                          | Nearly out of credit                                                                                                                                                              |
