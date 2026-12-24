# Contract functions

Every function of `thrue-gateway` 0.9.1. Each takes JSON and returns JSON, or a refusal with a [reason code](/docs/errors).

**Who**: _owner_ means only you, signed in; an agent is refused with `owner_only`. _agent_ means an agent you allowed may call it too. _public_ means anyone.

## Ask AI

| Function        | Who   | Does                                             | Limits                                             |
| --------------- | ----- | ------------------------------------------------ | -------------------------------------------------- |
| `safe-llm-call` | agent | a quick task: hide, ask, restore                 | instruction 4 KiB, input 32 KiB, 50 `redact_terms` |
| `safe-chat`     | agent | one turn of a conversation                       | 1 to 40 turns, 32 KiB in all, system 4 KiB         |
| `terms-get`     | owner | read your hidden words                           |                                                    |
| `terms-set`     | owner | replace them, with `base_version`                | 200 words of 2 to 100 characters                   |
| `doc-list`      | owner | your documents, newest first, without their text |                                                    |
| `doc-get`       | owner | one document and its text                        |                                                    |
| `doc-put`       | owner | add, or edit with `base_version`                 | 50 documents, 32 KiB each, name 1 to 120           |
| `doc-delete`    | owner | remove one                                       |                                                    |

## Payments

| Function          | Who   | Does                                 | Limits                                                 |
| ----------------- | ----- | ------------------------------------ | ------------------------------------------------------ |
| `policy-get`      | owner | your rules and their version         |                                                        |
| `policy-set`      | owner | replace them, with `base_version`    |                                                        |
| `guard-action`    | agent | decide a payment                     | 1 line, or up to 100 for payroll; `request_id` 8 to 64 |
| `resolve-action`  | owner | approve or reject one that waits     | within 24 hours                                        |
| `decisions`       | owner | your decisions, newest first         | paged                                                  |
| `payout-confirm`  | owner | record a transfer for a cleared line | USDC on Base Sepolia                                   |
| `payouts`         | owner | the lines paid on chain              |                                                        |
| `schedule-set`    | owner | add or change a schedule             | 50 schedules                                           |
| `schedule-list`   | owner | your schedules                       |                                                        |
| `schedule-delete` | owner | remove one                           |                                                        |
| `run-due`         | agent | decide every due run, oldest first   |                                                        |

## Cards

| Function           | Who   | Does                                                   | Limits                        |
| ------------------ | ----- | ------------------------------------------------------ | ----------------------------- |
| `card-get`         | agent | the card account and every card; an agent sees its own |                               |
| `card-program-set` | owner | name the card account                                  | only while it holds nothing   |
| `card-set`         | owner | create or change a card, freeze or close it            | 50 cards, 50 merchants each   |
| `card-spend`       | agent | ask to spend on a card                                 | `request_id` 8 to 64          |
| `card-resolve`     | owner | approve, decline or void a spend, or write its notes   |                               |
| `card-confirm`     | owner | record a deposit, withdrawal or settlement             | USDC on Base Sepolia          |
| `card-spends`      | agent | spends, newest first, and the card account's movements | paged; an agent sees its card |

## Getting paid

| Function        | Who    | Does                                 | Limits                                         |
| --------------- | ------ | ------------------------------------ | ---------------------------------------------- |
| `link-create`   | owner  | a payment link or an invoice         | 100 links; code 4 to 32; invoice 1 to 50 items |
| `link-list`     | owner  | your links                           |                                                |
| `link-close`    | owner  | stop a link counting payments        |                                                |
| `link-payments` | owner  | the transfers recorded for a link    |                                                |
| `link-get`      | public | what a payer sees                    |                                                |
| `link-pay`      | public | report a transfer; the chain decides | one link per transaction                       |

## Scan

| Function | Who   | Does                                                   | Limits                                 |
| -------- | ----- | ------------------------------------------------------ | -------------------------------------- |
| `scan`   | agent | scan code for secrets, personal data and payment risks | 100 files, 32 KiB in all, paths of 300 |

## Identity

| Function           | Who    | Does                             | Limits                                    |
| ------------------ | ------ | -------------------------------- | ----------------------------------------- |
| `id-get`           | owner  | your profile, wallets and proofs |                                           |
| `id-set`           | owner  | your profile, with its version   |                                           |
| `id-wallet-add`    | owner  | add a wallet with its signature  | 10 wallets; signature under a day old     |
| `id-wallet-remove` | owner  | remove one                       |                                           |
| `id-prove`         | owner  | issue a proof                    | 1 to 10 claims, 1 to 365 days, 100 proofs |
| `id-proofs`        | owner  | your proofs                      |                                           |
| `id-revoke`        | owner  | revoke a proof                   |                                           |
| `id-verify`        | public | check a proof                    |                                           |

## Account

| Function    | Who      | Does                                                      |
| ----------- | -------- | --------------------------------------------------------- |
| `history`   | owner    | your history, newest first                                |
| `stats`     | operator | usage counts for the `/usage` page                        |
| `due-users` | operator | which sponsored people have schedules due, for the runner |

## Calling it from an agent

An agent calls with its own API key, naming the person it acts for. The call is refused unless that person allowed the agent this function.

```ts
import { agentCall } from '@thrue/t3n/agent'

const call = agentCall({
  apiKey: process.env.AGENT_API_KEY!, // t3n_key_…
  tenantDid: 'did:t3n:02153a2434e7972d33573f024aedfc530c76a3a3',
  ownerDid: 'did:t3n:<the person you act for>',
})

const answer = await call('safe-llm-call', {
  request_id: 'ask-2026-12-23-01',
  preset: 'invoice',
  instruction: 'Draft a polite reminder',
  input: 'Invoice INV-2041 for EUR 5,000 to DE89 3704 0044 0532 0130 00 is due Friday.',
})
```

`agentCall` works in Node, in a browser and in a Cloudflare Worker. It looks up the contract's current version, and waits and tries again when T3N answers `rate_limited`.

> An agent's input goes to the T3N node over TLS; it is not sealed to the enclave the way a signed-in person's call is.
