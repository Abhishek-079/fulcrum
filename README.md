# Fulcrum

Pay creators and freelance developers only for results the Stellar chain can prove. Testnet only.

- `contracts/rule`: Soroban rule contract (Rust). Wallet rule and contract check.
- `docs/ROLES.md`: escrow role map for Trustless Work.

## Status
Week 1: workspace, contract interface and escrow role map (tested on Trustless Work, see docs/ROLES.md).
Week 2: wallet rule (`join`, `check_wallet`, `wallet_outcome`) implemented with 8 passing tests. The contract check comes in Week 3.

## Build
```
cargo test
```
