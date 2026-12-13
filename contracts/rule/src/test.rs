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
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin);
    let token = sac.address();
    let wallet = Address::generate(&env);
    let creator = Address::generate(&env);
    StellarAssetClient::new(&env, &token).mint(&wallet, &balance);
    let id = env.register(FulcrumRule, ());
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
