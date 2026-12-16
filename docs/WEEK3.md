# Week 3 evidence (Stellar testnet)

Rule contract: `CCGSUWRBVMCA5UC3AEVRYWNKVKGJDNOAQXD6AEEIM4KE4EIHW6ROMRZT`  https://stellar.expert/explorer/testnet/contract/CCGSUWRBVMCA5UC3AEVRYWNKVKGJDNOAQXD6AEEIM4KE4EIHW6ROMRZT
Sample developer contract: `CDT3LKOIAINW2DOE56FHBOCJLWZVAG2OMQAEJUCJ5FCUJYN62PDPK3YN`  https://stellar.expert/explorer/testnet/contract/CDT3LKOIAINW2DOE56FHBOCJLWZVAG2OMQAEJUCJ5FCUJYN62PDPK3YN
Client account: `GD3APUQFJQPL73EAZFYHP7SX47SEYKC6Q3VPZ3LY3MML7PNWVTL4RMG6`

## Contract check (create_job + check_contract)
- Job 1: five correct test calls, check_contract returned Pass (5 of 5 matched).
- Job 2: one wrong expected value, check_contract returned Fail (1 of 2 matched).
- The check was run by the payee account, not the client: anyone can trigger it.

## Wallet rule (join + check_wallet), window 20 ledgers, minimum 5 USDC
- testwallet kept 20 USDC: Pass.
- testwallet3 kept 20 USDC: Pass.
- testwallet2 sent 19 USDC away after joining: Fail.

## Escrow (Trustless Work, earlier test)
- 15 USDC released end to end: 13.46 payee, 1.50 platform fee, 0.04 escrow fee.
- Not yet tested: refund of unspent funds, dispute flow.

## Reproduce
cargo test (16 tests), stellar contract build, then deploy both wasm files and invoke create_job, check_contract, join, check_wallet.
