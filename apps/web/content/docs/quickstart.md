# Quickstart

You need a browser. Nothing to install, no T3N account and no credits: the app signs you in and pays for your calls.

## 1. Open the app

Go to [thrue-seven.vercel.app/app](https://thrue-seven.vercel.app/app). To look around without signing in, choose **Look around with sample data**: every page works with made-up figures, and nothing is saved.

## 2. Sign in

```sequence
actors: You, Browser, Thrue server, Enclave
You -> Browser: Sign in
Browser -> You: ask your wallet to sign a message
You --> Browser: signature
Browser -> Thrue server: message and signature
note Thrue server: checks the signature
Thrue server --> Browser: a session for 2 hours
Browser -> Thrue server: each call, with the session
Thrue server -> Enclave: the call, for your account
```

The message names the site and the time, and only proves you hold the wallet; it moves nothing. Your account in the enclave is derived from that wallet, so the same wallet always opens the same account. The session lasts two hours and survives a reload; when it ends, the app signs in again on your next action.

> Signing in this way is **sponsored**: the operator's server calls the enclave for you with its own key and pays for the call. If you would rather pay for your own calls with your own T3N wallet, see [Your own T3N wallet](/docs/own-wallet).

## 3. Ask a private question

1. Open **Ask AI › Quick task**.
2. Pick **Reply to an e-mail**, or paste a text with an IBAN, an e-mail address and an amount.
3. Choose **Invoice** as the kind of text, so the amounts are hidden too.
4. Press **Ask**.

The answer comes back with the real values in it, and a count of what was hidden: for example `IBAN 1 · EMAIL 1 · AMOUNT 2`. The model only saw placeholders.

## 4. Set your payment rules

Before anything can be paid, open **Protect › Payment rules** and add:

- who may be paid (an address, or a name for invoices),
- a limit per currency: above what you approve, and above what it is always denied,
- a daily maximum.

Without rules every payment is denied with `no_policy`. See [Payment rules](/docs/payment-rules).

## 5. Where to next

```cards
Documents | Keep a contract sealed and ask about it later. | /docs/documents
Hidden words | Add the names detection cannot guess. | /docs/hidden-words
Payments and payroll | Check a payment, approve it, then record the transfer. | /docs/payments
Agents | Let an agent ask for you, within limits, for a few days. | /docs/agents
```
