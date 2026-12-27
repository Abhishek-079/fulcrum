#![no_std]
//! Fulcrum campaign contract.
//!
//! A brand posts a brief and locks the whole budget here. Creators enter with a
//! YouTube video, the brand has a fixed time to review it, and each creator is
//! paid once the video reaches the view target.
//!
//! View counts live on YouTube, not on Stellar, so this contract cannot read
//! them. One address, the view checker (`oracle`), confirms that a target was
//! reached. That is the one trusted party. It can only trigger the fixed reward
//! for a creator who already entered and passed review. It cannot change an
//! amount, choose another receiver, or touch the rest of the budget.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token::TokenClient,
    Address, Env, String, Vec,
};

const DAY: u64 = 86_400;
/// Longest time from creating a campaign to its end date.
pub const MAX_CAMPAIGN_SECS: u64 = 90 * DAY;
/// Longest time after the end date in which a view target can still be confirmed.
pub const MAX_GRACE_SECS: u64 = 14 * DAY;
pub const MAX_SPOTS: u32 = 50;
/// Records are kept for about 150 days, longer than any campaign plus its grace time.
const TTL_LEDGERS: u32 = 150 * 17_280;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    CampaignNotFound = 1,
    BadTerms = 2,
    CampaignOver = 3,
    CampaignFull = 4,
    AlreadyEntered = 5,
    BadVideo = 6,
    EntryNotFound = 7,
    EntryNotOpen = 8,
    ReviewOver = 9,
    ReviewNotOver = 10,
    VideoAlreadyPaid = 11,
    TooEarlyToClose = 12,
    WrongVideo = 13,
}

/// Fixed once at deploy. There is no admin and no way to change these.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Settings {
    pub token: Address,    // USDC contract
    pub oracle: Address,   // the view checker
    pub platform: Address, // receives the fee
    pub fee_bps: u32,      // paid by the brand on top of each reward
    pub review_secs: u64,  // how long a brand can turn an entry down
    pub grace_secs: u64,   // how long after the end a target can be confirmed
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Campaign {
    pub brand: Address,
    pub title: String,
    pub brief: String,
    pub target: u64,   // YouTube views a video must reach
    pub reward: i128,  // what each creator receives, in full
    pub fee: i128,     // what the brand pays Fulcrum per paid creator
    pub spots: u32,    // most creators that can be paid
    pub open: u32,     // entries holding a spot and not paid yet
    pub paid: u32,     // creators paid
    pub created: u64,
    pub ends: u64,
    pub closed: bool,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Status {
    Open,
    Paid,
    Rejected,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Entry {
    pub video: String, // 11-character YouTube video id
    pub entered: u64,
    pub status: Status,
    pub reason: String, // why the brand turned it down, empty otherwise
}

#[contracttype]
pub enum DataKey {
    Settings,
    Count,
    Campaign(u32),
    Creators(u32),       // creators holding a spot or already paid
    Entry(u32, Address), // (campaign, creator)
    PaidVideo(String),   // a video is paid at most once, in any campaign
}

#[contractevent]
pub struct Created {
    #[topic]
    pub id: u32,
    pub brand: Address,
    pub locked: i128,
}

#[contractevent]
pub struct Entered {
    #[topic]
    pub id: u32,
    pub creator: Address,
    pub video: String,
}

#[contractevent]
pub struct Rejected {
    #[topic]
    pub id: u32,
    pub creator: Address,
    pub reason: String,
}

#[contractevent]
pub struct Left {
    #[topic]
    pub id: u32,
    pub creator: Address,
}

#[contractevent]
pub struct Paid {
    #[topic]
    pub id: u32,
    pub creator: Address,
    pub video: String,
    pub reward: i128,
}

#[contractevent]
pub struct Closed {
    #[topic]
    pub id: u32,
    pub returned: i128,
}

#[contract]
pub struct FulcrumCampaign;

#[contractimpl]
impl FulcrumCampaign {
    pub fn __constructor(env: Env, settings: Settings) {
        if settings.fee_bps > 3_000 {
            panic!("fee must be 30% or less");
        }
        // A video entered on the last day must still get its full review and
        // leave the view checker time to confirm it.
        if settings.review_secs == 0
            || settings.grace_secs <= settings.review_secs
            || settings.grace_secs > MAX_GRACE_SECS
        {
            panic!("grace must be longer than review and at most 14 days");
        }
        env.storage().instance().set(&DataKey::Settings, &settings);
        env.storage().instance().set(&DataKey::Count, &0u32);
    }

    // ---------------- Brand ----------------

    /// The brand signs this. It fixes every term and moves the whole budget,
    /// `spots * (reward + fee)`, into this contract. Nothing can be changed later.
    pub fn create(
        env: Env,
        brand: Address,
        title: String,
        brief: String,
        target: u64,
        reward: i128,
        spots: u32,
        ends: u64,
    ) -> Result<u32, Error> {
        brand.require_auth();
        let s = settings(&env);
        let now = env.ledger().timestamp();
        if title.is_empty()
            || title.len() > 80
            || brief.is_empty()
            || brief.len() > 600
            || target == 0
            || reward <= 0
            || spots == 0
            || spots > MAX_SPOTS
            || ends <= now
            || ends > now + MAX_CAMPAIGN_SECS
        {
            return Err(Error::BadTerms);
        }
        let fee = reward.checked_mul(s.fee_bps as i128).ok_or(Error::BadTerms)? / 10_000;
        let locked = reward
            .checked_add(fee)
            .and_then(|one| one.checked_mul(spots as i128))
            .ok_or(Error::BadTerms)?;

        let id: u32 = env.storage().instance().get::<_, u32>(&DataKey::Count).unwrap() + 1;
        env.storage().instance().set(&DataKey::Count, &id);
        let campaign = Campaign {
            brand: brand.clone(),
            title,
            brief,
            target,
            reward,
            fee,
            spots,
            open: 0,
            paid: 0,
            created: now,
            ends,
            closed: false,
        };
        save(&env, &DataKey::Campaign(id), &campaign);
        save(&env, &DataKey::Creators(id), &Vec::<Address>::new(&env));
        TokenClient::new(&env, &s.token).transfer(&brand, &env.current_contract_address(), &locked);
        Created { id, brand, locked }.publish(&env);
        Ok(id)
    }

    /// The brand signs this to turn an entry down, with a public reason. Only
    /// possible during the review time. After that, silence means accepted and
    /// the brand can no longer block the payment.
    pub fn reject(env: Env, id: u32, creator: Address, reason: String) -> Result<(), Error> {
        let mut campaign = load(&env, id)?;
        campaign.brand.require_auth();
        if reason.is_empty() || reason.len() > 200 {
            return Err(Error::BadTerms);
        }
        let mut entry = open_entry(&env, id, &creator)?;
        if env.ledger().timestamp() >= entry.entered + settings(&env).review_secs {
            return Err(Error::ReviewOver);
        }
        entry.status = Status::Rejected;
        entry.reason = reason.clone();
        save(&env, &DataKey::Entry(id, creator.clone()), &entry);
        free_spot(&env, id, &mut campaign, &creator);
        Rejected { id, creator, reason }.publish(&env);
        Ok(())
    }

    /// The brand signs this to take back everything that was not paid out.
    /// Possible at any time while no creator holds an open spot, and otherwise
    /// only once the end date and the grace time have both passed.
    pub fn close(env: Env, id: u32) -> Result<i128, Error> {
        let mut campaign = load(&env, id)?;
        campaign.brand.require_auth();
        if campaign.closed {
            return Err(Error::CampaignOver);
        }
        let s = settings(&env);
        if campaign.open > 0 && env.ledger().timestamp() < campaign.ends + s.grace_secs {
            return Err(Error::TooEarlyToClose);
        }
        let returned =
            (campaign.spots - campaign.paid) as i128 * (campaign.reward + campaign.fee);
        campaign.closed = true;
        save(&env, &DataKey::Campaign(id), &campaign);
        if returned > 0 {
            TokenClient::new(&env, &s.token).transfer(
                &env.current_contract_address(),
                &campaign.brand,
                &returned,
            );
        }
        Closed { id, returned }.publish(&env);
        Ok(returned)
    }

    // ---------------- Creator ----------------

    /// The creator signs this with the id of their YouTube video. It holds a
    /// spot, and so the money for it, until the entry is paid, turned down or
    /// taken back. A creator who was turned down can enter again.
    pub fn enter(env: Env, id: u32, creator: Address, video: String) -> Result<(), Error> {
        creator.require_auth();
        let mut campaign = load(&env, id)?;
        let now = env.ledger().timestamp();
        if campaign.closed || now >= campaign.ends {
            return Err(Error::CampaignOver);
        }
        if !is_video_id(&video) {
            return Err(Error::BadVideo);
        }
        if env.storage().persistent().has(&DataKey::PaidVideo(video.clone())) {
            return Err(Error::VideoAlreadyPaid);
        }
        let key = DataKey::Entry(id, creator.clone());
        if let Some(old) = env.storage().persistent().get::<_, Entry>(&key) {
            if old.status != Status::Rejected {
                return Err(Error::AlreadyEntered);
            }
        }
        if campaign.open + campaign.paid >= campaign.spots {
            return Err(Error::CampaignFull);
        }
        let entry = Entry {
            video: video.clone(),
            entered: now,
            status: Status::Open,
            reason: String::from_str(&env, ""),
        };
        save(&env, &key, &entry);
        let mut list = creators(&env, id);
        list.push_back(creator.clone());
        save(&env, &DataKey::Creators(id), &list);
        campaign.open += 1;
        save(&env, &DataKey::Campaign(id), &campaign);
        Entered { id, creator, video }.publish(&env);
        Ok(())
    }

    /// The creator signs this to take an unpaid entry back, for example after
    /// pasting the wrong link. The spot becomes free again.
    pub fn leave(env: Env, id: u32, creator: Address) -> Result<(), Error> {
        creator.require_auth();
        let mut campaign = load(&env, id)?;
        open_entry(&env, id, &creator)?;
        env.storage()
            .persistent()
            .remove(&DataKey::Entry(id, creator.clone()));
        free_spot(&env, id, &mut campaign, &creator);
        Left { id, creator }.publish(&env);
        Ok(())
    }

    // ---------------- View checker ----------------

    /// The view checker signs this once YouTube shows that `video` reached the
    /// target. The creator is paid in the same transaction. `video` must be the
    /// one entered, so a confirmation can never land on a different video.
    /// The view count itself is not stored: YouTube's API rules do not allow
    /// keeping it, and anyone can open the video to see it.
    pub fn confirm(env: Env, id: u32, creator: Address, video: String) -> Result<(), Error> {
        let s = settings(&env);
        s.oracle.require_auth();
        let mut campaign = load(&env, id)?;
        let mut entry = open_entry(&env, id, &creator)?;
        let now = env.ledger().timestamp();
        if campaign.closed || now >= campaign.ends + s.grace_secs {
            return Err(Error::CampaignOver);
        }
        if entry.video != video {
            return Err(Error::WrongVideo);
        }
        if now < entry.entered + s.review_secs {
            return Err(Error::ReviewNotOver);
        }
        let paid_key = DataKey::PaidVideo(video.clone());
        if env.storage().persistent().has(&paid_key) {
            return Err(Error::VideoAlreadyPaid);
        }
        save(&env, &paid_key, &true);
        entry.status = Status::Paid;
        save(&env, &DataKey::Entry(id, creator.clone()), &entry);
        campaign.open -= 1;
        campaign.paid += 1;
        save(&env, &DataKey::Campaign(id), &campaign);

        let usdc = TokenClient::new(&env, &s.token);
        let here = env.current_contract_address();
        usdc.transfer(&here, &creator, &campaign.reward);
        if campaign.fee > 0 {
            usdc.transfer(&here, &s.platform, &campaign.fee);
        }
        Paid { id, creator, video, reward: campaign.reward }.publish(&env);
        Ok(())
    }

    // ---------------- Reads ----------------

    pub fn settings(env: Env) -> Settings {
        settings(&env)
    }

    /// Campaigns are numbered from 1 to this number.
    pub fn count(env: Env) -> u32 {
        env.storage().instance().get(&DataKey::Count).unwrap()
    }

    pub fn campaign(env: Env, id: u32) -> Result<Campaign, Error> {
        load(&env, id)
    }

    /// Everyone holding a spot or already paid.
    pub fn entries(env: Env, id: u32) -> Result<Vec<(Address, Entry)>, Error> {
        load(&env, id)?;
        let mut out = Vec::new(&env);
        for creator in creators(&env, id).iter() {
            let entry = Self::entry(env.clone(), id, creator.clone())?;
            out.push_back((creator, entry));
        }
        Ok(out)
    }

    /// One creator's entry, including one that was turned down.
    pub fn entry(env: Env, id: u32, creator: Address) -> Result<Entry, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::Entry(id, creator))
            .ok_or(Error::EntryNotFound)
    }
}

fn settings(env: &Env) -> Settings {
    env.storage().instance().extend_ttl(TTL_LEDGERS / 2, TTL_LEDGERS);
    env.storage().instance().get(&DataKey::Settings).unwrap()
}

fn load(env: &Env, id: u32) -> Result<Campaign, Error> {
    env.storage()
        .persistent()
        .get(&DataKey::Campaign(id))
        .ok_or(Error::CampaignNotFound)
}

fn save<V: soroban_sdk::IntoVal<Env, soroban_sdk::Val>>(env: &Env, key: &DataKey, value: &V) {
    env.storage().persistent().set(key, value);
    env.storage().persistent().extend_ttl(key, TTL_LEDGERS / 2, TTL_LEDGERS);
}

fn creators(env: &Env, id: u32) -> Vec<Address> {
    env.storage()
        .persistent()
        .get(&DataKey::Creators(id))
        .unwrap_or(Vec::new(env))
}

fn open_entry(env: &Env, id: u32, creator: &Address) -> Result<Entry, Error> {
    let entry: Entry = env
        .storage()
        .persistent()
        .get(&DataKey::Entry(id, creator.clone()))
        .ok_or(Error::EntryNotFound)?;
    if entry.status != Status::Open {
        return Err(Error::EntryNotOpen);
    }
    Ok(entry)
}

fn free_spot(env: &Env, id: u32, campaign: &mut Campaign, creator: &Address) {
    let mut list = creators(env, id);
    if let Some(i) = list.first_index_of(creator) {
        list.remove(i);
    }
    save(env, &DataKey::Creators(id), &list);
    campaign.open -= 1;
    save(env, &DataKey::Campaign(id), campaign);
}

/// YouTube video ids are 11 characters: letters, digits, `-` and `_`.
fn is_video_id(video: &String) -> bool {
    if video.len() != 11 {
        return false;
    }
    let mut b = [0u8; 11];
    video.copy_into_slice(&mut b);
    b.iter().all(|c| c.is_ascii_alphanumeric() || *c == b'-' || *c == b'_')
}

#[cfg(test)]
mod test;
