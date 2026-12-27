# Security tests

## Campaign contract

Tests: `contracts/campaign/src/test.rs` (14) and `scripts/check-views.test.cjs` (10, the view checker's rules). All pass.

| Attack | Result |
|---|---|
| Brand takes the budget back while a creator holds a spot | Refused until the end date and grace time pass |
| Brand turns an entry down after the review time | Refused |
| Anyone but the view checker confirms a target | Refused |
| View checker pays during review, after the grace time, twice, or for a different video | Refused |
| Same video paid twice, in one campaign or across two | Refused |
| Someone enters, leaves, rejects or closes for another wallet | Refused |
| One campaign spends another campaign's money | Not possible, each budget is counted on its own |

Still open: a dishonest or offline view checker, fake views, and junk entries filling spots. See Part A of [TRUST_MODEL.md](TRUST_MODEL.md).

---

# Rule contract: security test report

Contract: `contracts/rule` (wallet rule + contract check), testnet build.
Tests: `contracts/rule/src/security_test.rs`. Run with `cargo test`.

**Result:** 34 of 34 tests pass (16 original + 18 security tests).
- 10 `holds_*` tests: attacks the contract blocks. These must keep passing.
- 8 `finding_*` tests: attacks that still work. They pass because they prove the weakness.
  When a weakness is fixed, its test will start failing and should be rewritten as a `holds_*` test.

## Wallet rule fix (24 Dec 2026)
The contract now fixes two things once, at deploy time, instead of letting each wallet choose them:
- **The token.** `join` only accepts the USDC address given at deploy (`Error::WrongToken` = 10 otherwise).
- **The lowest minimum.** `join` refuses a `min_balance` below the minimum given at deploy (`Error::MinimumTooLow` = 11).
- The window is capped at 120,960 ledgers (7 days), and the deploy minimum must be above 0.

Deploy now takes three values: `--window_ledgers <n> --token <USDC contract> --min_balance <amount>`
(for 5 USDC: `50000000`, since USDC has 7 decimals). The contract already on testnet keeps the old
behaviour until a new one is deployed and `web/config.json` points to it.

## What is safe
| Test | What it proves |
|---|---|
| holds_wallet_cannot_promise_less_than_the_minimum | **Fixed.** Promising 0, a negative amount, or less than the minimum is refused. |
| holds_only_the_usdc_set_at_deploy_is_accepted | **Fixed.** Fake tokens (one that reports a fortune, one that crashes) are refused. |
| holds_window_longer_than_seven_days_is_refused_at_deploy | **Fixed.** A huge window can no longer break every check. |
| holds_zero_minimum_is_refused_at_deploy | **Fixed.** The deployer cannot set a minimum of 0. |
| holds_nobody_can_join_for_someone_elses_wallet | Joining needs the wallet's own signature. |
| holds_outsider_cannot_rerun_or_overwrite_a_decided_wallet | A Fail stays a Fail. Refilling and re-joining does not help. |
| holds_nobody_can_create_a_job_in_someone_elses_name | Creating a code test needs the client's signature. |
| holds_attacker_job_with_same_number_does_not_touch_clients_job | Job numbers are per client, so nobody can hijack yours. |
| holds_wrong_return_type_counts_as_fail | Right number in the wrong type does not pass. |
| holds_developer_contract_cannot_call_back_in | A developer contract cannot call back into the rule contract mid-check. |

## Still open

### High: one balance can be reused
**The same money can pass many wallets.** Only two moments are checked (join and the check), and anyone can choose when to run the check. One person with 100 USDC can run many wallets and move the same 100 USDC into each one just before its check, or keep the wallet empty all week in between. The same balance also counts for every creator's campaign.
Tests: `finding_one_balance_passes_many_wallets`, `finding_balance_can_leave_during_the_week_and_come_back`, `finding_same_balance_counts_for_every_creator`.
**Fix:** checkpoints cannot stop money moving between wallets. The reliable fix is to have the wallet lock (deposit) the amount in the contract for the window and get it back at the check. This changes what the wallet holder does, so it is a product decision.

### Medium: results can be forced or blocked
- **Anyone can run the code check too early.** `check_contract` has no start date. A stranger, or a client who does not want to pay, can run it before the developer is finished, and the Fail is permanent.
  Test: `finding_anyone_can_run_the_check_too_early_and_lock_a_fail`. **Fix:** a "ready" step signed by the developer, or a start ledger in `create_job`.
- **A developer contract can freeze its job on Pending** by using up the whole computing budget, so no Fail is ever recorded.
  Test: `finding_budget_hog_keeps_job_pending_forever`. **Fix:** a deadline per job, after which the client can mark it Fail. The escrow's dispute resolver is the backup.

### Low / known limits
- **Test calls are public, so answers can be memorised.** Treat a Pass as "meets these exact tests". Test: `finding_memorised_answers_pass`.
- **A contract can change after it passes.** Pass is a snapshot. Recording the contract's code fingerprint at check time would show later changes. Test: `finding_contract_can_change_after_passing`.
- **Creators never approve who joins their campaign.** Test: `finding_anyone_can_join_under_any_creator_without_their_ok`.

## Not covered here
The website (`web/`), the Trustless Work escrow setup, and live testnet behaviour. These tests run the contract in Soroban's local test environment.
