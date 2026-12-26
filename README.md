# Fulcrum

Pay creators and freelance developers only for results the Stellar chain can prove. Testnet only.

- [Website](https://abhishek-079.github.io/fulcrum/web/)
- [Payouts dashboard](https://abhishek-079.github.io/fulcrum/web/payouts.html)
- [Evidence: every testnet transaction](docs/EVIDENCE.md)
- [Trust model, threats, keys and recovery](docs/TRUST_MODEL.md)
- [Security tests and known weaknesses](docs/SECURITY_TESTS.md)

## How it works
1. The client sets the rule and locks USDC in a Trustless Work escrow.
2. The rule contract reads the chain and records Pass or Fail. Anyone can run the check.
3. After a Pass, the client approves and the person being paid releases the money.

## What is here
- `contracts/rule`: Soroban rule contract (Rust), with the wallet rule and the contract check.
- `contracts/sample_dev`: a small contract that stands in for a developer's work.
- `web/`: the website. `payouts.html` is the escrow dashboard and payout screens. No server, no build step.
- `scripts/e2e.cjs`: runs the whole flow on testnet and checks every step.
- `docs/ROLES.md`: who holds each escrow role.

## Test
```
cargo test
```
The full testnet run is described at the end of [EVIDENCE.md](docs/EVIDENCE.md).
