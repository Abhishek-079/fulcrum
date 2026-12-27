# Fulcrum trust model

Testnet only. Covers who can do what, what could go wrong, who holds which key, and how each failure is recovered.
Statements about the escrow come from reading Trustless Work's published contract source.
Statements about the rule contract come from `contracts/rule` and its tests.

Fulcrum has two products with different trust. Read the part you use.

# Part A: brand campaigns

Statements here come from `contracts/campaign`, its tests, and `scripts/check-views.cjs`.

## In one minute

- **The campaign contract holds the budget.** It is Fulcrum's own contract, not Trustless Work's, because one budget has to
  pay many creators who are not known in advance. It has no admin, no upgrade and no withdraw function.
- **The view checker decides who reached the target.** View counts live on YouTube, so no contract can read them. One
  Fulcrum key reports them. **This is a trusted middleman.** Developer jobs do not have one.
- **The brand can say no only during the review time.** After that, silence means yes and the brand cannot block payment.
- **Nobody approves the payment.** The confirmation pays the creator in the same transaction.

## Who can do what

| Who | Can | Cannot |
|---|---|---|
| Brand | Post a campaign, turn an entry down during review with a public reason, take back what was not paid | Change any term, turn an entry down after review, close while a creator holds a spot (until the end date and grace time pass) |
| Creator | Enter with one video per campaign, take the entry back | Enter for another wallet, be paid twice, be paid for a video that was already paid |
| View checker | Trigger the fixed reward for an entry that passed review | Change an amount, pay a wallet that did not enter, pay during review, pay after the grace time, move the rest of the budget |
| Fulcrum (fee wallet) | Receive 15% on top of each reward paid | Anything else |
| Anyone | Read every campaign, entry, reason and payment | Trigger a payment |

**What you must trust:** that Fulcrum's checker runs, reads YouTube honestly and keeps its key safe. Also YouTube's own
count, the Stellar network, the USDC issuer and the campaign contract, which has not been audited.

**How to check on Fulcrum:** every confirmation names the video on-chain, so anyone can open it and compare the views with
the target. The count itself is not stored, because YouTube's API policy does not let apps keep these numbers for more than 30 days.

## What the checker looks for

The video must be public, carry the creator's campaign code in its description, be published after the campaign was
posted, show its view count, and have reached the target. The code holds the campaign number and the last 12 characters of the
creator's wallet. Only the video's owner can edit its description, so nobody can be paid for someone else's video.

## Threats

| Threat | What stops it | What is left over |
|---|---|---|
| Checker lies or its key is stolen | It can only pay entered creators, after review, at the fixed reward | **Open.** It could pay an entered creator who missed the target. The brand's review is the only other guard |
| Checker stops running | Unpaid money goes back to the brand, never to Fulcrum | **Open.** A creator who reached the target would go unpaid if it stays down past the grace time |
| Creator buys fake views | YouTube removes some fake views. Rewards are fixed, so extra views earn nothing | **Open.** This is the biggest risk for brands. Views could still be fake when the target is confirmed |
| Creator enters somebody else's video | The code in the description | None known |
| Creator uses an old popular video | It must be newer than the campaign | None known |
| Off-brief video | The brand turns it down during review | If the brand does not look in time, the video counts as accepted |
| Brand turns down good work to avoid paying | Only possible during review, with a public reason. The creator can keep the video unlisted until then | The creator's time |
| Brand takes the budget back early | Refused while any creator holds a spot | A brand can close while nobody has entered, so enter before going public |
| Someone fills every spot with junk | The brand can turn each one down and free the spot | **Open.** Costs the brand time. Missed ones hold a spot until the end |
| Creator deletes the video after being paid | Nothing | **Open.** Payment is final |
| Bug in the campaign contract | 14 automated tests and a testnet run | **No independent audit** |
| YouTube blocks the API key | Nothing | **Open.** YouTube's policy bans services that "trade video views for a fee". Fulcrum pays for promotion work, not for viewing, but YouTube's view of this has not been asked for. Settle it before mainnet |

## When something goes wrong

| What goes wrong | What happens to the money | What to do |
|---|---|---|
| Target missed | Stays locked until the end date and grace time pass | The brand closes the campaign and gets everything unpaid back, with no fee taken |
| Creator's wallet cannot receive USDC | That payment fails, others go on | Add USDC to the wallet. The checker tries again on its next run |
| Checker's key is lost | Unpaid money returns to brands after the grace time | Fulcrum deploys a new contract with a new key. The key cannot be swapped in the old one |
| Checker's key is stolen | Only entered creators can receive money | Brands turn unknown entries down. Fulcrum moves new campaigns to a new contract |
| Fulcrum shuts down | Same as a lost key | Brands call `close` with any Stellar tool |

There is no dispute process for campaigns. The rules above are all there is.

## Testnet settings

Review time is 10 minutes and grace time is 1 day, so the flow can be tried quickly. For real use, plan 2 days and 7 days.
The checker's key is a repository secret in GitHub Actions, so anyone who can change the repository's workflows could use it.
Before mainnet, move it to a key service or split it between several signers.

# Part B: developer jobs and the fan wallet rule

## In one minute

- **The rule contract decides pass or fail.** It reads the chain itself. No person, server or oracle reports a result. (Brand campaigns are different, see Part A.)
- **The escrow holds the money.** It is Trustless Work's contract, not ours. Fulcrum never holds funds or keys.
- **The client approves, the payee releases.** Neither can do the other's step.
- **The two contracts are not wired together.** The escrow does not read the rule contract. The Fulcrum page only
  offers the Approve button after an on-chain Pass, but a client using another tool could approve without one, or
  refuse to approve after one. If they refuse, the payee opens a dispute and the Pass is the evidence.

## 1. Trust model: who can do what

| Who | Can | Cannot |
|---|---|---|
| Anyone | Run `check_wallet` and `check_contract` when due, read every result | Choose the result, or change it once decided |
| Fan wallet | Join a creator's campaign with its own signature | Join for another wallet, use a token other than USDC, promise less than the minimum |
| Client (depositor, approver) | Fix the test calls, fund, approve, open a dispute | Change test calls once saved, release funds, take funded money back alone |
| Payee (service provider, receiver, release signer) | Submit the result, release after approval, open a dispute | Approve their own work, release before approval |
| Dispute resolver (chosen per job) | Send the money anywhere once a dispute is open, and send on any money left over after a payout | Act before a dispute, open one |
| Fulcrum (platform address) | Receive the fee, open a dispute, edit an escrow that has **no money in it** | Change amount, payee, roles or fee once funded; approve, release or split |
| Trustless Work | Receive its 0.3% protocol fee | Move escrow funds |

**What you must trust:** the Stellar network, the USDC issuer, Trustless Work's escrow code, and the dispute resolver
if a job goes to dispute. The resolver decides alone, and
the escrow does not limit where they send the money. Both sides should agree on that wallet first.

**What you do not need to trust:** Fulcrum's website, Fulcrum's staff, or screenshots.

## 2. Threat model

| Threat | What stops it | What is left over |
|---|---|---|
| Fulcrum fakes a result | No function writes a result. Checks read the chain and can be run by anyone | None known |
| Payee pays themselves early | Release needs the client's approval first | None known |
| Client moves the goalposts | Test calls and contract address are fixed when the job is created | A client can write unfair tests. The payee should read them before starting |
| Client refuses to approve after a Pass | Payee opens a dispute, with the Pass as evidence | Depends on the resolver |
| Client approves without a Pass | The page hides Approve until there is a Pass | Possible outside the page. It is the client's own money |
| Fake token or zero minimum in the wallet rule | Token and lowest minimum are fixed when the contract is deployed | None known |
| Same USDC moved between many wallets | Nothing yet | **Open.** Two checkpoints cannot prevent it. The real fix is locking the USDC for the window |
| One balance counted for several creators | Nothing yet | **Open.** Same fix |
| Same verified wallet used for two campaigns by one creator | Nothing yet | **Open.** A Pass belongs to a creator and a wallet, not to a campaign. The client should compare the wallets before approving |
| Dishonest resolver | Both sides choose the wallet before funding | They could send disputed money to anyone. Use a multi-signature wallet for larger jobs |
| Someone runs the code check before the developer is ready | Nothing yet | **Open.** The Fail is permanent, so create the job only after the contract is deployed |
| Developer hard-codes the published answers | Up to 5 varied tests | **Open.** A Pass means "meets these exact tests" |
| Developer's contract changes after a Pass | Nothing yet | **Open.** The Pass describes that moment only |
| Website is hacked or copied | The wallet shows each transaction before signing, and anyone can read results straight from the chain | A user who signs without reading can be tricked |
| Bug in the rule contract | 34 automated tests | **No independent audit.** One is required before mainnet |

The open items are proved by tests in `contracts/rule/src/security_test.rs` and explained in `docs/SECURITY_TESTS.md`.

## 3. Key management

| Key | Who holds it | If it is lost or stolen |
|---|---|---|
| Client, payee, fan wallets | Each user, in their own wallet app | Fulcrum cannot recover it. See the failure table for the escrow |
| Dispute resolver | The person both sides chose, never Fulcrum by default | Use a multi-signature wallet for larger jobs |
| Fulcrum fee wallet | Fulcrum | It only receives fees. A thief could take collected fees, edit unfunded escrows or open disputes, but not move escrow money. Keep it in a hardware wallet before mainnet |
| Contract deployer | Fulcrum | No power after deploy. The rule contract has no admin and no upgrade function |

- Signing happens in the user's wallet through Stellar Wallets Kit. No secret key reaches the website.
- The website has no server and no database. It stores no personal data.
- Test keys never go in the repository.

## 4. Failure and recovery

| What goes wrong | What happens to the money | What to do |
|---|---|---|
| The result is a Fail | Stays in escrow | Client or payee opens a dispute, and the resolver returns the money to the client |
| Client never approves | Stays in escrow. **There is no automatic timeout** | Payee opens a dispute. The resolver pays them based on the on-chain Pass |
| Payee disappears | Stays in escrow | Client opens a dispute and the resolver refunds them |
| Payee never releases after approval | Stays in escrow | Nobody else can release. Either side can still open a dispute |
| **Resolver is unavailable** | If client and payee agree, approve and release still work. If they disagree, **the money is stuck** | Agree on a reachable resolver before funding, or a 2-of-3 multi-signature wallet |
| Escrow funded with too much | The extra stays after release | The resolver returns it with "withdraw remaining funds" |
| Nobody runs the second check | Result stays Pending | Anyone can run it later. It then reads the balance at that later moment |
| Check stays Pending because the developer's contract uses too much computing | Stays in escrow | Treat it as a Fail and use the dispute path |
| Fulcrum's website is down | Not affected | Use any Stellar tool with the contract address |
| Fulcrum shuts down | Not affected | Everything above still works without Fulcrum |

**Fees apply to refunds too.** When a resolver splits or returns money, the escrow takes the platform fee and the 0.3%
protocol fee from every share, including the client's refund. On a full refund of $500 at a 10% fee, the client gets
$448.50 back, $50 goes to Fulcrum and $1.50 to Trustless Work. The testnet run shows this: a 10 USDC refund returned 8.97. Fulcrum cannot switch this off in the escrow, so the
policy is that **Fulcrum sends its fee back by hand on a refund**. That step depends on Fulcrum keeping its word.

## 5. Before mainnet

1. An independent audit of the campaign contract and the rule contract.
2. Close the open threats above, starting with one balance passing for many wallets.
3. YouTube's position on paying creators by view target, and a safer home for the checker's key.
4. A CA's and a lawyer's opinion on the India rules.
