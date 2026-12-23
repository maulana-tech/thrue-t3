# Invoices

An invoice is a payment link with a number, line items and a due date. Its amount is the total of its items, it is paid once, and it is marked paid only when the enclave reads the transfer from the chain.

## Create one

On **Get paid › Invoices**, choose **New invoice**:

| Field    |                                                                                      |
| -------- | ------------------------------------------------------------------------------------ |
| Number   | for example `INV-2041`; spaces around it are trimmed                                 |
| From     | your name or business, as it should read on the invoice                              |
| Bill to  | your client                                                                          |
| Items    | 1 to 50, each with a description, a quantity of 1 to 10,000 and a unit price above 0 |
| Due date | optional                                                                             |
| Notes    | optional, for example payment terms                                                  |
| Pay to   | the `0x` address that receives the USDC                                              |

The total is worked out from the items, in the enclave as well as on the page. You cannot give an invoice a separate amount (`invalid_input`), so the total a client pays is always the one the items add up to.

## Send it

Each invoice gets a page at `/l/<code>`. Send that address to your client; they need no account.

## How it is paid

```sequence
actors: Client, Pay page, Enclave, Base Sepolia
Client -> Pay page: open /l/<code>
Pay page -> Enclave: read the invoice
Enclave --> Pay page: items, total, due date, status
Client -> Base Sepolia: send the total in USDC from their wallet
Client -> Pay page: the transaction hash
Pay page -> Enclave: link-pay with the hash
Enclave -> Base Sepolia: read the receipt itself
note Enclave: to you? the total? after the invoice? not used before?
Enclave --> Pay page: paid
```

Anyone may report a transfer: the chain decides, not the person reporting it. A transaction can be recorded once (`tx_already_used`).

## Statuses

| Status  |                                                             |
| ------- | ----------------------------------------------------------- |
| Unpaid  | waiting for a transfer                                      |
| Overdue | unpaid and past its due date                                |
| Paid    | a transfer of the total, to you, after the invoice was made |
| Void    | you closed it                                               |

The list filters by status and shows what is outstanding.

A transfer that reached you but does not match (the wrong amount, after you closed the invoice, before it was made) is still **recorded**, because the money moved and you have to see it, but it does not mark the invoice paid. See [Payment links](/docs/payment-links#what-counts) for every case.
