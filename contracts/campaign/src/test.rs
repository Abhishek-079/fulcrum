#![cfg(test)]
use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    token::StellarAssetClient,
    IntoVal,
};

const USDC: i128 = 10_000_000;
const REVIEW: u64 = 2 * DAY;
const GRACE: u64 = 7 * DAY;
const START: u64 = 1_800_000_000;
const V1: &str = "dQw4w9WgXcQ";
const V2: &str = "abc-DEF_123";

struct T<'a> {
    env: Env,
    c: FulcrumCampaignClient<'a>,
    usdc: TokenClient<'a>,
    brand: Address,
    ann: Address,
    ben: Address,
    platform: Address,
    oracle: Address,
}

fn setup<'a>() -> T<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(START);
    let token = env.register_stellar_asset_contract_v2(Address::generate(&env)).address();
    let [brand, ann, ben, platform, oracle] = core::array::from_fn(|_| Address::generate(&env));
    StellarAssetClient::new(&env, &token).mint(&brand, &(1_000 * USDC));
    let s = Settings {
        token: token.clone(), oracle: oracle.clone(), platform: platform.clone(),
        fee_bps: 1_500, review_secs: REVIEW, grace_secs: GRACE,
    };
    let id = env.register(FulcrumCampaign, (s,));
    T { c: FulcrumCampaignClient::new(&env, &id), usdc: TokenClient::new(&env, &token), env, brand, ann, ben, platform, oracle }
}

impl T<'_> {
    fn s(&self, t: &str) -> String { String::from_str(&self.env, t) }
    /// 20 USDC per creator, 10,000 views, 30 days.
    fn campaign(&self, spots: u32) -> u32 {
        self.c.create(&self.brand, &self.s("Launch"), &self.s("Show the app"), &10_000, &(20 * USDC), &spots, &(START + 30 * DAY))
    }
    fn wait(&self, secs: u64) { self.env.ledger().with_mut(|l| l.timestamp += secs) }
    fn held(&self) -> i128 { self.usdc.balance(&self.c.address) }
}

#[test]
fn brand_locks_the_whole_budget_and_each_creator_gets_the_full_reward() {
    let t = setup();
    let id = t.campaign(2);
    assert_eq!(t.held(), 46 * USDC); // 2 x (20 + 15%)
    t.c.enter(&id, &t.ann, &t.s(V1));
    t.c.enter(&id, &t.ben, &t.s(V2));
    t.wait(REVIEW);
    t.c.confirm(&id, &t.ann, &t.s(V1));
    assert_eq!(t.usdc.balance(&t.ann), 20 * USDC);
    assert_eq!(t.usdc.balance(&t.platform), 3 * USDC);
    t.c.confirm(&id, &t.ben, &t.s(V2));
    assert_eq!(t.usdc.balance(&t.ben), 20 * USDC);
    assert_eq!(t.held(), 0);
    assert_eq!(t.c.close(&id), 0);
}

#[test]
fn unspent_budget_comes_back_without_a_fee() {
    let t = setup();
    let id = t.campaign(3);
    t.c.enter(&id, &t.ann, &t.s(V1));
    t.wait(REVIEW);
    t.c.confirm(&id, &t.ann, &t.s(V1));
    assert_eq!(t.c.close(&id), 46 * USDC); // nobody holds a spot, so no need to wait
    assert_eq!(t.usdc.balance(&t.brand), (1_000 - 23) * USDC);
    assert_eq!(t.held(), 0);
    assert_eq!(t.c.try_close(&id), Err(Ok(Error::CampaignOver)));
}

#[test]
fn brand_cannot_take_the_money_back_while_a_creator_holds_a_spot() {
    let t = setup();
    let id = t.campaign(1);
    t.c.enter(&id, &t.ann, &t.s(V1));
    assert_eq!(t.c.try_close(&id), Err(Ok(Error::TooEarlyToClose)));
    t.wait(30 * DAY + GRACE - 1);
    assert_eq!(t.c.try_close(&id), Err(Ok(Error::TooEarlyToClose)));
    t.c.confirm(&id, &t.ann, &t.s(V1)); // still payable up to the last second
    assert_eq!(t.usdc.balance(&t.ann), 20 * USDC);
}

#[test]
fn missed_target_returns_the_money_after_the_grace_time() {
    let t = setup();
    let id = t.campaign(1);
    t.c.enter(&id, &t.ann, &t.s(V1));
    t.wait(30 * DAY + GRACE);
    assert_eq!(t.c.try_confirm(&id, &t.ann, &t.s(V1)), Err(Ok(Error::CampaignOver)));
    assert_eq!(t.c.close(&id), 23 * USDC);
    assert_eq!(t.usdc.balance(&t.brand), 1_000 * USDC);
}

#[test]
fn brand_can_reject_only_during_review() {
    let t = setup();
    let id = t.campaign(1);
    t.c.enter(&id, &t.ann, &t.s(V1));
    assert_eq!(t.c.try_enter(&id, &t.ben, &t.s(V2)), Err(Ok(Error::CampaignFull)));
    t.c.reject(&id, &t.ann, &t.s("Does not show the app"));
    let e = t.c.entry(&id, &t.ann);
    assert_eq!((e.status, e.reason), (Status::Rejected, t.s("Does not show the app")));
    assert_eq!(t.c.entries(&id).len(), 0);
    t.wait(REVIEW);
    assert_eq!(t.c.try_confirm(&id, &t.ann, &t.s(V1)), Err(Ok(Error::EntryNotOpen)));
    // The spot is free, and a rejected creator may try again.
    t.c.enter(&id, &t.ann, &t.s(V2));
    t.wait(REVIEW);
    assert_eq!(t.c.try_reject(&id, &t.ann, &t.s("Changed my mind")), Err(Ok(Error::ReviewOver)));
    t.c.confirm(&id, &t.ann, &t.s(V2));
}

#[test]
fn not_paid_before_the_review_ends() {
    let t = setup();
    let id = t.campaign(1);
    t.c.enter(&id, &t.ann, &t.s(V1));
    t.wait(REVIEW - 1);
    assert_eq!(t.c.try_confirm(&id, &t.ann, &t.s(V1)), Err(Ok(Error::ReviewNotOver)));
}

#[test]
fn one_payment_per_entry_and_per_video_across_campaigns() {
    let t = setup();
    let (a, b) = (t.campaign(2), t.campaign(2));
    t.c.enter(&a, &t.ann, &t.s(V1));
    t.c.enter(&a, &t.ben, &t.s(V1)); // someone else's video: allowed to enter, never confirmed
    t.c.enter(&b, &t.ann, &t.s(V1));
    t.wait(REVIEW);
    t.c.confirm(&a, &t.ann, &t.s(V1));
    assert_eq!(t.c.try_confirm(&a, &t.ann, &t.s(V1)), Err(Ok(Error::EntryNotOpen)));
    assert_eq!(t.c.try_confirm(&a, &t.ben, &t.s(V1)), Err(Ok(Error::VideoAlreadyPaid)));
    assert_eq!(t.c.try_confirm(&b, &t.ann, &t.s(V1)), Err(Ok(Error::VideoAlreadyPaid)));
    assert_eq!(t.c.try_enter(&b, &t.ben, &t.s(V1)), Err(Ok(Error::VideoAlreadyPaid)));
    assert_eq!(t.c.try_enter(&a, &t.ann, &t.s(V2)), Err(Ok(Error::AlreadyEntered)));
    assert_eq!(t.held(), (46 + 46 - 23) * USDC);
}

#[test]
fn confirmation_must_name_the_entered_video() {
    let t = setup();
    let id = t.campaign(1);
    t.c.enter(&id, &t.ann, &t.s(V1));
    t.c.leave(&id, &t.ann);
    t.c.enter(&id, &t.ann, &t.s(V2));
    t.wait(REVIEW);
    assert_eq!(t.c.try_confirm(&id, &t.ann, &t.s(V1)), Err(Ok(Error::WrongVideo)));
}

#[test]
fn campaigns_do_not_share_money() {
    let t = setup();
    let (a, b) = (t.campaign(1), t.campaign(5));
    t.c.enter(&a, &t.ann, &t.s(V1));
    assert_eq!(t.c.close(&b), 115 * USDC);
    assert_eq!(t.held(), 23 * USDC);
    assert_eq!(t.c.try_enter(&b, &t.ben, &t.s(V2)), Err(Ok(Error::CampaignOver)));
}

#[test]
fn late_and_malformed_entries_are_refused() {
    let t = setup();
    let id = t.campaign(1);
    for bad in ["", "short", "dQw4w9WgXcQQ", "dQw4w9WgXc!", "dQw4w9 gXcQ"] {
        assert_eq!(t.c.try_enter(&id, &t.ann, &t.s(bad)), Err(Ok(Error::BadVideo)));
    }
    assert_eq!(t.c.try_enter(&9, &t.ann, &t.s(V1)), Err(Ok(Error::CampaignNotFound)));
    t.wait(30 * DAY);
    assert_eq!(t.c.try_enter(&id, &t.ann, &t.s(V1)), Err(Ok(Error::CampaignOver)));
}

#[test]
fn an_entry_on_the_last_second_can_still_be_paid() {
    let t = setup();
    let id = t.campaign(1);
    t.wait(30 * DAY - 1);
    t.c.enter(&id, &t.ann, &t.s(V1));
    t.wait(REVIEW);
    t.c.confirm(&id, &t.ann, &t.s(V1));
}

#[test]
fn bad_terms_are_refused() {
    let t = setup();
    let make = |title: &str, target: u64, reward: i128, spots: u32, ends: u64| {
        t.c.try_create(&t.brand, &t.s(title), &t.s("Brief"), &target, &reward, &spots, &ends)
    };
    let end = START + DAY;
    let bad = Err(Ok(Error::BadTerms));
    assert_eq!(make("", 1, 1, 1, end), bad);
    assert_eq!(make("T", 0, 1, 1, end), bad);
    assert_eq!(make("T", 1, 0, 1, end), bad);
    assert_eq!(make("T", 1, -5, 1, end), bad);
    assert_eq!(make("T", 1, i128::MAX, 2, end), bad);
    assert_eq!(make("T", 1, 1, 0, end), bad);
    assert_eq!(make("T", 1, 1, 51, end), bad);
    assert_eq!(make("T", 1, 1, 1, START), bad);
    assert_eq!(make("T", 1, 1, 1, START + 91 * DAY), bad);
    assert!(make("T", 1, 2_000 * USDC, 1, end).is_err()); // more than the brand has
    assert_eq!(t.c.count(), 0);
}

/// Runs `f` with only `who`'s signature available, and expects it to fail.
fn refused_for(t: &T, who: &Address, f: &str, args: soroban_sdk::Vec<soroban_sdk::Val>) {
    t.env.mock_auths(&[MockAuth {
        address: who,
        invoke: &MockAuthInvoke { contract: &t.c.address, fn_name: f, args: args.clone(), sub_invokes: &[] },
    }]);
    let r = t.env.try_invoke_contract::<soroban_sdk::Val, soroban_sdk::Error>(
        &t.c.address, &soroban_sdk::Symbol::new(&t.env, f), args);
    assert!(r.is_err());
    t.env.mock_all_auths();
}

#[test]
fn each_step_needs_the_right_signature() {
    let t = setup();
    let id = t.campaign(2);
    t.c.enter(&id, &t.ann, &t.s(V1));
    let e = &t.env;
    refused_for(&t, &t.ann, "reject", (id, t.ann.clone(), t.s("no")).into_val(e));
    refused_for(&t, &t.oracle, "reject", (id, t.ann.clone(), t.s("no")).into_val(e));
    refused_for(&t, &t.brand, "enter", (id, t.ben.clone(), t.s(V2)).into_val(e));
    refused_for(&t, &t.brand, "leave", (id, t.ann.clone()).into_val(e));
    t.wait(REVIEW);
    for who in [&t.ann, &t.brand, &t.platform] {
        refused_for(&t, who, "confirm", (id, t.ann.clone(), t.s(V1)).into_val(e));
    }
    t.wait(40 * DAY);
    for who in [&t.ann, &t.oracle, &t.platform] {
        refused_for(&t, who, "close", (id,).into_val(e));
    }
    assert_eq!(t.held(), 46 * USDC);
}

#[test]
#[should_panic]
fn grace_shorter_than_review_is_refused_at_deploy() {
    let env = Env::default();
    let a = Address::generate(&env);
    env.register(FulcrumCampaign, (Settings {
        token: a.clone(), oracle: a.clone(), platform: a, fee_bps: 1_500, review_secs: 100, grace_secs: 100,
    },));
}
