# Escrow roles (Trustless Work, testnet)

Role names are from the Trustless Work docs. Who holds each role in a Fulcrum job:

| Escrow role | Fulcrum wallet | Why |
|---|---|---|
| Depositor | Client | Funds the escrow |
| Approver | Client | Approves only after the rule contract shows a pass |
| Service Provider | Payee (creator or developer) | Submits the result and marks the milestone done |
| Receiver | Payee | Gets the money |
| Release Signer | Payee | Submits the release transaction themselves once approved |
| Dispute Resolver | Wallet chosen by client and payee for that job | Built-in fallback if they disagree |
| Platform Address | Fulcrum fee wallet | Collects the fee (15% creator campaigns, 10% developer jobs) |

Every signature happens in the user's own wallet (Stellar Wallets Kit). Fulcrum holds no keys.

## Week 1 checks (to confirm against a real escrow)
1. Can the payee be Release Signer, Receiver and Service Provider at once?
2. Does the platform fee apply as expected on release?
3. How is unspent money returned to the client?
4. Can a dispute resolver be set per escrow?

## Testnet accounts needed
platform, client, payee, resolver, test-wallet (5 accounts, funded from friendbot).
Keep secret keys out of the repo (`.gitignore` already excludes `.env` and `*.secret`).
