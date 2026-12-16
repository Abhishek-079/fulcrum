#![no_std]
//! Stand-in for a freelance developer's contract. The client's test calls
//! run against this on testnet: add(2,3)=5, mul(3,4)=12 and so on.
use soroban_sdk::{contract, contractimpl, Env};

#[contract]
pub struct SampleDev;

#[contractimpl]
impl SampleDev {
    pub fn add(_e: Env, a: i128, b: i128) -> i128 { a + b }
    pub fn mul(_e: Env, a: i128, b: i128) -> i128 { a * b }
}
