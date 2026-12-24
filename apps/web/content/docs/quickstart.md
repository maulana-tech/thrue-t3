# Quickstart

You need a browser. Sign in with e-mail, Google or any wallet, and connect your T3N wallet when you have one: until then the app gives you a T3N agent of your own and pays for it.

## 1. Get a T3N wallet

Claim free test credits on the [Terminal 3 claim page](https://www.terminal3.io/claim-page) and import the key into MetaMask. It takes about two minutes: [Your own T3N wallet](/docs/own-wallet) shows each step.

To look around first, open [thrue-seven.vercel.app/app](https://thrue-seven.vercel.app/app) and choose **Look around with sample data**: every page works with made-up figures, and nothing is saved.

## 2. Sign in

Open [thrue-seven.vercel.app/app](https://thrue-seven.vercel.app/app) and choose **Sign in**, then **Connect T3N wallet** on the Overview or in the account menu. Use your browser wallet, or paste your T3N key: it stays in the tab's memory, is never sent to Thrue-T3's server and is not stored. You sign one message; the first time, the app also asks T3N to let the gateway reach the model and the chain for you. **Back to the trial account** returns to the trial without signing out.

To skip the e-mail sign-in altogether, choose **Sign in with your T3N wallet only**.

```sequence
actors: You, Wallet, Browser, Enclave
You -> Browser: Sign in with your T3N wallet
Browser -> Wallet: sign one message
Wallet --> Browser: signature
Browser -> Enclave: each call, encrypted and signed by your wallet
```

Your T3N DID is your account, every call is yours and paid from your own test credits, and no server can call for you.

### Without a T3N wallet

You only choose **Sign in**. You sign in with e-mail, Google or any wallet, and you are given a **T3N agent of your own**: an agent of the operator's organisation, funded with test credits, that only ever acts for you. The enclave keeps that pairing, so you get the same agent each time. Calls to a model or the chain still go through the operator's server agent, which holds the outbound grant. When the trial agents run out, the server agent carries all your calls.

```sequence
actors: You, Browser, Thrue server, Enclave
You -> Browser: Try it without a T3N wallet
Browser -> You: ask your wallet to sign a message
You --> Browser: signature
Browser -> Thrue server: message and signature
Thrue server --> Browser: a session for 2 hours
Thrue server -> Enclave: each call, for your account
```

The message only proves you hold the wallet; it moves nothing. The session lasts two hours and survives a reload. On the trial you cannot allow agents. Switch to your own wallet whenever you like: the Overview page has a **Switch** button.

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
