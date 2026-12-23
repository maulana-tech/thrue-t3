# Your own T3N wallet

The main way in is your **own T3N wallet**: your wallet signs every call, your DID is your account, you pay for your own calls with free test credits, and no server acts for you. Without one, you can start on the **trial**, where the operator's server calls the enclave for you with its own agent and pays.

## Which one to choose

|                      | Trial                               | Your own T3N wallet                     |
| -------------------- | ----------------------------------- | --------------------------------------- |
| You need             | any browser wallet, or Privy        | a T3N developer key in a browser wallet |
| Who pays for calls   | the operator                        | you, with free test credits             |
| Who can call for you | the operator's server, with its key | only your wallet, and agents you allow  |
| Allow agents         | no                                  | yes                                     |
| Your account         | derived from how you signed in      | your T3N DID                            |

## 1. Claim test credits

Open the [Terminal 3 claim page](https://www.terminal3.io/claim-page) and sign in with your work e-mail. You get a developer key that already holds the credits. The credits are free and have no value outside the testnet.

> The key is shown **once**. Save it in a password manager before you leave the page.

## 2. Add that key to your browser wallet

The credits belong to the new key, not to a wallet you already have. In MetaMask, open the account list, choose to add an account, then import it with its private key.

Use this account for testing only and never send money to it. Type the key into your wallet and nowhere else. Thrue-Term will never ask you for it.

## 3. Sign in

```sequence
actors: You, Wallet, Browser, T3N
You -> Browser: Sign in with your T3N wallet
Browser -> Wallet: sign one message
Wallet --> Browser: signature
Browser -> T3N: let the gateway reach the model and chain
note T3N: a grant for 90 days
Browser -> T3N: calls, encrypted for the enclave
```

Choose the imported account in your wallet, open the app, choose **Sign in with your T3N wallet** and sign one message. The first time, the app also asks T3N to let the gateway reach the model and the chain for you; calls on your own data need no permission. That permission lasts 90 days; the app asks again when it ends.

Calls go from your browser, encrypted for the enclave, through a relay that cannot read them, to the T3N node. The relay only exists because the node refuses requests from other web sites.

## 4. Try a guard

Start with [Scan code](/docs/scan): it needs no setup. For payments, write your [payment rules](/docs/payment-rules) first, because everything is refused until you do. Use invented data only.

## If something goes wrong

### It says I have too little credit

A call needs 10,000 credits available, although it uses far fewer. Check that your wallet is set to the account you imported, not to your usual one.

### No browser wallet found

Install a wallet extension such as MetaMask, then reload the page. Phone browsers without a built-in wallet do not work.

### It asks me to sign again

The permission for the gateway lasted 90 days and ended, or you changed account in your wallet. Sign once more.
