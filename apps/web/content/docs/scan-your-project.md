# Scan your T3 project in one minute

Before you push or submit, check your repository for leaked keys, personal data and risky payment code. If you build on T3N, you already have what it needs: your T3N key and its test credits.

```flow
Your T3N key :: The developer key from the claim page, in `T3N_API_KEY`.
One command :: `npx thrue-scan --enclave` in your repository.
Findings by line :: Keys, personal data and payment risks, with the value hidden.
Your history :: The call is recorded under your own DID, as counts only.
```

## 1. Run it

```sh
cd your-project
export T3N_API_KEY=…   # the key from https://www.terminal3.io/claim-page
npx thrue-scan --enclave
```

> **Until `thrue-scan` is on npm**, run it from a clone of this repository, from inside your own project:
>
> ```sh
> git clone https://github.com/maulana-tech/thrue-t3 ~/thrue-t3
> (cd ~/thrue-t3 && corepack pnpm@10 install --filter thrue-scan...)
> node ~/thrue-t3/packages/scan-cli/bin/thrue-scan.ts --enclave
> ```
>
> It needs Node 24 or later.

It scans every file git tracks, in batches below 32 KiB, sealed to the enclave. Nothing else is needed: the public Thrue-T3 gateway is the default, and a scan asks for no permission, because it reaches no host outside the enclave.

Without `--enclave`, the same rules run on your machine and nothing is sent anywhere.

## 2. Read the result

```text
pay.ts:1  CRITICAL  PRIVATE_KEY  Private key
    const PRIVATE_KEY = "[PRIVATE_KEY]"
pay.ts:3  HIGH  UNBOUNDED_APPROVAL  Unlimited token approval; approve the exact amount instead
    token.approve(spender, type(uint256).max)
1 files scanned in the T3N enclave: 1 critical, 1 high, 0 medium. Rules 2026-12-23.1.
Recorded in the history of did:t3n:…: …. It holds the counts, never the code.
```

The exit code is 1 when something at `--fail-on` (high by default) or above was found, so it can stop a push or a CI job.

### What it does not flag

Code for EVM chains is full of 32-byte hex values that are not keys. These are left out or reported lower:

- event topics such as `Transfer` and `Approval`, the EIP-1967 proxy slots and the empty-code hash: not reported;
- `bytes32(0)` and `type(uint256).max`: not reported;
- a value named as a hash (`txHash`, `ROLE`, `TOPIC`, `slot`): medium, to check;
- the public test keys of web3.js, Hardhat and Anvil: medium, since anyone holds them;
- a value named as a key (`PRIVATE_KEY`, `signer`, `secret`): critical.

A value after a secret-looking name is not reported when it is a placeholder (`…`), a command, a reference such as `payment.token`, or a contract address.

## 3. Keep it from coming back

- `npx thrue-scan --baseline` adds what is there now to `.thrue-scan.json`, so only new findings fail.
- `--changed-since origin/main` scans only what a branch changes.
- In GitHub, the [action](/docs/scan#in-ci) runs it on every pull request and adds the findings to code scanning.

## When it says

| Message                 | What to do                                                                       |
| ----------------------- | -------------------------------------------------------------------------------- |
| too little credit       | Claim free test credits and use that key. A call needs 10,000 credits available. |
| T3N is busy             | Wait a minute, or scan less with `--changed-since`.                              |
| did not accept this key | Check `T3N_API_KEY`.                                                             |

A clean result means none of these patterns was found, not that the code is safe. See [Scan code](/docs/scan) for every rule.
