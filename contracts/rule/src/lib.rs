#![no_std]
//! Fulcrum rule contract (interface only, Week 1).
//!
//! Two rules prove a result on-chain. Nobody reports results: the contract
//! reads chain state itself, and `check_*` functions are public, so the
//! creator, the client or anyone else can call them when they are due.
//! Soroban contracts are passive, so nothing runs unless someone calls it.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, Env,
};

/// Keep rule records alive for well beyond the 7 day window.
const TTL_THRESHOLD: u32 = WALLET_RULE_LEDGERS * 2;
const TTL_EXTEND_TO: u32 = WALLET_RULE_LEDGERS * 3;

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

// Contract check types (test calls, job records) come in Week 3. They cannot be
// `#[contracttype]` structs holding raw `Val`, so they will be stored differently.

#[contracttype]
pub enum DataKey {
    Wallet(Address, Address), // (creator, wallet)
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

#[contract]
pub struct FulcrumRule;

#[contractimpl]
impl FulcrumRule {
    // ---------------- Wallet rule ----------------

    /// The wallet signs this itself (`wallet.require_auth()`), naming the
    /// creator whose link it used and the balance it will keep. Records the
    /// start ledger and runs the first balance checkpoint.
    pub fn join(
        env: Env,
        wallet: Address,
        creator: Address,
        token: Address,
        min_balance: i128,
    ) -> Result<(), Error> {
        wallet.require_auth();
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
        if env.ledger().sequence() < record.start_ledger + WALLET_RULE_LEDGERS {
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
