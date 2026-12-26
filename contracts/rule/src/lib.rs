#![no_std]
//! Fulcrum rule contract (interface only, Week 1).
//!
//! Two rules prove a result on-chain. Nobody reports results: the contract
//! reads chain state itself, and `check_*` functions are public, so the
//! creator, the client or anyone else can call them when they are due.
//! Soroban contracts are passive, so nothing runs unless someone calls it.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, Env,
    IntoVal, Symbol, Val, Vec,
};

/// Keep rule records alive for well beyond the 7 day window.
const TTL_THRESHOLD: u32 = WALLET_RULE_LEDGERS * 2;
const TTL_EXTEND_TO: u32 = WALLET_RULE_LEDGERS * 3;

/// Seven days at roughly 5 seconds per ledger. Use this as the window for real use.
/// A short window (for example 20 ledgers) can be set at deploy time for testnet runs.
pub const WALLET_RULE_LEDGERS: u32 = 120_960;
/// Most test calls a client can store for one contract check.
pub const MAX_TEST_CALLS: u32 = 5;
/// Longest allowed window. Records are kept alive for 2-3x the 7 day window,
/// so a longer window could let records expire before they are checked.
pub const MAX_WINDOW_LEDGERS: u32 = WALLET_RULE_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AlreadyJoined = 1,
    NotJoined = 2,
    CheckpointNotDue = 3,
    CheckpointAlreadyDone = 4,
    TooManyTestCalls = 5,
    NoTestCalls = 6,
    JobNotFound = 7,
    JobAlreadyExists = 8,
    AlreadyDecided = 9,
    WrongToken = 10,
    MinimumTooLow = 11,
}

/// Outcome of a rule. `Pending` until the rule can be decided.
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Outcome {
    Pending,
    Pass,
    Fail,
}

/// Wallet rule: one entry per (campaign, wallet).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WalletRecord {
    pub creator: Address,
    pub token: Address,        // USDC Stellar Asset Contract
    pub min_balance: i128,     // balance required at both checkpoints
    pub start_ledger: u32,     // ledger of the first checkpoint
    pub first_ok: bool,        // result of the first checkpoint
    pub outcome: Outcome,
}

/// One test call the client writes: call `function(args...)` on the
/// developer's contract and expect exactly `expected` back.
/// Inputs and the output are whole numbers (i128), which keeps the type
/// storable. A call that panics or returns something else counts as a fail.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TestCall {
    pub function: Symbol,
    pub args: Vec<i128>,
    pub expected: i128,
}

/// Contract check: one entry per (client, job id).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct JobRecord {
    pub client: Address,
    pub target: Address,      // the developer's deployed contract
    pub calls: Vec<TestCall>, // fixed at creation, 1 to MAX_TEST_CALLS
    pub passed: u32,          // how many calls matched at the last run
    pub outcome: Outcome,
}

#[contracttype]
pub enum DataKey {
    Window,
    Token,      // the only token the wallet rule accepts (USDC)
    MinBalance, // the lowest minimum a wallet may promise
    Wallet(Address, Address), // (creator, wallet)
    Job(Address, u64),        // (client, job id)
}

#[contractevent]
pub struct Joined {
    pub creator: Address,
    pub wallet: Address,
}

#[contractevent]
pub struct WalletChecked {
    pub creator: Address,
    pub wallet: Address,
    pub outcome: Outcome,
}

#[contractevent]
pub struct JobCreated {
    pub client: Address,
    pub job_id: u64,
    pub target: Address,
}

#[contractevent]
pub struct JobChecked {
    pub client: Address,
    pub job_id: u64,
    pub passed: u32,
    pub outcome: Outcome,
}

#[contract]
pub struct FulcrumRule;

#[contractimpl]
impl FulcrumRule {
    /// Fixed once at deploy:
    /// - `window_ledgers`: ledgers between the two balance checkpoints.
    ///   Real use: 120,960 (7 days). Testnet demo runs can use a few ledgers.
    /// - `token`: the only token the wallet rule checks (the USDC contract).
    ///   Wallets can no longer point the rule at a token of their own.
    /// - `min_balance`: the lowest amount a wallet may promise to keep
    ///   (in the token's smallest unit, 7 decimals for USDC). Must be above 0.
    pub fn __constructor(env: Env, window_ledgers: u32, token: Address, min_balance: i128) {
        if window_ledgers == 0 || window_ledgers > MAX_WINDOW_LEDGERS {
            panic!("window must be between 1 and 120960 ledgers");
        }
        if min_balance <= 0 {
            panic!("minimum balance must be above 0");
        }
        let s = env.storage().instance();
        s.set(&DataKey::Window, &window_ledgers);
        s.set(&DataKey::Token, &token);
        s.set(&DataKey::MinBalance, &min_balance);
    }

    pub fn token(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Token).unwrap()
    }

    pub fn min_balance(env: Env) -> i128 {
        env.storage().instance().get(&DataKey::MinBalance).unwrap()
    }

    pub fn window(env: Env) -> u32 {
        env.storage().instance().get(&DataKey::Window).unwrap()
    }

    // ---------------- Wallet rule ----------------

    /// The wallet signs this itself (`wallet.require_auth()`), naming the
    /// creator whose link it used and the balance it will keep. Records the
    /// start ledger and runs the first balance checkpoint.
    /// `token` must be the token fixed at deploy, and `min_balance` must be at
    /// least the minimum fixed at deploy.
    pub fn join(
        env: Env,
        wallet: Address,
        creator: Address,
        token: Address,
        min_balance: i128,
    ) -> Result<(), Error> {
        wallet.require_auth();
        let allowed: Address = env.storage().instance().get(&DataKey::Token).unwrap();
        if token != allowed {
            return Err(Error::WrongToken);
        }
        let floor: i128 = env.storage().instance().get(&DataKey::MinBalance).unwrap();
        if min_balance < floor {
            return Err(Error::MinimumTooLow);
        }
        let key = DataKey::Wallet(creator.clone(), wallet.clone());
        if env.storage().persistent().has(&key) {
            return Err(Error::AlreadyJoined);
        }
        let first_ok = token::TokenClient::new(&env, &token).balance(&wallet) >= min_balance;
        let record = WalletRecord {
            creator: creator.clone(),
            token,
            min_balance,
            start_ledger: env.ledger().sequence(),
            first_ok,
            outcome: Outcome::Pending,
        };
        env.storage().persistent().set(&key, &record);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        Joined { creator, wallet }.publish(&env);
        Ok(())
    }

    /// Public. Anyone can call once `WALLET_RULE_LEDGERS` have passed since
    /// `join`. Reads the wallet's token balance from the Stellar Asset
    /// Contract and records Pass only if it is at or above the minimum at
    /// both checkpoints. No authorization is needed, so a creator, the client
    /// or anyone else can trigger it. It can only be decided once.
    pub fn check_wallet(env: Env, creator: Address, wallet: Address) -> Result<Outcome, Error> {
        let key = DataKey::Wallet(creator.clone(), wallet.clone());
        let mut record: WalletRecord = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NotJoined)?;
        if record.outcome != Outcome::Pending {
            return Err(Error::CheckpointAlreadyDone);
        }
        let window: u32 = env.storage().instance().get(&DataKey::Window).unwrap();
        if env.ledger().sequence() < record.start_ledger + window {
            return Err(Error::CheckpointNotDue);
        }
        let second_ok =
            token::TokenClient::new(&env, &record.token).balance(&wallet) >= record.min_balance;
        record.outcome = if record.first_ok && second_ok {
            Outcome::Pass
        } else {
            Outcome::Fail
        };
        env.storage().persistent().set(&key, &record);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        WalletChecked {
            creator,
            wallet,
            outcome: record.outcome,
        }
        .publish(&env);
        Ok(record.outcome)
    }

    // ---------------- Contract check ----------------

    /// The client signs this. It fixes the developer's contract address and
    /// the test calls (1 to 5) before any work is judged, so the bar cannot
    /// move afterwards.
    pub fn create_job(
        env: Env,
        client: Address,
        job_id: u64,
        target: Address,
        calls: Vec<TestCall>,
    ) -> Result<(), Error> {
        client.require_auth();
        if calls.is_empty() {
            return Err(Error::NoTestCalls);
        }
        if calls.len() > MAX_TEST_CALLS {
            return Err(Error::TooManyTestCalls);
        }
        let key = DataKey::Job(client.clone(), job_id);
        if env.storage().persistent().has(&key) {
            return Err(Error::JobAlreadyExists);
        }
        let record = JobRecord {
            client: client.clone(),
            target: target.clone(),
            calls,
            passed: 0,
            outcome: Outcome::Pending,
        };
        env.storage().persistent().set(&key, &record);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        JobCreated { client, job_id, target }.publish(&env);
        Ok(())
    }

    /// Public. Anyone can run it, no signature needed. The contract itself
    /// calls the developer's contract with every stored test call and
    /// compares the results. Pass only if all calls match. It can be decided
    /// once. A developer contract that panics, or is missing, simply fails.
    pub fn check_contract(env: Env, client: Address, job_id: u64) -> Result<Outcome, Error> {
        let key = DataKey::Job(client.clone(), job_id);
        let mut job: JobRecord = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::JobNotFound)?;
        if job.outcome != Outcome::Pending {
            return Err(Error::AlreadyDecided);
        }
        let mut passed: u32 = 0;
        for call in job.calls.iter() {
            let mut args: Vec<Val> = Vec::new(&env);
            for a in call.args.iter() {
                args.push_back(a.into_val(&env));
            }
            let result = env.try_invoke_contract::<i128, soroban_sdk::Error>(
                &job.target,
                &call.function,
                args,
            );
            if let Ok(Ok(value)) = result {
                if value == call.expected {
                    passed += 1;
                }
            }
        }
        job.passed = passed;
        job.outcome = if passed == job.calls.len() {
            Outcome::Pass
        } else {
            Outcome::Fail
        };
        env.storage().persistent().set(&key, &job);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        JobChecked { client, job_id, passed, outcome: job.outcome }.publish(&env);
        Ok(job.outcome)
    }

    pub fn job_outcome(env: Env, client: Address, job_id: u64) -> Result<Outcome, Error> {
        let job: JobRecord = env
            .storage()
            .persistent()
            .get(&DataKey::Job(client, job_id))
            .ok_or(Error::JobNotFound)?;
        Ok(job.outcome)
    }

    pub fn wallet_outcome(env: Env, creator: Address, wallet: Address) -> Result<Outcome, Error> {
        let record: WalletRecord = env
            .storage()
            .persistent()
            .get(&DataKey::Wallet(creator, wallet))
            .ok_or(Error::NotJoined)?;
        Ok(record.outcome)
    }
}

#[cfg(test)]
mod test;
#[cfg(test)]
mod security_test;
