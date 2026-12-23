# Who sees what

Thrue-Term keeps the sensitive parts away from the model, but it is honest about everyone else who handles a call. This page lists every party.

## The path of a call

```flow
Your browser :: Sends the call: encrypted for the enclave with your own wallet, or over HTTPS to our server when sponsored.
Our server :: Checks your session and calls T3N for you (sponsored), or relays encrypted bytes (own wallet).
T3N node :: Runs the contract in the enclave and bills the call.
The enclave :: Reads the call, redacts, decides, stores sealed.
The model :: Gets placeholders only, never the values the enclave found.
```

## Every party

| Party                      | Sees                                                                                                            |
| -------------------------- | --------------------------------------------------------------------------------------------------------------- |
| **The enclave**            | everything, for the length of one call                                                                          |
| **The model provider**     | the text with placeholders, and **anything the detectors missed**; its own API key                              |
| **Our server, sponsored**  | your requests and their answers while it passes them on, timing, sizes and IP addresses. It keeps none of them. |
| **Our server, own wallet** | encrypted bytes, timing, sizes and IP addresses                                                                 |
| **The T3N node operator**  | that an account called the contract, credits used, and labels: guard, kind of text, outcome, counts             |
| **Us, as the tenant**      | the sealed model key, settings and stored rows, because T3N lets a contract's owner open its own storage        |
| **An agent you allowed**   | the answers to the calls it makes; nothing you stored                                                           |
| **Anyone with a link**     | a payment link's title, amount and status; a proof's claims and whether they hold                               |

## What is stored, and where

| What                              | Where                           | Holds                                                           |
| --------------------------------- | ------------------------------- | --------------------------------------------------------------- |
| Rules, schedules, links, invoices | the enclave, under your account | what you entered                                                |
| Documents, hidden words, identity | the enclave, under your account | what you entered; never in a log or a label                     |
| History                           | the enclave, under your account | time, guard, kind, outcome, counts by type. No text.            |
| Payment receipts                  | the enclave, under your account | counterparty, reference and amount, so an approver can see them |
| Chats                             | **this browser only**           | your conversations; never on a server                           |
| Your model's API key              | nowhere                         | sent encrypted with each call, used, and dropped                |
| A GitHub token for scanning       | this page's memory only         | sent to `api.github.com` only                                   |

## What sponsored mode trusts

Whoever holds the sponsor key can act for every sponsored person, so the key is a server secret. The contract accepts a sponsored call only from that key, and takes your account id only from it. Your rules, payments, history and model key stay in the enclave either way, and personal data is still redacted before it reaches the model.

If you do not want our server to see your requests, sign in with [your own T3N wallet](/docs/own-wallet).

## What we cannot promise

- **Detection is a safeguard, not a guarantee.** A value that matches no pattern reaches the model as written. List names under [Hidden words](/docs/hidden-words).
- **The model sees the structure of your text**: what kind of document it is and what is asked, with placeholders where the values were.
- **Receipts are not signed yet.** The network does not offer signing to contracts like this one so far; each receipt has a fingerprint tied to the call.
- **ops-guard does not move money.** You pay from your own wallet; the enclave reads the transfer from the chain.
- This is a **testnet prototype**. Do not use real customer data.
