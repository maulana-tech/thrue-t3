# Introduction

Thrue-Term lets a finance team use a language model, pay people and get paid without handing the sensitive parts to anyone. The work happens inside a confidential enclave on the [Terminal 3](https://www.terminal3.io) network, so the rules are kept by the contract that runs there, not by a prompt, a browser or our server.

```cards
Quickstart | Sign in and ask your first private question in five minutes. | /docs/quickstart
Core concepts | The enclave, the contract, your account, placeholders and agents. | /docs/concepts
Chat and quick tasks | What is hidden, how the model answers, and what comes back. | /docs/chat
Payment rules | Allowlists, limits and approvals that every payment goes through. | /docs/payment-rules
```

## What it does

Thrue-Term is three guards in one contract, and an app built on them.

| Guard         | It                                                                                                                                           | Pages                                                                                          |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| **ai-guard**  | Replaces accounts, amounts, contacts, keys and the names you list with placeholders, asks the model, and puts the values back in the answer. | [Chat](/docs/chat), [Documents](/docs/documents), [Hidden words](/docs/hidden-words)           |
| **ops-guard** | Decides every payment against your rules: allowed, waiting for your approval, or denied. An agent can ask; only you approve.                 | [Payment rules](/docs/payment-rules), [Payments](/docs/payments), [Schedules](/docs/schedules) |
| **sec-guard** | Scans code for leaked secrets, personal data and risky payment patterns. No model is involved.                                               | [Scan code](/docs/scan)                                                                        |

Around them: [invoices](/docs/invoices) and [payment links](/docs/payment-links) read from the chain, an [identity](/docs/identity) you can prove one fact at a time, and [agents](/docs/agents) you allow for a few days.

## The path of one question

```flow
You write :: An e-mail, a payroll table or code, in the app.
The enclave hides :: Detected values and your hidden words become placeholders such as `{{T3_REDACT_IBAN_1}}`.
A final check :: If a detected value is still in the outgoing text, nothing is sent.
The model answers :: It reads and writes placeholders only.
The enclave restores :: The real values go back into the answer, which only you receive.
```

## Three promises

1. **Raw text is never sent to the model.** Every error stops before the text leaves the enclave, and no error falls back to sending it.
2. **Only you can approve a payment or change a rule.** An agent acting for you can ask, and is refused anything it was not allowed.
3. **The history holds types and counts, never your text.** The one exception is a payment receipt, which keeps the counterparty, reference and amount because an approver has to see them.

## What it does not promise

> Detection follows fixed patterns. It is a safeguard, not a guarantee: a value it does not recognise reaches the model as written. Names are hidden only when you list them under [Hidden words](/docs/hidden-words).

- ops-guard decides and keeps a receipt. It does not move money: you pay from your own wallet, and the enclave reads the transfer back from the chain.
- This is a prototype on the T3N **testnet**, paying test USDC on Base Sepolia. Do not use real customer data.

Read [Who sees what](/docs/security) for every party and what it can see.
