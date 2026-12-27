# Fulcrum

Brands pay creators when a video reaches its view target. Clients pay developers when the code passes its tests. The money is locked on Stellar first. Testnet only.

- [Website](https://abhishek-079.github.io/fulcrum/web/)
- [Brand campaigns](https://abhishek-079.github.io/fulcrum/web/campaigns.html)
- [Developer payouts](https://abhishek-079.github.io/fulcrum/web/payouts.html)
- [Evidence: every testnet transaction](docs/EVIDENCE.md)
- [Trust model, threats, keys and recovery](docs/TRUST_MODEL.md)
- [Security tests and known weaknesses](docs/SECURITY_TESTS.md)

## How it works

**Creators: brand campaigns**
1. A brand posts a brief, a YouTube view target, a reward and a number of spots. The whole budget is locked.
2. A creator makes the video, puts their campaign code in the description and enters. The brand has a fixed review time to turn it down.
3. When YouTube shows the target, the view checker confirms it and the contract pays the creator in the same transaction.

View counts are not on the blockchain, so the view checker is a trusted service. [The trust model](docs/TRUST_MODEL.md) says exactly what it can and cannot do.

**Developers: code tests**
1. The client saves test calls and locks USDC in a Trustless Work escrow.
2. The rule contract calls the developer's contract and records Pass or Fail. Anyone can run the check.
3. After a Pass, the client approves and the developer releases the money.

## What is here
- `contracts/campaign`: brand campaigns (Rust). Holds the budget, entries and payments.
- `contracts/rule`: rule contract (Rust), with the code check and the earlier fan wallet rule.
- `contracts/sample_dev`: a small contract that stands in for a developer's work.
- `web/`: the website. No build step. `campaigns.html` is for brands and creators, `payouts.html` for developer jobs, `wallet-rule.html` for the earlier fan wallet rule.
- `scripts/check-views.cjs`: the view checker. `.github/workflows/check-views.yml` runs it about every 30 minutes.
- `scripts/e2e.cjs` and `scripts/e2e-campaign.cjs`: run both flows on testnet and check every step.
- `docs/ROLES.md`: who holds each escrow role.

## Test
```
cargo test
node --test scripts/check-views.test.cjs
```
The full testnet run is described at the end of [EVIDENCE.md](docs/EVIDENCE.md).

## Switch the view checker on
Add two repository secrets under Settings, Secrets and variables, Actions, then set `checking` to `true` in `web/campaigns.json`:
- `YOUTUBE_API_KEY`: a free key for the YouTube Data API v3 from Google Cloud, restricted to that API.
- `CHECKER_SECRET`: the secret key of the view checker wallet named in the campaign contract.

GitHub pauses scheduled runs after 60 days without activity in the repository.
