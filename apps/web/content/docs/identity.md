# Identity and proofs

Keep a profile of your business or yourself sealed in the enclave, prove which wallets are yours, and share a proof of one fact at a time (that you are registered, in a country, not sanctioned) without the rest.

## Three steps

```flow
Profile :: Who you are: a business or a person, legal name, country, registration number.
Wallets :: Add each wallet by signing a message with it.
Proofs :: Choose the facts to prove, and share a link to the proof.
```

## Profile

| Field               |                                         |
| ------------------- | --------------------------------------- |
| Kind                | business or person                      |
| Legal name          | as registered                           |
| Country             | a two-letter code, such as `ID` or `SG` |
| Registration number | optional                                |

Only you read the profile. Saving carries the version you read (`id_changed`).

## Wallets

Anyone can type an address; only its key can sign for it. To add a wallet, your wallet signs a message that names the address, **this account** and the time:

- the signature must be less than a day old (`signature_expired`);
- it must recover to that address (`bad_signature`);
- a wallet can belong to one account: if another account proved it, that account must remove it first (`wallet_taken`).

You can add up to **10 wallets**. A proven wallet can be paid when your counterparty's [payment rules](/docs/payment-rules) ask for verified wallets only.

## Proofs

A proof holds 1 to 10 claims. Each claim is either **declared** (taken from your profile as you wrote it) or **checked** (the enclave verified it).

| Claim                      | Basis                                                                         |
| -------------------------- | ----------------------------------------------------------------------------- |
| Is a business, or a person | declared                                                                      |
| Country is one of…         | declared                                                                      |
| Is registered              | declared                                                                      |
| Legal name is…             | declared                                                                      |
| Controls wallet `0x…`      | checked: the wallet was proven by signature                                   |
| Not sanctioned             | checked: none of your wallets is on the sanctions list. Prove a wallet first. |
| Known for at least N days  | checked: your profile is at least that old (1 to 3,650 days)                  |

A proof is valid for **30 days** unless you choose otherwise, at most a year. You can keep 100 proofs and **revoke** any of them.

## Share a proof

Each proof has a public page, `/id/<proof>`. Anyone with the link can check it, with no account:

```sequence
actors: Counterparty, Proof page, Enclave
Counterparty -> Proof page: open /id/<proof>
Proof page -> Enclave: id-verify
note Enclave: still valid? revoked? whose?
Enclave --> Proof page: the claims and whether each holds
```

The page shows whose account it is about, each claim with its basis, when it was issued and when it expires, or that it was revoked. It shows nothing else from your profile.
