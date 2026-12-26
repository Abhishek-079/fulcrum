#![cfg(test)]
//! Security tests for the rule contract.
//!
//! Two kinds of test live here:
//! - `holds_*`: an attack that the contract correctly blocks. These must keep passing.
//! - `finding_*`: an attack that currently WORKS. Each one passes today because it
//!   shows the weakness. When the weakness is fixed, the test should fail and be
//!   rewritten as a `holds_*` test. See docs/SECURITY_TESTS.md.
use super::*;
use soroban_sdk::{
    contract, contractimpl, symbol_short,
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    vec, Address, Env, Symbol,
};

// ---------- helpers ----------

/// Lowest minimum a wallet may promise in these tests (in token units).
const FLOOR: i128 = 5;

struct W<'a> {
    env: Env,
    rule: FulcrumRuleClient<'a>,
    usdc: Address,
    creator: Address,
}

fn wallet_env<'a>(window: u32) -> W<'a> {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let usdc = env.register_stellar_asset_contract_v2(admin).address();
    let id = env.register(FulcrumRule, (window, usdc.clone(), FLOOR));
    let rule = FulcrumRuleClient::new(&env, &id);
    let creator = Address::generate(&env);
    W { env, rule, usdc, creator }
}

fn mint(w: &W, to: &Address, amt: i128) {
    StellarAssetClient::new(&w.env, &w.usdc).mint(to, &amt);
}

fn bal(w: &W, who: &Address) -> i128 {
    TokenClient::new(&w.env, &w.usdc).balance(who)
}

fn send(w: &W, from: &Address, to: &Address, amt: i128) {
    TokenClient::new(&w.env, &w.usdc).transfer(from, to, &amt);
}

fn advance(env: &Env, n: u32) {
    env.ledger().with_mut(|l| l.sequence_number += n);
}

// A fake "token" anyone can deploy. It claims every wallet holds a fortune.
#[contract]
pub struct FakeRichToken;
#[contractimpl]
impl FakeRichToken {
    pub fn balance(_e: Env, _id: Address) -> i128 { 1_000_000_000_0000000 }
}

// A fake "token" that works at join, then its owner switches it to crash.
#[contract]
pub struct CrashingToken;
#[contractimpl]
impl CrashingToken {
    pub fn switch_off(e: Env) { e.storage().instance().set(&symbol_short!("off"), &true); }
    pub fn balance(e: Env, _id: Address) -> i128 {
        if e.storage().instance().get(&symbol_short!("off")).unwrap_or(false) { panic!("no") }
        100
    }
}

// ================= Wallet rule =================

#[test]
fn holds_nobody_can_join_for_someone_elses_wallet() {
    let w = wallet_env(WALLET_RULE_LEDGERS);
    let victim = Address::generate(&w.env);
    mint(&w, &victim, 100);
    w.env.set_auths(&[]); // the attacker has no signature from the victim
    assert!(w.rule.try_join(&victim, &w.creator, &w.usdc, &50).is_err());
    assert!(w.rule.try_wallet_outcome(&w.creator, &victim).is_err());
}

#[test]
fn holds_outsider_cannot_rerun_or_overwrite_a_decided_wallet() {
    let w = wallet_env(20);
    let wallet = Address::generate(&w.env);
    mint(&w, &wallet, 100);
    w.rule.join(&wallet, &w.creator, &w.usdc, &50);
    send(&w, &wallet, &Address::generate(&w.env), 90);
    advance(&w.env, 20);
    assert_eq!(w.rule.check_wallet(&w.creator, &wallet), Outcome::Fail);
    // refilling and joining again does not turn the Fail into a Pass
    mint(&w, &wallet, 1000);
    assert_eq!(w.rule.try_join(&wallet, &w.creator, &w.usdc, &50), Err(Ok(Error::AlreadyJoined)));
    assert_eq!(w.rule.try_check_wallet(&w.creator, &wallet), Err(Ok(Error::CheckpointAlreadyDone)));
    assert_eq!(w.rule.wallet_outcome(&w.creator, &wallet), Outcome::Fail);
}

#[test]
fn holds_wallet_cannot_promise_less_than_the_minimum() {
    // Fixed: before, an empty wallet could promise 0 (or -1) and pass.
    let w = wallet_env(20);
    let wallet = Address::generate(&w.env);
    for m in [0_i128, -1, FLOOR - 1] {
        assert_eq!(w.rule.try_join(&wallet, &w.creator, &w.usdc, &m), Err(Ok(Error::MinimumTooLow)));
    }
    assert!(w.rule.try_wallet_outcome(&w.creator, &wallet).is_err());
    // exactly the minimum is fine, and still needs the money to pass
    w.rule.join(&wallet, &w.creator, &w.usdc, &FLOOR);
    advance(&w.env, 20);
    assert_eq!(w.rule.check_wallet(&w.creator, &wallet), Outcome::Fail);
}

#[test]
fn holds_only_the_usdc_set_at_deploy_is_accepted() {
    // Fixed: before, a wallet could name a fake token that reports a fortune,
    // or one that crashes so the record stays Pending forever.
    let w = wallet_env(20);
    let wallet = Address::generate(&w.env);
    let fake = w.env.register(FakeRichToken, ());
    let crashing = w.env.register(CrashingToken, ());
    assert_eq!(w.rule.try_join(&wallet, &w.creator, &fake, &FLOOR), Err(Ok(Error::WrongToken)));
    assert_eq!(w.rule.try_join(&wallet, &w.creator, &crashing, &FLOOR), Err(Ok(Error::WrongToken)));
    assert_eq!(w.rule.token(), w.usdc);
    assert_eq!(w.rule.min_balance(), FLOOR);
}

#[test]
#[should_panic(expected = "window must be between")]
fn holds_window_longer_than_seven_days_is_refused_at_deploy() {
    // Fixed: before, a huge window made every check overflow.
    wallet_env(u32::MAX);
}

#[test]
#[should_panic(expected = "minimum balance must be above 0")]
fn holds_zero_minimum_is_refused_at_deploy() {
    let env = Env::default();
    let usdc = env.register_stellar_asset_contract_v2(Address::generate(&env)).address();
    env.register(FulcrumRule, (20_u32, usdc, 0_i128));
}

#[test]
fn finding_one_balance_passes_many_wallets() {
    // One person with 100 USDC runs 3 wallets. The money hops to whichever
    // wallet is being checked. Anyone can choose when to run a check.
    let w = wallet_env(20);
    let a = Address::generate(&w.env);
    let b = Address::generate(&w.env);
    let c = Address::generate(&w.env);
    mint(&w, &a, 100);
    w.rule.join(&a, &w.creator, &w.usdc, &100);
    send(&w, &a, &b, 100);
    w.rule.join(&b, &w.creator, &w.usdc, &100);
    send(&w, &b, &c, 100);
    w.rule.join(&c, &w.creator, &w.usdc, &100);
    advance(&w.env, 20);
    assert_eq!(w.rule.check_wallet(&w.creator, &c), Outcome::Pass);
    send(&w, &c, &b, 100);
    assert_eq!(w.rule.check_wallet(&w.creator, &b), Outcome::Pass);
    send(&w, &b, &a, 100);
    assert_eq!(w.rule.check_wallet(&w.creator, &a), Outcome::Pass);
    // 3 passes, only 100 USDC ever existed
}

#[test]
fn finding_balance_can_leave_during_the_week_and_come_back() {
    // Only two moments are checked: join and the check. The wallet can be
    // empty for the whole week in between.
    let w = wallet_env(20);
    let wallet = Address::generate(&w.env);
    let stash = Address::generate(&w.env);
    mint(&w, &wallet, 100);
    w.rule.join(&wallet, &w.creator, &w.usdc, &100);
    send(&w, &wallet, &stash, 100);
    advance(&w.env, 19);
    assert_eq!(bal(&w, &wallet), 0);
    send(&w, &stash, &wallet, 100);
    advance(&w.env, 1);
    assert_eq!(w.rule.check_wallet(&w.creator, &wallet), Outcome::Pass);
}

#[test]
fn finding_same_balance_counts_for_every_creator() {
    // One wallet joins 3 creators' campaigns with the same 100 USDC.
    let w = wallet_env(20);
    let wallet = Address::generate(&w.env);
    mint(&w, &wallet, 100);
    let creators = [Address::generate(&w.env), Address::generate(&w.env), Address::generate(&w.env)];
    for cr in creators.iter() {
        w.rule.join(&wallet, cr, &w.usdc, &100);
    }
    advance(&w.env, 20);
    for cr in creators.iter() {
        assert_eq!(w.rule.check_wallet(cr, &wallet), Outcome::Pass);
    }
}

#[test]
fn finding_anyone_can_join_under_any_creator_without_their_ok() {
    // The creator never signs. Strangers can fill a creator's campaign.
    let w = wallet_env(20);
    let stranger = Address::generate(&w.env);
    w.rule.join(&stranger, &w.creator, &w.usdc, &FLOOR);
    let auths = w.env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, stranger); // only the stranger signed
}

// ================= Contract check =================

#[contract]
pub struct GoodDev;
#[contractimpl]
impl GoodDev {
    pub fn add(_e: Env, a: i128, b: i128) -> i128 { a + b }
}

// Developer contract that is not finished yet: answers wrong until "ready".
#[contract]
pub struct UnfinishedDev;
#[contractimpl]
impl UnfinishedDev {
    pub fn finish(e: Env) { e.storage().instance().set(&symbol_short!("ready"), &true); }
    pub fn add(e: Env, a: i128, b: i128) -> i128 {
        let ready: bool = e.storage().instance().get(&symbol_short!("ready")).unwrap_or(false);
        if ready { a + b } else { 0 }
    }
}

// Developer contract that only memorised the published test answers.
#[contract]
pub struct MemorisedDev;
#[contractimpl]
impl MemorisedDev {
    pub fn add(_e: Env, a: i128, b: i128) -> i128 {
        match (a, b) { (2, 3) => 5, (10, 5) => 15, _ => 0 }
    }
}

// Developer contract that works during the check, then is switched off.
#[contract]
pub struct SwitchDev;
#[contractimpl]
impl SwitchDev {
    pub fn break_it(e: Env) { e.storage().instance().set(&symbol_short!("off"), &true); }
    pub fn add(e: Env, a: i128, b: i128) -> i128 {
        let off: bool = e.storage().instance().get(&symbol_short!("off")).unwrap_or(false);
        if off { 0 } else { a + b }
    }
}

// Developer contract that burns all the computing budget.
#[contract]
pub struct HogDev;
#[contractimpl]
impl HogDev {
    pub fn add(e: Env, _a: i128, _b: i128) -> i128 {
        let mut x: i128 = 0;
        loop {
            e.storage().temporary().set(&symbol_short!("x"), &x);
            x += 1;
        }
    }
}

// Developer contract that tries to call back into the rule contract.
#[contract]
pub struct ReentryDev;
#[contractimpl]
impl ReentryDev {
    pub fn add(e: Env, _a: i128, _b: i128) -> i128 {
        let rule: Address = e.storage().instance().get(&symbol_short!("rule")).unwrap();
        let client: Address = e.storage().instance().get(&symbol_short!("cl")).unwrap();
        FulcrumRuleClient::new(&e, &rule).check_contract(&client, &1);
        5
    }
    pub fn setup(e: Env, rule: Address, client: Address) {
        e.storage().instance().set(&symbol_short!("rule"), &rule);
        e.storage().instance().set(&symbol_short!("cl"), &client);
    }
}

// Developer contract that returns the right number in the wrong type.
#[contract]
pub struct WrongTypeDev;
#[contractimpl]
impl WrongTypeDev {
    pub fn add(_e: Env, a: i128, b: i128) -> u32 { (a + b) as u32 }
}

fn job_env<'a>() -> (Env, FulcrumRuleClient<'a>, Address) {
    let env = Env::default();
    env.mock_all_auths();
    let usdc = env.register_stellar_asset_contract_v2(Address::generate(&env)).address();
    let id = env.register(FulcrumRule, (WALLET_RULE_LEDGERS, usdc, FLOOR));
    let rule = FulcrumRuleClient::new(&env, &id);
    let client = Address::generate(&env);
    (env, rule, client)
}

fn add_call(env: &Env, a: i128, b: i128, expected: i128) -> TestCall {
    TestCall { function: Symbol::new(env, "add"), args: vec![env, a, b], expected }
}

fn two_tests(env: &Env) -> Vec<TestCall> {
    vec![env, add_call(env, 2, 3, 5), add_call(env, 10, 5, 15)]
}

#[test]
fn holds_nobody_can_create_a_job_in_someone_elses_name() {
    let (env, rule, client) = job_env();
    let dev = env.register(GoodDev, ());
    env.set_auths(&[]);
    assert!(rule.try_create_job(&client, &1, &dev, &two_tests(&env)).is_err());
}

#[test]
fn holds_attacker_job_with_same_number_does_not_touch_clients_job() {
    let (env, rule, client) = job_env();
    let dev = env.register(GoodDev, ());
    let bad_dev = env.register(MemorisedDev, ());
    let attacker = Address::generate(&env);
    rule.create_job(&client, &1, &dev, &two_tests(&env));
    rule.create_job(&attacker, &1, &bad_dev, &vec![&env, add_call(&env, 7, 7, 14)]);
    assert_eq!(rule.check_contract(&attacker, &1), Outcome::Fail);
    assert_eq!(rule.job_outcome(&client, &1), Outcome::Pending);
    assert_eq!(rule.check_contract(&client, &1), Outcome::Pass);
}

#[test]
fn holds_wrong_return_type_counts_as_fail() {
    let (env, rule, client) = job_env();
    let dev = env.register(WrongTypeDev, ());
    rule.create_job(&client, &1, &dev, &two_tests(&env));
    assert_eq!(rule.check_contract(&client, &1), Outcome::Fail);
}

#[test]
fn holds_developer_contract_cannot_call_back_in() {
    let (env, rule, client) = job_env();
    let dev = env.register(ReentryDev, ());
    ReentryDevClient::new(&env, &dev).setup(&rule.address, &client);
    rule.create_job(&client, &1, &dev, &vec![&env, add_call(&env, 2, 3, 5)]);
    // the call back in is blocked, so that test call counts as a fail
    assert_eq!(rule.check_contract(&client, &1), Outcome::Fail);
}

#[test]
fn finding_anyone_can_run_the_check_too_early_and_lock_a_fail() {
    // The check has no start date. A stranger (or the client, to avoid paying)
    // runs it before the developer is done. The Fail is permanent.
    let (env, rule, client) = job_env();
    let dev = env.register(UnfinishedDev, ());
    rule.create_job(&client, &1, &dev, &two_tests(&env));
    env.set_auths(&[]); // a stranger, no signature
    assert_eq!(rule.check_contract(&client, &1), Outcome::Fail);
    UnfinishedDevClient::new(&env, &dev).finish();
    assert_eq!(rule.try_check_contract(&client, &1), Err(Ok(Error::AlreadyDecided)));
    assert_eq!(rule.job_outcome(&client, &1), Outcome::Fail);
}

#[test]
fn finding_memorised_answers_pass() {
    // Test calls are public on-chain from the moment the job is saved, so a
    // developer can hard-code exactly those answers.
    let (env, rule, client) = job_env();
    let dev = env.register(MemorisedDev, ());
    rule.create_job(&client, &1, &dev, &two_tests(&env));
    assert_eq!(rule.check_contract(&client, &1), Outcome::Pass);
    assert_eq!(MemorisedDevClient::new(&env, &dev).add(&1, &1), 0); // really broken
}

#[test]
fn finding_contract_can_change_after_passing() {
    let (env, rule, client) = job_env();
    let dev = env.register(SwitchDev, ());
    rule.create_job(&client, &1, &dev, &two_tests(&env));
    assert_eq!(rule.check_contract(&client, &1), Outcome::Pass);
    SwitchDevClient::new(&env, &dev).break_it();
    assert_eq!(SwitchDevClient::new(&env, &dev).add(&2, &3), 0);
    assert_eq!(rule.job_outcome(&client, &1), Outcome::Pass); // still says Pass
}

#[test]
#[should_panic(expected = "ExceededLimit")]
fn finding_budget_hog_keeps_job_pending_forever() {
    // A developer contract that never finishes uses up the whole computing
    // budget. Running out of budget cannot be caught, so the entire check
    // transaction is thrown away: no Fail is ever recorded and the job
    // stays Pending forever.
    let (env, rule, client) = job_env();
    let dev = env.register(HogDev, ());
    rule.create_job(&client, &1, &dev, &two_tests(&env));
    let _ = rule.try_check_contract(&client, &1); // aborts the whole call
}
