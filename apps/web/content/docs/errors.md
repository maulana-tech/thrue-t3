# Errors and limits

A refusal names a **reason code**, a short message and, from the app, the request id. Search this page for the code you got.

## Limits at a glance

| What                      | Limit                                                                        |
| ------------------------- | ---------------------------------------------------------------------------- |
| Quick task                | instruction 4 KiB, text 32 KiB                                               |
| Chat                      | 1 to 40 turns, 32 KiB in all, system 4 KiB                                   |
| Words to hide in one call | 50, of 2 to 100 characters                                                   |
| Hidden words              | 200, of 2 to 100 characters                                                  |
| Documents                 | 50, of 32 KiB of text, name 1 to 120                                         |
| Scan                      | 100 files and 32 KiB per call, paths of 300; the app batches up to 400 files |
| Payroll                   | 100 lines                                                                    |
| Request id                | 8 to 64 letters, digits or dashes                                            |
| Approval                  | waits 24 hours                                                               |
| Schedules                 | 50; names of 1 to 80                                                         |
| Payment links             | 100; codes of 4 to 32                                                        |
| Invoice                   | 1 to 50 items, quantity 1 to 10,000                                          |
| Wallets                   | 10; a signature under a day old                                              |
| Proofs                    | 100; 1 to 10 claims; 1 to 365 days, 30 by default                            |
| Calls per person          | 30 a minute through the app                                                  |
| Session                   | 2 hours, renewed by itself                                                   |

## Everyone

| Code              | Means                                                       | Do                                       |
| ----------------- | ----------------------------------------------------------- | ---------------------------------------- |
| `no_caller`       | the call names no account                                   | sign in                                  |
| `session_expired` | your session ended                                          | the app signs in again on its own        |
| `owner_only`      | an agent tried something only you may do                    | do it yourself, signed in                |
| `invalid_input`   | the input has the wrong shape; the message says which field | fix that field                           |
| `too_large`       | past a size limit above                                     | shorten or split                         |
| `rate_limited`    | too many calls in a minute                                  | the app waits and tries again            |
| `storage`         | the enclave could not reach its storage                     | try again                                |
| `internal`        | something that should not happen                            | try again; report it with the request id |
| `not_sponsor`     | only the operator's server may do this                      |                                          |
| `operator_only`   | only the operator may read usage                            |                                          |

## Ask AI

| Code                                     | Means                                                                |
| ---------------------------------------- | -------------------------------------------------------------------- |
| `redaction_failed`                       | a detected value was still in the outgoing text, so nothing was sent |
| `too_many_values`                        | more values than one call can hold; split the text                   |
| `not_configured`                         | no model key is sealed in the enclave                                |
| `egress_not_granted`                     | the enclave may not reach that provider                              |
| `provider_auth`                          | the provider refused the API key                                     |
| `provider_no_credit`                     | the provider account has no credit                                   |
| `provider_busy`                          | the provider is rate limiting                                        |
| `provider_rejected`                      | the provider refused the request, for example an unknown model       |
| `provider_unreachable`, `provider_error` | the provider did not answer properly                                 |
| `terms_changed`                          | your hidden words changed since you loaded them                      |
| `too_many_terms`                         | more than 200 hidden words                                           |
| `doc_changed`                            | the document changed since you opened it                             |
| `too_many_docs`                          | 50 documents already; delete one                                     |

## Payment decisions

These are not errors: they are the reason a payment was decided as it was.

| Reason                     | Decision                                                         |
| -------------------------- | ---------------------------------------------------------------- |
| `within_policy`            | allowed                                                          |
| `above_approval_threshold` | waits: above your approval limit                                 |
| `agent_needs_approval`     | waits: agents always wait for you                                |
| `no_policy`                | denied: no rules saved                                           |
| `paused`                   | denied: emergency stop is on                                     |
| `screening_unavailable`    | denied: the sanctions list is not loaded                         |
| `currency_not_allowed`     | denied: no limit for this currency                               |
| `sanctioned`               | denied: the address is on the sanctions list                     |
| `counterparty_not_allowed` | denied: not on your allowlist                                    |
| `unverified_counterparty`  | denied: not a proven wallet, and you pay verified wallets only   |
| `above_limit`              | denied: above your deny limit                                    |
| `above_counterparty_limit` | denied: above this counterparty's cap                            |
| `daily_limit`              | denied: past today's maximum                                     |
| `above_agent_limit`        | denied: above the agent's cap per payment                        |
| `agent_daily_limit`        | denied: past the agent's daily maximum                           |
| `duplicate_reference`      | denied: another live payment holds this invoice number or period |
| `approval_expired`         | expired: not approved within 24 hours                            |

## Payments

| Code                | Means                                                  |
| ------------------- | ------------------------------------------------------ |
| `policy_changed`    | your rules changed since you loaded them               |
| `request_id_reused` | this request id belongs to another payment             |
| `already_resolved`  | the payment is not waiting for approval                |
| `not_cleared`       | only an allowed or approved payment can be paid out    |
| `not_on_chain`      | only USDC lines to a `0x` address can be paid on chain |
| `already_paid`      | this line was already paid                             |
| `tx_already_used`   | this transaction was already recorded                  |
| `too_many`          | 50 schedules already                                   |

## Chain readings

Results of reading a transfer from Base Sepolia, for payouts and payment links.

| Code                             | Means                                              |
| -------------------------------- | -------------------------------------------------- |
| `paid`                           | counted                                            |
| `wrong_amount`                   | not the amount, or outside the range               |
| `no_transfer_to_recipient`       | no USDC went to that address                       |
| `before_decision`, `before_link` | the transfer is older than the payment or the link |
| `closed`, `expired`              | the link was closed or had expired                 |
| `several_payers`                 | one transaction paid from several senders          |
| `tx_not_found`, `tx_failed`      | no such transaction, or it failed                  |
| `chain_error`                    | the chain could not be read; try again             |

## Getting paid and identity

| Code                | Means                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------- |
| `code_taken`        | that link code is in use                                                              |
| `too_many_links`    | 100 links already                                                                     |
| `not_found`         | no such link, schedule, request, decision, document, wallet or proof for your account |
| `id_changed`        | your profile changed since you read it                                                |
| `no_profile`        | fill in the profile first                                                             |
| `bad_signature`     | the signature could not be read, or another wallet made it                            |
| `signature_expired` | the signed message is more than a day old                                             |
| `wallet_taken`      | another account proved this wallet                                                    |
| `too_many_wallets`  | 10 wallets already                                                                    |
| `too_many_proofs`   | 100 proofs already                                                                    |
