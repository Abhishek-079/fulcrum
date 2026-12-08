#![no_std]
//! Fulcrum rule contract (interface only, Week 1).
//!
//! Two rules prove a result on-chain. Nobody reports results: the contract
//! reads chain state itself, and `check_*` functions are public, so the
//! creator, the client or anyone else can call them when they are due.
//! Soroban contracts are passive, so nothing runs unless someone calls it.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, Address, Env, Symbol,
    Val, Vec,
};

/// Seven days at roughly 5 seconds per ledger.
pub const WALLET_RULE_LEDGERS: u32 = 120_960;
/// Most test calls a client can store for one contract check.
pub const MAX_TEST_CALLS: u32 = 5;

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

/// One stored test call for the contract check.
#[contracttype]
#[derive(Clone, Debug)]
pub struct TestCall {
    pub function: Symbol,
    pub args: Vec<Val>,
    pub expected: Val,
}

/// Contract check: one entry per job.
#[contracttype]
#[derive(Clone, Debug)]
pub struct JobRecord {
    pub client: Address,
    pub developer_contract: Address,
    pub calls: Vec<TestCall>,
    pub outcome: Outcome,
}

#[contracttype]
pub enum DataKey {
    Wallet(Address, Address), // (creator, wallet)
    Job(u64),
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
pub struct JobChecked {
    pub job_id: u64,
    pub outcome: Outcome,
}

#[contract]
pub struct FulcrumRule;

#[contractimpl]
impl FulcrumRule {
    // ---------------- Wallet rule ----------------

    /// The wallet signs this itself (`wallet.require_auth()`), naming the
    /// creator whose link it used and the balance it will keep. Records the
    /// start ledger and runs the first balance checkpoint.
    pub fn join(
        _env: Env,
        _wallet: Address,
        _creator: Address,
        _token: Address,
        _min_balance: i128,
    ) -> Result<(), Error> {
        todo!("Week 2")
    }

    /// Public. Anyone can call once `WALLET_RULE_LEDGERS` have passed since
    /// `join`. Reads the wallet's token balance from the Stellar Asset
    /// Contract and records Pass only if it is at or above the minimum at
    /// both checkpoints.
    pub fn check_wallet(_env: Env, _creator: Address, _wallet: Address) -> Result<Outcome, Error> {
        todo!("Week 2")
    }

    pub fn wallet_outcome(_env: Env, _creator: Address, _wallet: Address) -> Result<Outcome, Error> {
        todo!("Week 2")
    }

    // ---------------- Contract check ----------------

    /// The client signs this (`client.require_auth()`) and stores up to
    /// `MAX_TEST_CALLS` calls with expected answers for a developer's contract.
    pub fn create_job(
        _env: Env,
        _client: Address,
        _job_id: u64,
        _developer_contract: Address,
        _calls: Vec<TestCall>,
    ) -> Result<(), Error> {
        todo!("Week 3")
    }

    /// Public. Calls the developer's contract with each stored call and
    /// records Pass only if every answer matches. A call that traps counts
    /// as Fail, not as an error.
    pub fn check_job(_env: Env, _job_id: u64) -> Result<Outcome, Error> {
        todo!("Week 3")
    }

    pub fn job_outcome(_env: Env, _job_id: u64) -> Result<Outcome, Error> {
        todo!("Week 3")
    }
}
