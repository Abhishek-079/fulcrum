# Roles

## Brand campaigns (campaign contract)

| Role | Who | What they sign |
|---|---|---|
| Brand | The client | Posts the campaign and locks the budget, turns entries down during review, closes and takes back what is left |
| Creator | Whoever enters | Enters with a video, or takes the entry back. Receives the full reward |
| View checker | Fulcrum | Confirms that a video reached its target, which pays the creator |
| Platform | Fulcrum fee wallet | Nothing. Receives 15% on top of each reward paid |

## Developer jobs (Trustless Work escrow)

Role names are from the Trustless Work docs. Who holds each role in a Fulcrum job:

| Escrow role | Fulcrum wallet | Why |
|---|---|---|
| Depositor | Client | Funds the escrow |
| Approver | Client | Approves only after the rule contract shows a pass |
| Service Provider | Payee (the developer) | Submits the result and marks the milestone done |
| Receiver | Payee | Gets the money |
| Release Signer | Payee | Submits the release transaction themselves once approved |
| Dispute Resolver | Wallet chosen by client and payee for that job | Built-in fallback if they disagree |
| Platform Address | Fulcrum fee wallet | Collects the fee (10% developer jobs, 15% for the earlier fan wallet campaigns) |

Every signature happens in the user's own wallet (Stellar Wallets Kit). Fulcrum holds no keys.

## Checks, confirmed on testnet (links in EVIDENCE.md)
1. Can the payee be Release Signer, Receiver and Service Provider at once? Yes.
2. Does the platform fee apply on release? Yes. Trustless Work also takes 0.3%.
3. How is unspent money returned? The dispute resolver sends it back, either by settling a dispute or, after a payout,
   with "withdraw remaining funds". The same fees are taken from it.
4. Can a dispute resolver be set per escrow? Yes.

## Testnet accounts needed
platform, client, payee, resolver, test-wallet (5 accounts, funded from friendbot).
Keep secret keys out of the repo (`.gitignore` already excludes `.env` and `*.secret`).
