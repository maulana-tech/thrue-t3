# Cards

Company cards for spending: each card has a budget, limits, the merchants it may pay and the categories it may be used for. The enclave authorizes every spend against the card's rules and holds its amount. The card account then pays the merchant in USDC, and the spend counts as paid only when the chain shows that exact transfer.

A card can belong to a person or to an **agent**: the agent can spend on that card alone, within its rules, and never approve, pay or change it.

## How the money moves

```sequence
actors: Company, Card account, Enclave, Merchant
Company -> Card account: deposit USDC
Card account --> Enclave: the chain shows it, the deposit counts
Company -> Enclave: give a card a budget, limits, merchants
Enclave -> Enclave: a spend is checked and held
Card account -> Merchant: pays the exact amount
Merchant --> Enclave: the chain shows it, the spend is settled
```

| Step        | What happens                                                                                                                                                                                                    |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Set up      | Name the **card account**: a wallet you hold, used only for the cards, such as a second MetaMask account.                                                                                                       |
| Deposit     | Send USDC to the card account from another wallet. It counts once the enclave reads it on Base Sepolia.                                                                                                         |
| Budget      | Give a card a budget out of the free money. Lower it, or close the card, to give the rest back.                                                                                                                 |
| Spend       | You or the card's agent ask to spend. The enclave authorizes and holds it, sends it to you, or declines it.                                                                                                     |
| Approve     | A spend above the card's **approve above** waits for you. Approving keeps the hold; declining frees it.                                                                                                         |
| Pay or send | **Pay** on a card: the enclave checks the rules, then the card account sends the USDC to the shop, supplier or person, and the spend settles once the chain shows it. **Authorize only** holds it to pay later. |
| Withdraw    | Send money no card claims from the card account to another wallet. It is recorded once the chain shows it.                                                                                                      |
| Report      | Paid spends are your expense report: add notes, and download them as CSV.                                                                                                                                       |

The enclave never holds a key: T3N gives tenant contracts no signing key, so it cannot move money itself. It decides, holds and checks; the card account's own wallet signs each payment.

## A card's rules

| Rule              | Effect                                                                   |
| ----------------- | ------------------------------------------------------------------------ |
| Budget            | What it can spend in all, held and paid together                         |
| Per spend         | The most one spend can be                                                |
| Per day, month    | Held and paid spends of the day or calendar month, UTC                   |
| You approve above | Above this, a spend waits for you                                        |
| Merchants         | `0x` addresses it may pay, with a name. Empty: any merchant              |
| Categories        | software, cloud, ads, travel, meals, office, services, other. Empty: any |
| Agent             | The one agent that may spend on it                                       |

Every merchant is screened against the sanctions list, also when the card allows any merchant. A frozen card declines every spend until you unfreeze it; a closed card gives back what it did not spend and cannot be opened again. A card with held spends cannot close: pay or void them first.

## Why a spend is declined

Declined spends are kept, so you see what was tried.

| Reason                 | When                                                  |
| ---------------------- | ----------------------------------------------------- |
| `card_frozen`          | the card is frozen                                    |
| `sanctioned_merchant`  | the merchant is on the sanctions list                 |
| `merchant_not_allowed` | the card lists merchants, and this is not one of them |
| `category_not_allowed` | the card lists categories, and this is not one        |
| `over_per_spend`       | above the card's limit for one spend                  |
| `over_daily`           | the day's spends would pass the daily limit           |
| `over_monthly`         | the month's spends would pass the monthly limit       |
| `over_budget`          | above what is left of the card's budget               |
| `card_account_short`   | the card account does not hold enough                 |

## What the chain must show

| Transfer   | Counts when                                                                       | Otherwise                                               |
| ---------- | --------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Deposit    | USDC to the card account, from another account, after the card account was set up | recorded as `outside_terms`, not counted                |
| Withdrawal | USDC from the card account to the address you name                                | `not_from_card_account`                                 |
| Settlement | from the card account to the spend's merchant, the exact amount, after the spend  | `not_from_card_account`, `wrong_amount`, `before_spend` |

Each transaction counts once (`tx_already_used`), for a card or anything else in the gateway. A withdrawal that takes more than was free is still recorded, because the money moved: the page then asks you to lower a budget or deposit the difference.

## Let an agent spend

1. Create the card, with the agent's DID under **Agent** and the limits it should keep to.
2. On **Agents**, give that agent **Spend on its card**, **See its card** and **See its card's spends**.
3. The agent calls `card-spend` with your DID as owner:

```json
{
  "request_id": "infra-2026-12-24-01",
  "card": "card-1b8d04e6aa",
  "merchant": "0x5d1e2c3b4a5f6e7d8c9b0a1f2e3d4c5b6a7f8e9d",
  "amount_minor": 14800,
  "category": "cloud",
  "memo": "Nightly batch"
}
```

The answer is the spend: `authorized`, `pending_approval` or `declined` with its reason. Sending the same `request_id` again returns it, which is how the agent learns that you approved it. An agent cannot spend on another card (`not_your_card`), and cannot approve, pay, void or change a card (`owner_only`).
