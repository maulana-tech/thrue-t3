# Payment rules

Your rules decide every payment before it can be paid: one you check by hand, a payroll run, a scheduled payment, or a request from an agent. Nothing is paid without them: with no rules saved, every payment is denied (`no_policy`).

Open **Protect › Payment rules**. Change anything, then **Save** in the bar at the bottom; **Discard** puts back what is saved.

## How a payment is decided

The checks run in this order. The first that fails decides.

```flow
Emergency stop :: Rules paused: **denied** (`paused`).
Screening :: The sanctions list is not loaded: **denied** (`screening_unavailable`).
Each line :: Currency without a limit, sanctioned, not on the allowlist, unproven wallet, above the deny limit or the counterparty's cap: **denied**.
Totals :: Above the daily maximum, or the agent's own caps: **denied**.
Approval :: Above the approval limit, or an agent when agents must wait: **waits for you**.
Otherwise :: **Allowed** (`within_policy`).
```

A payment is one of three things:

| Decision              | Means                                                          |
| --------------------- | -------------------------------------------------------------- |
| **Allowed**           | within your rules; it can be paid                              |
| **Approval required** | waits for you on **Pay › Payments** for 24 hours, then expires |
| **Denied**            | refused, with the reason and the line that caused it           |

## Who can be paid

- **Allowlist**: the counterparties that may be paid. An address (`0x…`) for payments on chain, or a name for invoices. Case and spaces do not make a different counterparty: `PT Contoh Maju` and `ptcontohmaju` are the same.
- **Verified wallets only**: pay only wallets whose holder proved control of them on their [identity](/docs/identity). A name cannot be proven, so with this on, names are refused (`unverified_counterparty`).

Every line is also checked against the operator's sanctions list. A listed address is denied (`sanctioned`) whatever your allowlist says.

## How much

One row per currency, in its smallest unit (cents) under the hood, shown as amounts:

| Field             | Above it                                                                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **Approve above** | the payment waits for your approval                                                                                                         |
| **Deny above**    | the payment is always denied (`above_limit`)                                                                                                |
| **Daily maximum** | the day's allowed and approved total, in UTC, may not pass it (`daily_limit`). This stops a large payment from being split into small ones. |

A currency with no row cannot be paid (`currency_not_allowed`).

## Per counterparty

A tighter cap for one counterparty in one currency: above it, a payment to them is denied (`above_counterparty_limit`), even if it is below your general limit.

## Per agent

For each [agent](/docs/agents), in each currency:

- **Max per payment**: above it, the agent's request is denied (`above_agent_limit`).
- **Daily maximum**: what the agent may get allowed or approved in one UTC day (`agent_daily_limit`).

**Agents always wait for me** makes every request from an agent wait for your approval, however small (`agent_needs_approval`). An agent without a row has only your general limits.

## Emergency stop

Turn on **Stop all payments** to deny everything at once (`paused`), including schedules and agents, until you turn it off.

## Versions

Each save is a new version, and every decision records the version it was made under. A save carries the version you loaded; if the rules changed since (another tab, another device), it is refused with `policy_changed` and you load them again.

Only you can read or change your rules. An agent gets `owner_only`.
