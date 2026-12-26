#![cfg(test)]
use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::StellarAssetClient,
    Address, Env,
};

struct Setup<'a> {
    env: Env,
    client: FulcrumRuleClient<'a>,
    token: Address,
    creator: Address,
    wallet: Address,
}

fn setup<'a>(balance: i128) -> Setup<'a> {
    setup_with_window(balance, WALLET_RULE_LEDGERS)
}

fn setup_with_window<'a>(balance: i128, window: u32) -> Setup<'a> {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin);
    let token = sac.address();
    let wallet = Address::generate(&env);
    let creator = Address::generate(&env);
    StellarAssetClient::new(&env, &token).mint(&wallet, &balance);
    let id = env.register(FulcrumRule, (window, token.clone(), 1_i128));
    let client = FulcrumRuleClient::new(&env, &id);
    Setup { env, client, token, creator, wallet }
}

fn advance(env: &Env, ledgers: u32) {
    env.ledger().with_mut(|l| l.sequence_number += ledgers);
}

#[test]
fn pass_when_balance_kept_for_seven_days() {
    let s = setup(100);
    s.client.join(&s.wallet, &s.creator, &s.token, &50);
    advance(&s.env, WALLET_RULE_LEDGERS);
    assert_eq!(s.client.check_wallet(&s.creator, &s.wallet), Outcome::Pass);
    assert_eq!(s.client.wallet_outcome(&s.creator, &s.wallet), Outcome::Pass);
}

#[test]
fn fail_when_balance_drops_before_second_checkpoint() {
    let s = setup(100);
    s.client.join(&s.wallet, &s.creator, &s.token, &50);
    // wallet sends most of its balance away
    let other = Address::generate(&s.env);
    soroban_sdk::token::TokenClient::new(&s.env, &s.token).transfer(&s.wallet, &other, &90);
    advance(&s.env, WALLET_RULE_LEDGERS);
    assert_eq!(s.client.check_wallet(&s.creator, &s.wallet), Outcome::Fail);
}

#[test]
fn fail_when_balance_too_low_at_join() {
    let s = setup(10);
    s.client.join(&s.wallet, &s.creator, &s.token, &50);
    advance(&s.env, WALLET_RULE_LEDGERS);
    assert_eq!(s.client.check_wallet(&s.creator, &s.wallet), Outcome::Fail);
}

#[test]
fn check_not_due_before_seven_days() {
    let s = setup(100);
    s.client.join(&s.wallet, &s.creator, &s.token, &50);
    advance(&s.env, WALLET_RULE_LEDGERS - 1);
    assert_eq!(
        s.client.try_check_wallet(&s.creator, &s.wallet),
        Err(Ok(Error::CheckpointNotDue))
    );
    assert_eq!(s.client.wallet_outcome(&s.creator, &s.wallet), Outcome::Pending);
}

#[test]
fn repeated_join_and_repeated_check_are_rejected() {
    let s = setup(100);
    s.client.join(&s.wallet, &s.creator, &s.token, &50);
    assert_eq!(
        s.client.try_join(&s.wallet, &s.creator, &s.token, &50),
        Err(Ok(Error::AlreadyJoined))
    );
    advance(&s.env, WALLET_RULE_LEDGERS);
    s.client.check_wallet(&s.creator, &s.wallet);
    assert_eq!(
        s.client.try_check_wallet(&s.creator, &s.wallet),
        Err(Ok(Error::CheckpointAlreadyDone))
    );
}

#[test]
fn join_requires_the_wallets_own_signature() {
    let s = setup(100);
    s.client.join(&s.wallet, &s.creator, &s.token, &50);
    let auths = s.env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, s.wallet);
}

#[test]
fn check_needs_no_signature_so_anyone_can_call_it() {
    let s = setup(100);
    s.client.join(&s.wallet, &s.creator, &s.token, &50);
    advance(&s.env, WALLET_RULE_LEDGERS);
    s.client.check_wallet(&s.creator, &s.wallet);
    assert_eq!(s.env.auths().len(), 0);
}

#[test]
fn unknown_wallet_is_not_joined() {
    let s = setup(100);
    let stranger = Address::generate(&s.env);
    assert_eq!(
        s.client.try_check_wallet(&s.creator, &stranger),
        Err(Ok(Error::NotJoined))
    );
}

#[test]
fn short_window_set_at_deploy_works_for_testnet_runs() {
    let s = setup_with_window(100, 20);
    assert_eq!(s.client.window(), 20);
    s.client.join(&s.wallet, &s.creator, &s.token, &50);
    advance(&s.env, 19);
    assert_eq!(
        s.client.try_check_wallet(&s.creator, &s.wallet),
        Err(Ok(Error::CheckpointNotDue))
    );
    advance(&s.env, 1);
    assert_eq!(s.client.check_wallet(&s.creator, &s.wallet), Outcome::Pass);
}

// ---------------- Contract check ----------------

use soroban_sdk::{contract, contractimpl, symbol_short, vec};

#[contract]
pub struct GoodDev;
#[contractimpl]
impl GoodDev {
    pub fn add(_e: Env, a: i128, b: i128) -> i128 { a + b }
    pub fn mul(_e: Env, a: i128, b: i128) -> i128 { a * b }
}

#[contract]
pub struct BuggyDev;
#[contractimpl]
impl BuggyDev {
    pub fn add(_e: Env, a: i128, b: i128) -> i128 { a + b }
    pub fn mul(_e: Env, a: i128, b: i128) -> i128 { a + b } // wrong
}

#[contract]
pub struct PanicDev;
#[contractimpl]
impl PanicDev {
    pub fn add(_e: Env, _a: i128, _b: i128) -> i128 { panic!("boom") }
}

fn call(env: &Env, f: soroban_sdk::Symbol, a: i128, b: i128, expected: i128) -> TestCall {
    TestCall { function: f, args: vec![env, a, b], expected }
}

fn job_setup<'a>() -> (Env, FulcrumRuleClient<'a>, Address) {
    let env = Env::default();
    env.mock_all_auths();
    let usdc = env.register_stellar_asset_contract_v2(Address::generate(&env)).address();
    let id = env.register(FulcrumRule, (WALLET_RULE_LEDGERS, usdc, 1_i128));
    let client = FulcrumRuleClient::new(&env, &id);
    let who = Address::generate(&env);
    (env, client, who)
}

fn five_calls(env: &Env) -> Vec<TestCall> {
    vec![
        env,
        call(env, symbol_short!("add"), 2, 3, 5),
        call(env, symbol_short!("add"), 10, 5, 15),
        call(env, symbol_short!("mul"), 3, 4, 12),
        call(env, symbol_short!("mul"), 0, 9, 0),
        call(env, symbol_short!("add"), 100, 1, 101),
    ]
}

#[test]
fn contract_check_passes_when_all_five_calls_match() {
    let (env, c, client) = job_setup();
    let dev = env.register(GoodDev, ());
    c.create_job(&client, &1, &dev, &five_calls(&env));
    assert_eq!(c.job_outcome(&client, &1), Outcome::Pending);
    assert_eq!(c.check_contract(&client, &1), Outcome::Pass);
    assert_eq!(c.job_outcome(&client, &1), Outcome::Pass);
}

#[test]
fn contract_check_fails_when_one_call_is_wrong() {
    let (env, c, client) = job_setup();
    let dev = env.register(BuggyDev, ());
    c.create_job(&client, &1, &dev, &five_calls(&env));
    assert_eq!(c.check_contract(&client, &1), Outcome::Fail);
}

#[test]
fn contract_check_fails_when_developer_contract_panics() {
    let (env, c, client) = job_setup();
    let dev = env.register(PanicDev, ());
    c.create_job(&client, &1, &dev, &five_calls(&env));
    assert_eq!(c.check_contract(&client, &1), Outcome::Fail);
}

#[test]
fn contract_check_fails_when_function_is_missing() {
    let (env, c, client) = job_setup();
    let dev = env.register(PanicDev, ()); // has no `mul`
    let calls = vec![&env, call(&env, symbol_short!("mul"), 3, 4, 12)];
    c.create_job(&client, &1, &dev, &calls);
    assert_eq!(c.check_contract(&client, &1), Outcome::Fail);
}

#[test]
fn contract_check_needs_no_signature_and_decides_once() {
    let (env, c, client) = job_setup();
    let dev = env.register(GoodDev, ());
    c.create_job(&client, &1, &dev, &five_calls(&env));
    env.set_auths(&[]); // nobody signs from here on
    assert_eq!(c.check_contract(&client, &1), Outcome::Pass);
    assert_eq!(c.try_check_contract(&client, &1), Err(Ok(Error::AlreadyDecided)));
}

#[test]
fn create_job_limits_and_rules() {
    let (env, c, client) = job_setup();
    let dev = env.register(GoodDev, ());
    let six = {
        let mut v = five_calls(&env);
        v.push_back(call(&env, symbol_short!("add"), 1, 1, 2));
        v
    };
    assert_eq!(c.try_create_job(&client, &1, &dev, &six), Err(Ok(Error::TooManyTestCalls)));
    let none: Vec<TestCall> = Vec::new(&env);
    assert_eq!(c.try_create_job(&client, &1, &dev, &none), Err(Ok(Error::NoTestCalls)));
    c.create_job(&client, &1, &dev, &five_calls(&env));
    assert_eq!(c.try_create_job(&client, &1, &dev, &five_calls(&env)), Err(Ok(Error::JobAlreadyExists)));
    assert_eq!(c.try_check_contract(&client, &99), Err(Ok(Error::JobNotFound)));
}

#[test]
fn create_job_requires_the_clients_own_signature() {
    let env = Env::default(); // no mock_all_auths
    let usdc = env.register_stellar_asset_contract_v2(Address::generate(&env)).address();
    let id = env.register(FulcrumRule, (WALLET_RULE_LEDGERS, usdc, 1_i128));
    let c = FulcrumRuleClient::new(&env, &id);
    let client = Address::generate(&env);
    let dev = env.register(GoodDev, ());
    assert!(c.try_create_job(&client, &1, &dev, &five_calls(&env)).is_err());
}
