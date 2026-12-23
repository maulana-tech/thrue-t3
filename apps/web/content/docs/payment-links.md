# Payment links

A payment link is a page anyone can pay you from: for a fixed amount, or any amount within a range you set. The payer pays from their own wallet; the enclave reads the transfer from the chain before it records it.

## Create one

On **Get paid › Payment links**:

| Field          |                                                                                                    |
| -------------- | -------------------------------------------------------------------------------------------------- |
| Code           | the address `/l/<code>`: 4 to 32 lowercase letters, digits or dashes. Must be free (`code_taken`). |
| Title and memo | what the payer sees                                                                                |
| Amount         | a fixed amount, or a minimum and a maximum                                                         |
| Pay to         | your `0x` address                                                                                  |
| Expires        | optional; must be in the future                                                                    |

USDC on Base Sepolia. You can keep up to **100 links**; close or delete old ones to make room.

## What the payer does

```flow
Open :: The payer opens `/l/<code>`. No account needed.
Pay :: **Pay with wallet** sends USDC to your address from their own wallet.
Report :: The page reports the transaction once it is on chain, or they paste a hash.
Checked :: The enclave reads the transfer from Base Sepolia itself.
Counted :: If it meets the link's terms, it counts toward the link.
```

## What counts

A transfer that reached you is **always recorded**: the money moved, so you have to see it. Only a transfer that meets the link's terms is **paid** and counts toward its total.

| Outcome                    | When                                                       |
| -------------------------- | ---------------------------------------------------------- |
| `paid`                     | to you, within the amount or range, while the link is open |
| `wrong_amount`             | not the fixed amount, or outside the range                 |
| `closed`                   | after you closed the link                                  |
| `expired`                  | after the link expired                                     |
| `before_link`              | the transfer is older than the link                        |
| `no_transfer_to_recipient` | the transaction sent nothing to your address               |
| `several_payers`           | one transaction paid you from several senders              |

A transaction can be recorded once, on one link (`tx_already_used`).

## Manage links

Each link shows how many payments it received and how much. **Close** a link to stop it counting new payments; its page then says it is closed. The payments it already received stay listed.
