// The view checker. Reads public YouTube view counts and confirms, on-chain,
// every entry whose video reached its campaign's target. The contract then pays
// the creator. It runs on a schedule in .github/workflows/check-views.yml.
//
//   YOUTUBE_API_KEY=... CHECKER_SECRET=S... node scripts/check-views.cjs
//
// This is the one trusted party in a campaign. Its key can only trigger a reward
// for a creator who entered and passed review. See docs/TRUST_MODEL.md.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const S = require(path.join(ROOT, 'web/stellar-sdk.min.js'));
require(path.join(ROOT, 'web/escrow-core.js'));
require(path.join(ROOT, 'web/campaign-core.js'));

// The rules a video must meet, in the order a creator would want to hear them.
// `v` is one item from YouTube's videos.list, or undefined when it is not there.
function decide(v, campaign, code) {
  if (!v) return { ok: false, why: 'the video is private, deleted or does not exist' };
  if (v.status.privacyStatus !== 'public') return { ok: false, why: 'the video is not public yet' };
  if (!(v.snippet.description || '').includes(code)) return { ok: false, why: `the description does not contain ${code}` };
  if (Date.parse(v.snippet.publishedAt) / 1000 < campaign.created) return { ok: false, why: 'the video is older than the campaign' };
  // YouTube leaves viewCount out when the owner hides it.
  if (v.statistics.viewCount === undefined) return { ok: false, why: 'the view count is hidden' };
  if (Number(v.statistics.viewCount) < campaign.target) return { ok: false, why: 'the view target has not been reached yet' };
  return { ok: true };
}

// Looks up to 50 videos up in one request, which costs one of the 10,000 free daily units.
async function youtube(ids, key) {
  const url = 'https://www.googleapis.com/youtube/v3/videos?' + new URLSearchParams({ part: 'snippet,statistics,status', id: ids.join(','), maxResults: '50' });
  const r = await fetch(url, { headers: { 'X-goog-api-key': key } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`YouTube refused the request (${r.status}): ${(body.error && body.error.message) || 'no reason given'}`);
  return body.items;
}

// lookup(ids) returns YouTube items. log(line) reports each decision.
async function run({ cfg, contract, secret, lookup, log = console.log }) {
  const F = globalThis.FulcrumCore(S, cfg), C = globalThis.FulcrumCampaigns(S, F, contract);
  const key = S.Keypair.fromSecret(secret), me = key.publicKey();
  const sign = async (x) => { const t = S.TransactionBuilder.fromXDR(x, S.Networks.TESTNET); t.sign(key); return t.toXDR(); };
  const s = await C.settings();
  if (s.oracle !== me) throw new Error('CHECKER_SECRET is not the key this campaign contract trusts.');

  const now = C.now(), due = [];
  for (const c of await C.all()) {
    if (c.closed || now >= c.ends + s.grace) continue;
    for (const e of c.entries) if (e.status === 'Open' && now >= e.entered + s.review) due.push({ c, e });
  }
  const videos = new Map(), ids = [...new Set(due.map((d) => d.e.video))];
  for (let i = 0; i < ids.length; i += 50) for (const v of await lookup(ids.slice(i, i + 50))) videos.set(v.id, v);

  let paid = 0, failed = 0; const hashes = [];
  for (const { c, e } of due) {
    const name = `Campaign ${c.id}, video ${e.video}`;
    const d = decide(videos.get(e.video), c, C.code(c.id, e.creator));
    if (!d.ok) { log(`${name}: not paid, ${d.why}.`); continue; }
    // One creator's problem, such as a wallet without USDC, must not stop the others.
    try { const r = await F.send(me, C.calls.confirm(c.id, e.creator, e.video), sign); hashes.push(r.hash); paid++; log(`${name}: paid. ${cfg.explorer}tx/${r.hash}`); }
    catch (err) { failed++; log(`${name}: target reached, but the payment did not go through. ${String(err.message).slice(0, 200)}`); }
  }
  log(`${due.length} checked, ${paid} paid, ${failed} failed.`);
  return { checked: due.length, paid, failed, hashes };
}

module.exports = { decide, run };

if (require.main === module) {
  const { YOUTUBE_API_KEY, CHECKER_SECRET } = process.env;
  if (!YOUTUBE_API_KEY || !CHECKER_SECRET) { console.error('Set YOUTUBE_API_KEY and CHECKER_SECRET first.'); process.exit(1); }
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'web/payouts.json')));
  const { contract } = JSON.parse(fs.readFileSync(path.join(ROOT, 'web/campaigns.json')));
  run({ cfg, contract, secret: CHECKER_SECRET, lookup: (ids) => youtube(ids, YOUTUBE_API_KEY) })
    .then((r) => { if (r.failed) process.exitCode = 1; })
    .catch((e) => { console.error(e.message); process.exit(1); });
}
