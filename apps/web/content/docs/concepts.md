# Core concepts

## The enclave

An enclave is a sealed part of a processor (Intel TDX here) that the people who run the machine cannot look into. The T3N network runs contracts in enclaves and keeps each contract's storage encrypted with keys only the enclave holds. Thrue-Term is one such contract, `thrue-gateway`.

## The contract

All three guards, the documents, the invoices and the identity live in one Rust contract compiled to WebAssembly. Every function checks who is calling, validates its input, and returns either a result or a refusal with a reason code such as `owner_only` or `too_large`. See [Contract functions](/docs/functions) and [Errors and limits](/docs/errors).

The contract is versioned. The testnet runs `0.9.1`, deployment `1379`.

## Your account

Each person has their own space in the enclave, keyed by an id derived from how they signed in. Everything you keep (rules, documents, hidden words, schedules, links, identity) is stored under that id and read only for you.

| Who calls                     | How the contract knows you                                                                                       |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| You, signed in to the app     | The operator's server calls for you, naming your id. The contract accepts that only from the operator's own key. |
| You, with your own T3N wallet | Your wallet signs the call; your DID is your id.                                                                 |
| An agent you allowed          | The agent's own key, plus your grant naming the functions it may call and until when.                            |

## Placeholders

When text goes to a model, each detected value is replaced by a placeholder made of its type and a number: `{{T3_REDACT_IBAN_1}}`, `{{T3_REDACT_EMAIL_2}}`, `{{T3_REDACT_CUSTOM_1}}` (a hidden word). The same value gets the same placeholder everywhere in one call, so the model can still say "pay `{{T3_REDACT_IBAN_1}}` the amount `{{T3_REDACT_AMOUNT_1}}`".

On the way back, the enclave swaps placeholders for the real values in one pass. Two exceptions keep you safe:

- a placeholder inside a link or an image address stays a placeholder (**withheld**), because showing the real value there would send it to whoever owns the address;
- a placeholder the model made up (**unresolved**) stays as written.

The answer tells you how many of each there were.

## Kinds of text

| Kind    | Hides                                    | Keeps                                         | Model is told                         |
| ------- | ---------------------------------------- | --------------------------------------------- | ------------------------------------- |
| General | personal data, secrets, wallet addresses | amounts                                       | a careful, helpful assistant          |
| Invoice | the same, and **amounts**                |                                               | it helps a finance team with invoices |
| Payroll | the same, and **amounts**                |                                               | it helps with payroll data            |
| Code    | personal data and secrets                | amounts, wallet addresses (usually contracts) | it reviews code for payment risks     |

## Agents

An agent is a program with its own T3N identity. You allow it on the [Agents](/docs/agents) page: which functions, for how many days. It can ask a model, scan code, request a payment or run your schedules, and nothing else. It can never read your documents, your hidden words, your rules or your history, and never approve a payment.

## The history

Every call writes one entry to your history: when, which guard, the kind of text, the outcome and counts by type (`IBAN 2`, `EMAIL 1`). It never holds the text itself. Payment receipts are the exception: they keep the counterparty, reference and amount. Open **Account › Activity** to read it.

## Versions and conflicts

Things you edit (rules, hidden words, documents, the identity profile) carry a version. Saving sends the version you read; if someone saved in between, for example in another tab, the save is refused (`policy_changed`, `terms_changed`, `doc_changed`, `id_changed`) and you load the newer one instead of overwriting it.
