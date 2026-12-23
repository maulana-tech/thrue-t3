# Scheduled payments

Rent, salaries and subscriptions: payments that repeat. A schedule does not pay by itself; each time it is due, it is decided against your [rules](/docs/payment-rules) as a new payment, as if you had checked it then.

## Create one

On **Pay › Scheduled**, choose **New schedule**, or the **+** on a day of the calendar:

| Field                    |                                      |
| ------------------------ | ------------------------------------ |
| Name                     | 1 to 80 characters                   |
| Pay to, amount, currency | as for any [payment](/docs/payments) |
| Repeats                  | daily, weekly or monthly             |
| Starts                   | the first run, in UTC                |
| Ends                     | optional; no run after it            |

A monthly schedule keeps its day of the month. In a shorter month it runs on the last day: a schedule for the 31st runs on 28 or 29 February and goes back to the 31st in March.

You can keep up to **50 schedules**.

## The calendar

- **Month**, **Week** and **List** views, with search and filters by repeat and status.
- Each run shows as due, upcoming, paused or done. Hover a run for its details.
- **Drag** the next run to another day to move it. A run cannot be moved into the past.
- Open a schedule to **Pause**, **Resume** or **Delete** it.

All times are UTC.

## Running what is due

```flow
Due :: The schedule's next run time has passed.
Run :: You press **Run what is due**, or the runner does it every five minutes.
Decide :: Each run is checked against your rules on its own.
Next :: The schedule moves to its next run, whatever the decision.
```

- **You**: the bar at the top of the calendar shows how many runs are due, with **Run what is due**.
- **The runner**: a Cloudflare Worker calls `run-due` every five minutes for the people who allowed it. Allow it on the [Agents](/docs/agents) page with **Run scheduled payments**; that grant is for `run-due` and nothing else.

A runner that missed several periods catches up one run at a time, oldest first, and each run is decided on its own, so a missed month does not become one double payment.

Each run's decision appears under **Pay › Payments** like any other: allowed runs can be paid and recorded, runs above your approval limit wait for you.
