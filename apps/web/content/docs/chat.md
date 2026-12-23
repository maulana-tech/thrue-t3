# Chat and quick tasks

Two ways to ask a model, one guard behind both. A **quick task** is one instruction and one text, answered once. A **chat** is a conversation; every message you send is hidden the same way.

## What happens to your text

```sequence
actors: You, Enclave, Model
You -> Enclave: your text, encrypted
note Enclave: detect values, add your hidden words
note Enclave: replace each with a placeholder
note Enclave: final check: anything detected left?
Enclave -> Model: the text with placeholders only
Model --> Enclave: an answer with placeholders
note Enclave: put the real values back
Enclave --> You: the answer, and counts by type
```

If the final check still finds a detected value in the outgoing text, the call stops with `redaction_failed` and nothing is sent. No error ever falls back to sending the original.

## What is detected

| Type                                                                          | For example                                                             |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `IBAN`, `ACCOUNT`, `CARD`                                                     | `DE89 3704 0044 0532 0130 00`, a bank account, a card number            |
| `EMAIL`, `PHONE`                                                              | `rina@example.com`, `+62 812-3456-7890`                                 |
| `ID_NUMBER`                                                                   | national id and tax numbers                                             |
| `WALLET`                                                                      | `0x…` addresses (kept in code)                                          |
| `AMOUNT`                                                                      | `EUR 5,000`, `Rp 12.000.000` (hidden for invoices and payroll only)     |
| `PRIVATE_KEY`, `SEED_PHRASE`, `API_KEY`, `TOKEN`, `JWT`, `PASSWORD`, `SECRET` | keys and credentials                                                    |
| `HIGH_ENTROPY`                                                                | a long random-looking string: a key without a known prefix              |
| `CUSTOM`                                                                      | a word from your [hidden words](/docs/hidden-words) or the one-off list |

Detection follows patterns. A name, a company or a project is not a pattern: list it under [Hidden words](/docs/hidden-words), or under **Also hide, this time only** for a single task.

## Kind of text

Pick the kind that matches the text. It decides whether amounts and wallet addresses are hidden, and what the model is told it is doing.

| Kind    | Amounts | Wallet addresses |
| ------- | ------- | ---------------- |
| General | kept    | hidden           |
| Invoice | hidden  | hidden           |
| Payroll | hidden  | hidden           |
| Code    | kept    | kept             |

## Quick task

1. Write what to do (up to 4 KiB), for example _Draft a polite reminder_.
2. Paste the text (up to 32 KiB), or choose **From documents** to use a saved [document](/docs/documents).
3. Pick the kind of text.
4. Optionally list words to hide this time only, separated by commas.
5. Press **Ask**.

The answer shows what was hidden, how long it took, and buttons to copy it or continue it in a chat.

## Chat

- A conversation holds up to 40 turns and 32 KiB of text in all.
- Conversations are kept **in this browser only**, never on a server. Clearing the browser's data removes them.
- The paperclip in the composer puts a saved document in your message; you type the question below it.
- **Options** holds the kind of text, the words to hide for this conversation, and a link to your saved hidden words.

## Your own model

By default the enclave asks Featherless. Under **Built-in model** you can bring any provider that speaks OpenAI's chat format: its address, your API key and a model name.

- Your key is sent encrypted with each call, used inside the enclave, and not stored.
- The provider must be one the operator allowed the enclave to reach; otherwise the call stops with `egress_not_granted`.
- The provider sees the placeholders, never the values, exactly like the built-in model.

## When it fails

| Code                                     | Means                                           | Do                                          |
| ---------------------------------------- | ----------------------------------------------- | ------------------------------------------- |
| `redaction_failed`                       | a detected value was still in the outgoing text | nothing was sent; shorten or split the text |
| `too_many_values`                        | more values than one call can hold              | split the text                              |
| `provider_auth`                          | your provider refused the key                   | check the key                               |
| `provider_no_credit`                     | your provider account is out of credit          | top it up                                   |
| `provider_busy`                          | the provider is rate limiting                   | try again in a minute                       |
| `provider_unreachable`, `provider_error` | the provider did not answer properly            | try again, or switch model                  |
| `not_configured`                         | the built-in model has no key sealed            | the operator runs `t3n seal`                |

Every attempt, successful or not, writes one entry to your history with the counts.
