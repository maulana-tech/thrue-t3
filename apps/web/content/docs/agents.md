# Agents

An agent is a program with its own T3N identity: a bot in your CI, an assistant, the scheduler. You allow it to act for you for a set number of days, and only for what you chose. It calls the enclave with its own key and pays for its own calls.

## What an agent may do

| Permission             | Function        | It can                                                      |
| ---------------------- | --------------- | ----------------------------------------------------------- |
| Ask a model            | `safe-llm-call` | run a quick task, with your hidden words hidden             |
| Chat                   | `safe-chat`     | hold a conversation, hidden the same way                    |
| Scan code              | `scan`          | scan code, for example in CI                                |
| Request payments       | `guard-action`  | ask for a payment, decided by your rules and its own limits |
| Run scheduled payments | `run-due`       | run your schedules when they are due                        |

An agent can **never** read or change your rules, documents, hidden words, identity, links or history, and can never approve a payment. Any such call is refused with `owner_only`.

## Allow an agent

> Allowing an agent needs a grant signed by **your own T3N wallet**. If you are on the trial (signed in without a T3N wallet), the Agents page explains this and asks you to sign in with a T3N wallet first. Schedules still run when you press **Run what is due**.

On **Account › Agents**, choose **Allow an agent**:

1. Paste the agent's DID: `did:t3n:` and 40 hex characters.
2. Tick what it may do.
3. Choose for how long: 1, 7, 30 or 89 days. T3N caps a grant at 90 days, and the window starts a minute early.
4. Press **Allow for N days**.

To change an agent, choose **Change**: T3N merges grants, so the old grant is removed and the new one written in its place. To stop an agent at once, remove it.

## How a request from an agent is decided

```sequence
actors: Agent, Enclave, You
Agent -> Enclave: guard-action: pay 120 USDC to 0xabc…
note Enclave: your grant: may it ask? still valid?
note Enclave: your rules, then the agent's own caps
Enclave --> Agent: allowed, waiting, or denied
Enclave -> You: if waiting: shown under Waiting for you
You -> Enclave: approve or reject
```

Set the agent's own limits under [Payment rules › Per agent](/docs/payment-rules#per-agent): a cap per payment and a daily maximum. Turn on **Agents always wait for me** to make every request wait for you.

## Connect an agent

The agent uses the T3N SDK with its own API key, and calls the gateway contract naming you as the user it acts for. It needs your DID and the tenant's contract name, both shown on the Agents page. Its calls are written to your history as made by that agent.
