// Full brand campaign run on Stellar testnet, with new test accounts and test USDC.
//   node scripts/e2e-campaign.cjs
// Uses the real view checker code, but YouTube's answers are SIMULATED here, so
// the run needs no API key and no video with real views. Review is 20 seconds and
// grace 45, so expiry can be tested too. Writes docs/evidence-campaign.json.
const fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..'), at = (p) => path.join(ROOT, p);
const S = require(at('web/stellar-sdk.min.js'));
const { run } = require('./check-views.cjs');
const { Keypair, Asset, Operation, TransactionBuilder, Networks, rpc, Address, nativeToScVal, scValToNative, xdr } = S;
const cfg = JSON.parse(fs.readFileSync(at('web/payouts.json')));
const USDC = new Asset('USDC', 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5');
const WASM = path.join(process.env.WASM_DIR || at('target/wasm32v1-none/release'), 'fulcrum_campaign.wasm');
const server = new rpc.Server(cfg.rpc);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const steps = [];
const log = (what, hash) => { steps.push({ what, hash }); console.log(what, hash || ''); };

const names = ['brand', 'ann', 'ben', 'checker'];
const K = Object.fromEntries(names.map((n) => [n, Keypair.random()]));
const G = Object.fromEntries(names.map((n) => [n, K[n].publicKey()]));
const sign = async (x, who) => { const t = TransactionBuilder.fromXDR(x, Networks.TESTNET); t.sign(Object.values(K).find((k) => k.publicKey() === who)); return t.toXDR(); };

async function submit(who, op, soroban) {
  let tx = new TransactionBuilder(await server.getAccount(G[who]), { fee: '1000000', networkPassphrase: Networks.TESTNET }).addOperation(op).setTimeout(120).build();
  if (soroban) tx = await server.prepareTransaction(tx);
  tx.sign(K[who]);
  const sent = await server.sendTransaction(tx);
  for (let i = 0; i < 60; i++) { const r = await server.getTransaction(sent.hash); if (r.status === 'SUCCESS') return { hash: sent.hash, value: r.returnValue && scValToNative(r.returnValue) }; if (r.status === 'FAILED') break; await sleep(1000); }
  throw new Error(`${who} transaction failed ${sent.hash} ${sent.status}`);
}
async function refused(what, promise, code) {
  let err; try { await promise; } catch (e) { err = e; }
  assert(err && err.message.includes(`Error(Contract, #${code})`), `${what}: expected refusal ${code}, got ${err ? err.message.slice(0, 300) : 'success'}`);
  log('Refused: ' + what);
}

(async () => {
  await Promise.all(names.map(async (n) => {
    const r = await fetch('https://friendbot.stellar.org/?addr=' + G[n]); if (!r.ok) throw new Error('friendbot ' + r.status);
    if (n !== 'checker') await submit(n, Operation.changeTrust({ asset: USDC }));
  }));
  await submit('brand', Operation.pathPaymentStrictReceive({ sendAsset: Asset.native(), sendMax: '5000', destination: G.brand, destAsset: USDC, destAmount: '60', path: [] }));

  const m = (o) => xdr.ScVal.scvMap(Object.keys(o).sort().map((k) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: o[k] })));
  const a = (x) => new Address(x).toScVal(), u64 = (n) => nativeToScVal(BigInt(n), { type: 'u64' });
  const up = await submit('brand', Operation.uploadContractWasm({ wasm: fs.readFileSync(WASM) }), true);
  const dep = await submit('brand', Operation.createCustomContract({ address: new Address(G.brand), wasmHash: up.value, constructorArgs: [
    m({ token: a(cfg.usdc), oracle: a(G.checker), platform: a(cfg.platform), fee_bps: xdr.ScVal.scvU32(1500), review_secs: u64(20), grace_secs: u64(45) })] }), true);
  const contract = dep.value;
  log('Campaign contract deployed (' + contract + ')', dep.hash);

  const F = globalThis.FulcrumCore(S, cfg), C = globalThis.FulcrumCampaigns(S, F, contract);
  const usd = (n) => BigInt(Math.round(n * 1e7));
  const go = async (what, who, call) => { const r = await F.send(G[who], call, sign); log(what, r.hash); return r.value; };
  const terms = (o) => ({ title: 'Launch video', brief: 'Show the app in use for at least 20 seconds.', target: 10000, reward: usd(10), spots: 2, ends: C.now() + 3600, ...o });

  // YouTube, simulated: what each video looks like right now.
  const tube = {}, video = (id, code, views, privacyStatus = 'public') => { tube[id] = { id, status: { privacyStatus }, snippet: { description: 'Hello ' + code, publishedAt: new Date().toISOString() }, statistics: { viewCount: String(views) } }; };
  const check = (secret = K.checker.secret()) => run({ cfg, contract, secret, lookup: async (ids) => ids.map((i) => tube[i]).filter(Boolean), log: (l) => console.log('   checker:', l) });

  const one = await go('Brand posts a campaign: 2 creators, 10 USDC each at 10,000 views. 23 USDC locked', 'brand', C.calls.create(G.brand, terms({}))).then((v) => v[0] ?? v);
  assert.equal(await F.balance(contract), usd(23));
  // A second campaign that ends in 40 seconds and never reaches its target.
  const two = await go('Brand posts a second campaign that will miss its target. 11.50 USDC locked', 'brand', C.calls.create(G.brand, terms({ spots: 1, ends: C.now() + 40 }))).then((v) => v[0] ?? v);

  const [VA, VB, VC] = ['annVideo_01', 'benVideo-01', 'benVideo-02'];
  video(VA, C.code(one, G.ann), 4000); video(VB, 'no code here', 50000); video(VC, C.code(two, G.ben), 12);
  await Promise.all([go('Creator Ann enters with her video', 'ann', C.calls.enter(one, G.ann, VA)), go('Creator Ben enters the second campaign', 'ben', C.calls.enter(two, G.ben, VC))]);
  await go('Creator Ben enters the first campaign with an off-brief video', 'ben', C.calls.enter(one, G.ben, VB));
  await refused('A creator entering twice', F.send(G.ann, C.calls.enter(one, G.ann, VB), sign), 5);
  await refused('A brand taking the budget back while creators hold spots', F.send(G.brand, C.calls.close(one), sign), 12);
  await refused('The view checker paying before the review time is over', F.send(G.checker, C.calls.confirm(two, G.ben, VC), sign), 10);
  await go('Brand turns Ben\'s video down during the review time, with a reason', 'brand', C.calls.reject(one, G.ben, 'The app is not shown.'));
  assert.equal((await C.mine(one, G.ben)).status, 'Rejected');

  await assert.rejects(check(K.ann.secret()), /not the key/);
  while (C.now() < (await C.mine(one, G.ann)).entered + 26) await sleep(2000);
  assert.equal((await check()).paid, 0); // 4,000 of 10,000 views
  await refused('A brand rejecting after the review time', F.send(G.brand, C.calls.reject(one, G.ann, 'Too late'), sign), 9);
  video(VA, C.code(one, G.ann), 10250);
  const feeBefore = await F.balance(cfg.platform);
  const r = await check(); assert.equal(r.paid, 1); log('View checker confirms Ann\'s video (simulated 10,250 views). 10 USDC to Ann, 1.50 to Fulcrum', r.hashes[0]);
  assert.equal(await F.balance(G.ann), usd(10));
  assert.equal(await F.balance(cfg.platform) - feeBefore, usd(1.5));
  assert.equal((await check()).checked <= 1, true); // Ann is never paid twice
  assert.equal(await F.balance(G.ann), usd(10));

  await go('Brand closes the first campaign: 11.50 USDC for the unused spot comes back, no fee', 'brand', C.calls.close(one));
  const c2 = await C.get(two); while (C.now() < c2.ends + 45 + 6) await sleep(2000);
  await refused('The view checker paying after the grace time', F.send(G.checker, C.calls.confirm(two, G.ben, VC), sign), 3);
  await go('Brand closes the campaign that missed its target: all 11.50 USDC comes back', 'brand', C.calls.close(two));
  assert.equal(await F.balance(contract), 0n);
  assert.equal(await F.balance(G.brand), usd(60 - 11.5));

  fs.writeFileSync(at('docs/evidence-campaign.json'), JSON.stringify({ date: new Date().toISOString().slice(0, 10), contract, views: 'simulated', accounts: { ...G, platform: cfg.platform }, steps }, null, 2) + '\n');
  console.log('ALL CHECKS PASSED');
})().catch((e) => { console.error(e); process.exit(1); });
