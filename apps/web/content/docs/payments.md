# Payments and payroll

Check a payment against your [rules](/docs/payment-rules) before you pay it, approve what waits, and record the transfer once it is on chain. ops-guard decides and keeps a receipt; it never moves money itself.

## The whole path

```flow
Check :: Describe the payment: who, how much, which invoice or period.
Decide :: Allowed, waiting for you, or denied, with the reason.
Approve :: If it waits, you approve or reject it within 24 hours.
Pay :: From your own wallet, in USDC on Base Sepolia.
Record :: Give the transaction hash. The enclave reads it from the chain.
```

## Check a payment

On **Pay › Payments**, the **Check a payment** form takes:

| Field               |                                       |
| ------------------- | ------------------------------------- |
| Vendor or Invoice   | what the payment is for               |
| Pay to              | an address (`0x…`) or a name          |
| Amount and currency | USDC by default                       |
| Reference           | for an invoice, its number (required) |

Each check has a request id of 8 to 64 letters, digits or dashes. Sending the same request again returns the same decision instead of making a second one; sending a different payment under an id already used is refused (`request_id_reused`).

An invoice number, or a payroll period, can be held by one live payment at a time. A second payment for the same invoice is denied (`duplicate_reference`) while the first is allowed or waiting.

## Payroll

**Pay › Payroll** checks a whole pay run as one payment: up to **100 lines** of person and amount, with the **period** (for example `2026-12`) as its reference. The table form adds a line per person, shows the total, and imports a CSV.

The run is decided as a whole: one denied line denies the run, and the result names every line with its reason. The daily maximum counts the run's total.

## Approve or reject

What waits appears under **Waiting for you**, with its amount, counterparty, reason and the time left. **Approve** clears it; **Reject** (behind a confirmation) refuses it. After 24 hours an approval request expires (`approval_expired`) and must be checked again. Only you can approve: an agent gets `owner_only`, and approving something that is no longer waiting gives `already_resolved`.

## Record the transfer

Pay an allowed or approved line from your own wallet, then give its transaction hash.

```sequence
actors: You, Enclave, Base Sepolia
You -> Base Sepolia: send USDC from your wallet
You -> Enclave: payout-confirm: request, line, tx hash
Enclave -> Base Sepolia: read the receipt itself
Base Sepolia --> Enclave: the transfer as recorded
note Enclave: right recipient, right amount, after the decision?
Enclave --> You: paid, or why not
```

The enclave asks the chain itself, so neither the payer nor our server can claim a transfer that did not happen.

| Result                      | Means                                                               |
| --------------------------- | ------------------------------------------------------------------- |
| `paid`                      | the line is recorded as paid                                        |
| `not_cleared`               | the payment is not allowed or approved                              |
| `not_on_chain`              | only USDC lines to a `0x` address can be paid on chain              |
| `wrong_amount`              | the transfer is not the line's amount                               |
| `no_transfer_to_recipient`  | the transaction did not send USDC to that address                   |
| `before_decision`           | the transfer happened before the decision, so it is not this payout |
| `already_paid`              | the line was already recorded                                       |
| `tx_already_used`           | this transaction was already recorded for something else            |
| `tx_not_found`, `tx_failed` | the chain has no such transaction, or it failed                     |

## Decisions

The **Decisions** table lists every payment you checked, newest first, with its decision, reason, rules version and what was paid. It is your receipt: it keeps the counterparty, reference and amount, which is the one place your history holds them.
