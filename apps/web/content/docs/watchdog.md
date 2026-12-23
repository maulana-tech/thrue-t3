# Watchdog (coming soon)

> **Not live yet.** This page describes what is planned. Today you can open **Protect › Watchdog** to see what it would raise this week, counted from your own history; alerts and integrations come later.

Watchdog is a security operations view for your account and, for an operator, for the whole gateway. It watches three things (the enclave's audit trail, the system's logs and the enclave itself), raises alerts on rules you set, and sends them to you or to your SOC. Like everything else here, it reads types, counts and codes, never your text.

## What it watches

```cards
Enclave activity | Every guard's audit entry as it is written: redaction stops, denied payments, sanctions hits, approvals left waiting.
System logs | The web server, the scheduler and the T3N node: failed runs, sign-in errors, bursts of `rate_limited`.
Enclave integrity | The contract version, its measurement and its grants; the sponsor's credit balance.
Agents | What each agent called, what was refused, and how close it came to its limits.
```

## How it would work

```sequence
actors: Enclave, Watchdog, Rules, Your SOC
Enclave -> Watchdog: audit entries: types, counts, codes
note Watchdog: plus system logs and integrity checks
Watchdog -> Rules: match against your thresholds
Rules --> Watchdog: an alert, with its evidence
Watchdog -> Your SOC: webhook, Slack, or SIEM
Your SOC --> Watchdog: acknowledged
```

## Signals

Each signal is built from what the enclave already records today.

| Signal                   | From                                         | For example                                                                           |
| ------------------------ | -------------------------------------------- | ------------------------------------------------------------------------------------- |
| Stopped before the model | ai-guard, `redaction_failed`                 | a text still held a detected value after redaction                                    |
| Model failures           | ai-guard, `provider_*`, `egress_not_granted` | a provider key was revoked, or ran out of credit                                      |
| Denied payments          | ops-guard, `denied` with its reason          | five denied payments to one counterparty in an hour                                   |
| Sanctions hits           | ops-guard, `sanctioned`                      | any payment to a listed address                                                       |
| Approvals waiting        | ops-guard, `approval_required`               | a payment waited more than 12 of its 24 hours                                         |
| Critical findings        | sec-guard, counts by type                    | a scan found a private key                                                            |
| Agent activity           | every guard, `agent`                         | an agent called outside its usual hours, or near its daily limit                      |
| Integrity                | the contract registry and grants             | a new contract version, a grant that ends in 7 days, the sponsor under 50,000 credits |
| System                   | the runner and the web server                | a scheduled run failed, or `rate_limited` many times in a minute                      |

## Rules

A rule names a signal, a threshold and a window, and who is told:

```text
when   denied_payments >= 5 within 1h  for the same counterparty
tell   #finance-alerts, and webhook https://soc.example.com/hooks/thrue
level  high
```

Rules are kept in the enclave with your other settings, versioned like your payment rules.

## Where alerts go

- **In the app**: a list of open alerts with their evidence, to acknowledge or close.
- **Webhook**: a signed JSON post to an address you give.
- **Slack** or **e-mail**.
- **SIEM**: Splunk (HEC), Elastic, Datadog, Microsoft Sentinel, or syslog.

## What it will not send

An alert carries the signal, its counts, reason codes, times, the audit reference and, for payments, the request id. It does not carry the text you asked about, the values that were hidden, your documents or your hidden words. A payment alert names the counterparty only if you choose to include it.

## What exists today

| Piece                 | Today                                                                        |
| --------------------- | ---------------------------------------------------------------------------- |
| Your history          | every call, with outcome and counts by type: **Account › Activity**          |
| The weekly preview    | **Protect › Watchdog** counts the signals above from your latest 100 calls   |
| Operator usage events | `pnpm t3n stats` reads them for the `/usage` page                            |
| Runner logs           | one line per person per run, with counts by decision, in the Cloudflare logs |

## Plan

```flow
Preview :: Signals counted from your history, in the app. **Live.**
Alerts in the app :: Rules and thresholds, an alert list to acknowledge.
Integrations :: Webhook, Slack and e-mail.
SOC :: SIEM connectors, operator-wide view, integrity checks.
```

Tell us what your SOC needs on [GitHub](https://github.com/maulana-tech/thrue-t3/issues).
