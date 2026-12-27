# Evidence of completion (Stellar testnet)

## Brand campaigns (added 26 December 2026)

**YouTube's answers were simulated in this run.** The contract, the money and every transaction are real testnet activity, but the
view counts were made up by the test script. No real video has been checked yet.

- Contract used for this run: [`CDP7DPZYAIQGO5PBQDLLIOG565Q5PEKCFI524OWBZSIBN3EM6B5ZGCYW`](https://stellar.expert/explorer/testnet/contract/CDP7DPZYAIQGO5PBQDLLIOG565Q5PEKCFI524OWBZSIBN3EM6B5ZGCYW) (review 20 seconds, grace 45 seconds)
- Contract the website uses: [`CDQ2556EQJVM2N37OKVXJMY2I43CDHTK4DKGHTUCUATS3VDIUGFCAIEW`](https://stellar.expert/explorer/testnet/contract/CDQ2556EQJVM2N37OKVXJMY2I43CDHTK4DKGHTUCUATS3VDIUGFCAIEW) (review 10 minutes, grace 1 day)

| Step | Transaction |
|---|---|
| Campaign contract deployed | [Open](https://stellar.expert/explorer/testnet/tx/46673a5829e9d73ad7e470ac035b658b7766538908bd72148f5d78242a562372) |
| Brand posts a campaign: 2 creators, 10 USDC each at 10,000 views. 23 USDC locked | [Open](https://stellar.expert/explorer/testnet/tx/d01385e22b9d2f16060757150bb00cac3c15f9f56f5425a1f4536a83f4b5e863) |
| Brand posts a second campaign that will miss its target. 11.50 USDC locked | [Open](https://stellar.expert/explorer/testnet/tx/8dd8499f462025f9aef9976ad11eb66d3630b36aeaf2e20ac3fdf6a43de746a9) |
| Creator Ann enters with her video | [Open](https://stellar.expert/explorer/testnet/tx/5c45bcef8d08d945725ffe46ba71a2386833ab7ccbe55e274505a1e26c4ec60f) |
| Creator Ben enters the second campaign | [Open](https://stellar.expert/explorer/testnet/tx/ee2c476ea02d5b0d3d6394a8c9d057fcb345b2603e4499b407acc18ec355fa2c) |
| Creator Ben enters the first campaign with an off-brief video | [Open](https://stellar.expert/explorer/testnet/tx/e179889dd19133f1d0207803e5af06a60af1c5607dc874bf59202dcc036b0c30) |
| Brand turns Ben's video down during the review time, with a reason | [Open](https://stellar.expert/explorer/testnet/tx/e02a2e15b4158aaabd18050839a9ed0333a2f600ce2521c48d808cbd1db1ee2b) |
| View checker confirms Ann's video (simulated 10,250 views). 10 USDC to Ann, 1.50 to Fulcrum | [Open](https://stellar.expert/explorer/testnet/tx/b2f2577bd7d44b27ee7e9c4d0b120214dc2078112fdd082e5876e5159795f943) |
| Brand closes the first campaign: 11.50 USDC for the unused spot comes back, no fee | [Open](https://stellar.expert/explorer/testnet/tx/cc2d4a261c97f9e0b8b241f2e1c2585ef0317909ab399d2fbf44c0fa1dab297f) |
| Brand closes the campaign that missed its target: all 11.50 USDC comes back | [Open](https://stellar.expert/explorer/testnet/tx/bfb8a9ca218d82d8685f188ded0e8bce17a4ded939836d3d4e177f03bc9d7aa3) |

Refused in the same run, as they should be:

- A creator entering twice.
- A brand taking the budget back while creators hold spots.
- The view checker paying before the review time is over.
- A brand rejecting after the review time.
- The view checker paying after the grace time.

The campaign screens were also clicked through on testnet (post, enter, turn down, take back, close) with a test signer in
place of a wallet app. Reproduce the run with `node scripts/e2e-campaign.cjs`, about 2 minutes. All steps are in
[evidence-campaign.json](evidence-campaign.json).

---

The rest of this page covers the rule contract and developer payouts.

Full run on 24 December 2026 with new test accounts and test USDC. Every link opens the transaction on a public
explorer. Reproduce it with the commands at the end.

**Contracts**
- Rule contract: [`CAUWHGNGMQG7LDTAYI6FZWDGDXYVHW7Z2XOVZVEUFH6MSQHVPPZMFFEM`](https://stellar.expert/explorer/testnet/contract/CAUWHGNGMQG7LDTAYI6FZWDGDXYVHW7Z2XOVZVEUFH6MSQHVPPZMFFEM)
- Sample developer contract: [`CAFBXAKDAAZZM5ZEQ6BIRIHFKD3UDBCDR6J72XU7AC3RKYUSOZ5BZQRK`](https://stellar.expert/explorer/testnet/contract/CAFBXAKDAAZZM5ZEQ6BIRIHFKD3UDBCDR6J72XU7AC3RKYUSOZ5BZQRK)

**Shortened for the demo:** the two balance checks were 20 ledgers apart (about 2 minutes), not 7 days. The window is
fixed when the contract is deployed. For real use it is 120,960 ledgers. The 7-day case is covered by the automated tests.

## Deliverable 1: rule contract

34 automated tests of the rule contract pass (`cargo test -p fulcrum-rule`), including pass, fail, repeated call and wrong caller for both rules.

### Wallet rule

| Step | Transaction |
|---|---|
| Fan 1 joins the creator | [Open](https://stellar.expert/explorer/testnet/tx/c66f6b19d1a8f2e3e6355bcddd0d395302fec4b5594ca2cd7151f6d36394c165) |
| Fan 2 joins the creator | [Open](https://stellar.expert/explorer/testnet/tx/9d7d52fca4c988c3469fbce00276272b1629720cd94086c89f2f98cca28fc71b) |
| Fan 2 sends 9 USDC away | [Open](https://stellar.expert/explorer/testnet/tx/0fcb3c1087a76a2adf6a41b4afa74a977320badd896d4d3b440f950dfd60d8b5) |
| Anyone checks fan 1 again: Pass, balance kept | [Open](https://stellar.expert/explorer/testnet/tx/6c06eb1c9b26a95aa99eb0093108106da9f59077e81a40ed7fbae39cfeeae6db) |
| Anyone checks fan 2 again: Fail, balance moved | [Open](https://stellar.expert/explorer/testnet/tx/6d62bc7f5e8ce7f9b16aac2fe5b68eca5532ecadbb6568c1a16cf82e2f9448af) |

### Contract check

| Step | Transaction |
|---|---|
| Client saves 5 test calls (job 1) | [Open](https://stellar.expert/explorer/testnet/tx/1f55a8fad54403a991fb927dbda091381ae2a8adc1ffa33cccbf3f79365dbf93) |
| Client saves 2 test calls, one the contract gets wrong (job 2) | [Open](https://stellar.expert/explorer/testnet/tx/dcb8610324c63141c948120aa4d3bfa067248efbca99e091b959466e27ba2e81) |
| Anyone runs the check on job 1: Pass (called by the developer) | [Open](https://stellar.expert/explorer/testnet/tx/146940904b393722582325a338b9d52f2c038ab79ba8305e558cb47cb2e2c587) |
| Anyone runs the check on job 2: Fail (called by the resolver) | [Open](https://stellar.expert/explorer/testnet/tx/305e74960537f6f9e30e555e1e059b4020ce37eac1b3f4f60970b37bd8af2ead) |

## Deliverable 2: payout flow on Trustless Work

All four escrows were created through Trustless Work's own testnet contract. This flow has no custom escrow. Brand campaigns, added later, hold their budget in Fulcrum's own campaign contract.

### Developer job, passed and paid (10% fee)
Escrow [`CASAIK22P3B35KGQ4YQRU5GY5IHKBTIN3NVCP6WEW3X3M24D4S46CN4Z`](https://stellar.expert/explorer/testnet/contract/CASAIK22P3B35KGQ4YQRU5GY5IHKBTIN3NVCP6WEW3X3M24D4S46CN4Z)

| Step | Transaction |
|---|---|
| Escrow created | [Open](https://stellar.expert/explorer/testnet/tx/3888276fcace53a76ade45be222ca855c1cd7fe2722b768df8075968234f9f61) |
| Client funds 20 USDC | [Open](https://stellar.expert/explorer/testnet/tx/750c11fb2a5ea0e78bbbaf5aec3391719e8bef2c2c70061be1537216f71d18d2) |
| Developer submits the result | [Open](https://stellar.expert/explorer/testnet/tx/12ad1dd747ca06b93be3b649e3ead95109d00d8ca0a6433109ca2dedf1c3451c) |
| Client approves after the Pass | [Open](https://stellar.expert/explorer/testnet/tx/fd99e6264a0825b7f6c50518d1faaa0a1956354b4cfb0eb179e42a1abc628677) |
| Developer releases: 17.94 to them, 2.00 fee to Fulcrum, 0.06 to Trustless Work | [Open](https://stellar.expert/explorer/testnet/tx/dc6ad05a377ccbe0aa59ba6ef274742f88853a36b41c5a95d1257850ecee6ed4) |

### Creator campaign, passed and paid (15% fee), with unspent money returned
Escrow [`CA6YQ6DODRY4COIKC7HLGSVTPQWQEVEI3BAVS75JKYHLEZOT4F3LRU2U`](https://stellar.expert/explorer/testnet/contract/CA6YQ6DODRY4COIKC7HLGSVTPQWQEVEI3BAVS75JKYHLEZOT4F3LRU2U)

| Step | Transaction |
|---|---|
| Escrow created | [Open](https://stellar.expert/explorer/testnet/tx/637ebd2935934d96ac032f5a2d574742316fc826926e4f7d67a5d798b4ba100b) |
| Client funds 25 USDC | [Open](https://stellar.expert/explorer/testnet/tx/c9cf1b02c3785096d9a38ccb16e3648db1d5cfa40cd13e5ebd234bdbf51b7882) |
| Creator submits the wallets | [Open](https://stellar.expert/explorer/testnet/tx/a5ab98ad756024f66d0d30d5789140ce332e01d92c6c305d9a2acc817db2fe8a) |
| Client approves after the Pass | [Open](https://stellar.expert/explorer/testnet/tx/6c02e3a0a7e423b6d7afb768a3872ed97fcb794d0bafb8ff83882137e544839e) |
| Creator releases: 16.94 to them, 3.00 fee to Fulcrum, 0.06 to Trustless Work | [Open](https://stellar.expert/explorer/testnet/tx/89df96ef3b4ce1aa9e01a71081dbef6de4ec8e44932d308f0f2611b3b8d6884f) |
| Resolver returns the unspent 5 USDC to the client, less 15.3% fees | [Open](https://stellar.expert/explorer/testnet/tx/fc6ea363179c39a4021567405878f46b184985b7a548769e06125c81117b42f0) |

### Disputed job, settled by the resolver
Escrow [`CDOM7PEFPZJNDZ45ANPC756ZE5BPGXBYIJOFU5GKSTULDSYG7R66VV33`](https://stellar.expert/explorer/testnet/contract/CDOM7PEFPZJNDZ45ANPC756ZE5BPGXBYIJOFU5GKSTULDSYG7R66VV33)

| Step | Transaction |
|---|---|
| Escrow created | [Open](https://stellar.expert/explorer/testnet/tx/c34d10ef2384e56c4e4b482ec7ccc532b45dac3b3436733eaeb216eff89ffd00) |
| Client funds 10 USDC | [Open](https://stellar.expert/explorer/testnet/tx/bbbeec5a54370ae44e54fefe6149b8f41e42806a079638d7cd1db29f66843de1) |
| Client opens a dispute | [Open](https://stellar.expert/explorer/testnet/tx/e2c8f9bbdde2e3e45e57611130305b997bea0dec433fc38bb6fd8b44f5704756) |
| Resolver splits 10 USDC: 8 to the client, 2 to the developer, before fees | [Open](https://stellar.expert/explorer/testnet/tx/0232c303dd189441e839f2c040d0248605fa4da04b9ca2cbae25acf6bffa85ff) |

### Nothing delivered, unspent money returned
Escrow [`CDADRYSW4NVTPHRBFZQIL7OUPX5IQZTK7MVUY4DF553TIZ5H7TPYLVEX`](https://stellar.expert/explorer/testnet/contract/CDADRYSW4NVTPHRBFZQIL7OUPX5IQZTK7MVUY4DF553TIZ5H7TPYLVEX)

| Step | Transaction |
|---|---|
| Escrow created | [Open](https://stellar.expert/explorer/testnet/tx/28206c326e304220e89b4fb559038618c4e007f78685461d9961a92bc2632f1d) |
| Client funds 10 USDC | [Open](https://stellar.expert/explorer/testnet/tx/0d0326594a3eb4a8b0e30e768ee6352b36da3ef4ba61aac8b9c2335729195762) |
| Client opens a dispute | [Open](https://stellar.expert/explorer/testnet/tx/9538df967a6cf41f4869442a9a53e9a82c577674ab07e9e8007166df4d89ef75) |
| Resolver returns the unspent money to the client: 8.97 back, 1.00 and 0.03 kept as fees | [Open](https://stellar.expert/explorer/testnet/tx/f186b1595fd8ef622fb54f8d80698b43bf1761f12d8165a0cbe62b63f89bf091) |

### Refused, as they should be
These were tried in the same run and the contracts said no. A refused call is stopped before it is sent, so it has no transaction.

- A wallet joining twice.
- A wallet promising less than the minimum.
- Checking a wallet before the window ends.
- Running a decided check again.
- Developer releasing before approval.
- Developer approving their own work.

## Deliverable 3: dashboard, trust model and full run

- Dashboard and payout screens: https://abhishek-079.github.io/fulcrum/web/payouts.html
- Trust model, threat model, key management, failure and recovery: [TRUST_MODEL.md](TRUST_MODEL.md)
- Known weaknesses, with tests that prove them: [SECURITY_TESTS.md](SECURITY_TESTS.md)
- Full run: every transaction on this page, also in [evidence.json](evidence.json)

The payout screens were clicked through on testnet from create to release, and through a dispute, using a test signer
in place of a wallet app.

## Test accounts

| Role | Address |
|---|---|
| client | [`GD2TNIPHLDNATPP7CNEV3XIF5VUBR7VWUWF2H6PPENXY36JQKPE6V466`](https://stellar.expert/explorer/testnet/account/GD2TNIPHLDNATPP7CNEV3XIF5VUBR7VWUWF2H6PPENXY36JQKPE6V466) |
| developer | [`GAOEFL6ID5EG55PTPZTJS7WYTX24EJ4F6QDELSDQ4QN2BG3Y4MAAVHNA`](https://stellar.expert/explorer/testnet/account/GAOEFL6ID5EG55PTPZTJS7WYTX24EJ4F6QDELSDQ4QN2BG3Y4MAAVHNA) |
| creator | [`GBGU6HDJEXUJRHSYYDT74UV7UIM5ZRJS5QA5XDFV2UNNAHWTXVXS53XX`](https://stellar.expert/explorer/testnet/account/GBGU6HDJEXUJRHSYYDT74UV7UIM5ZRJS5QA5XDFV2UNNAHWTXVXS53XX) |
| resolver | [`GCBDNBZQLGXMAE5QGFEQEXJF222CHVICA742RMBCOPNFYNP4ER4AAYUC`](https://stellar.expert/explorer/testnet/account/GCBDNBZQLGXMAE5QGFEQEXJF222CHVICA742RMBCOPNFYNP4ER4AAYUC) |
| fan1 | [`GDZ4S2KVYDGQZANEDUPWKH3RQL46Q6V3NTXOBOCNQSYFV4XNHFWLNII6`](https://stellar.expert/explorer/testnet/account/GDZ4S2KVYDGQZANEDUPWKH3RQL46Q6V3NTXOBOCNQSYFV4XNHFWLNII6) |
| fan2 | [`GCSLG4YS4MHNLGR5FDPBTYHOX4QAEQHBJ34H2MS3ARTMRHEI446IW3SG`](https://stellar.expert/explorer/testnet/account/GCSLG4YS4MHNLGR5FDPBTYHOX4QAEQHBJ34H2MS3ARTMRHEI446IW3SG) |
| platform | [`GCUGWN2UI2P27GMXQXYFBPZTLY7FO6BNBMX3CUSXOUB2ZDH64JX77AJZ`](https://stellar.expert/explorer/testnet/account/GCUGWN2UI2P27GMXQXYFBPZTLY7FO6BNBMX3CUSXOUB2ZDH64JX77AJZ) |

## Earlier runs (13 and 16 December 2026)

These used the first version of the rule contract.

| Step | Transaction |
|---|---|
| Escrow created (15 USDC, 10% fee) | [Open](https://stellar.expert/explorer/testnet/tx/24a4ac1c32594ca3ba0175e2031f3cd88af14e5643075066749a93fe60c7935a) |
| Client funds 10 USDC | [Open](https://stellar.expert/explorer/testnet/tx/467605b0493c9e6dea4227101efea7f5acf0df3532ec161f29c7c5051049de6f) |
| Client funds 5 USDC | [Open](https://stellar.expert/explorer/testnet/tx/c54bca5c6e96bf05c6dd19ddc4bc0c06cd72f4e78c1bfad4b6dd11cac5570fd4) |
| Payee submits the result | [Open](https://stellar.expert/explorer/testnet/tx/99c27ee37e067acbdafde46c2d7233e0a81aa2ae95ff7c76aa123ad1562c6301) |
| Client approves | [Open](https://stellar.expert/explorer/testnet/tx/58b6c4fba6da94c907fed364e66059195b9eca8875e89f149eae4ef679b25f21) |
| Payee releases the payment | [Open](https://stellar.expert/explorer/testnet/tx/e15e0f60aad5573dbb62067d1025804f7e5a53ec84b6e072d0346891e674cf2d) |
| testwallet joins | [Open](https://stellar.expert/explorer/testnet/tx/bb588f391a2f685a339e75dced23d20237d1ba692671aa849e9fafb84f85e20d) |
| testwallet2 joins | [Open](https://stellar.expert/explorer/testnet/tx/d638d15e47c8cf956df3276029b08d26074485716c2655c4389abab4edbdfab8) |
| testwallet3 joins | [Open](https://stellar.expert/explorer/testnet/tx/a6ef0e9a2deeef0dd65159b86c3f81c2c9b9bad355b2b0e9201f160f15b744ad) |
| testwallet2 sends 19 USDC away | [Open](https://stellar.expert/explorer/testnet/tx/8b7361dc24bcd7ae3e0199b7f440661913b06df8ea9930a19f1683095afa4d8f) |
| Check testwallet: Pass | [Open](https://stellar.expert/explorer/testnet/tx/b4ec8f31070f626ace3efc9ff7261aeca5024059fef7b7a66454b6f23c7d5714) |
| Check testwallet2: Fail | [Open](https://stellar.expert/explorer/testnet/tx/f10183d4eff1455bb9b1fed271e2e8bc094d60a3754f4888cd12aa182d6e7212) |
| Check testwallet3: Pass | [Open](https://stellar.expert/explorer/testnet/tx/c1e80eec6d01683df5448dd9b914cde1cbfb23aea77348192493e1e5efac4d4b) |
| Client saves job 1 | [Open](https://stellar.expert/explorer/testnet/tx/03b44f0cb891a21af961d151848da012120b3381f00c39861128e519ab82d4cc) |
| Client saves job 2 | [Open](https://stellar.expert/explorer/testnet/tx/fec125ada65a14b85445edec9f12b6f7bacfacc98de465e594e35b7008ba406f) |
| Check job 1: Pass | [Open](https://stellar.expert/explorer/testnet/tx/ed707a92f2fdda6c654209fe94d4001c887f302592119f5c65e04d60375158e8) |
| Check job 2: Fail | [Open](https://stellar.expert/explorer/testnet/tx/db243371824c056bfb7a3e5b0b0f7695c2f6fe38264cd007870f181522c959d2) |

## Reproduce

```
rustup target add wasm32v1-none
cargo test
cargo build --release --target wasm32v1-none
node scripts/e2e.cjs
```

The last command makes new test accounts, runs everything again on testnet in a few minutes, and rewrites
`docs/evidence.json`, `web/payouts.json` and `web/config.json`. It does not rewrite this page.
