// Full Fulcrum run on Stellar testnet, with new test accounts and test USDC.
//   node scripts/e2e.cjs            (build the contracts first, see docs/EVIDENCE.md)
// Deploys the rule contract, runs both rules to a Pass and a Fail, and takes four
// escrows through payment, dispute, refund and leftover money. Every step is
// checked. Writes docs/evidence.json, web/payouts.json and web/config.json.
const fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..'), at = (p) => path.join(ROOT, p);
const S = require(at('web/stellar-sdk.min.js'));
require(at('web/escrow-core.js'));
const { Keypair, Asset, Operation, TransactionBuilder, Networks, rpc, Address, nativeToScVal, scValToNative } = S;
const PASS = Networks.TESTNET, HORIZON = 'https://horizon-testnet.stellar.org';
const cfg = { ...JSON.parse(fs.readFileSync(at('web/payouts.json'))), escrows: [] };
const USDC = new Asset('USDC', 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5');
const WASM = process.env.WASM_DIR || at('target/wasm32v1-none/release');
const WINDOW = 20, MIN = 50000000n; // 20 ledgers instead of 7 days, 5 USDC
const server = new rpc.Server(cfg.rpc);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const steps = [];
const log = (section, what, hash) => { steps.push({ section, what, hash }); console.log(`[${section}] ${what} ${hash || ''}`); };

const names = ['client', 'developer', 'creator', 'resolver', 'fan1', 'fan2'];
const K = Object.fromEntries(names.map((n) => [n, Keypair.random()]));
const G = Object.fromEntries(names.map((n) => [n, K[n].publicKey()]));
const sign = async (x, who) => { const t = TransactionBuilder.fromXDR(x, PASS); t.sign(Object.values(K).find((k) => k.publicKey() === who)); return t.toXDR(); };

async function submit(who, ops, soroban) {
  let tx = new TransactionBuilder(await server.getAccount(G[who]), { fee: '100000', networkPassphrase: PASS });
  ops.forEach((o) => tx.addOperation(o)); tx = tx.setTimeout(120).build();
  if (soroban) tx = await server.prepareTransaction(tx);
  tx.sign(K[who]);
  const sent = await server.sendTransaction(tx);
  for (let i = 0; i < 60; i++) { const r = await server.getTransaction(sent.hash); if (r.status === 'SUCCESS') return { hash: sent.hash, value: r.returnValue && scValToNative(r.returnValue) }; if (r.status === 'FAILED') break; await sleep(1000); }
  throw new Error(`${who} transaction failed ${sent.hash} ${sent.status}`);
}
async function deploy(file, args) {
  const up = await submit('client', [Operation.uploadContractWasm({ wasm: fs.readFileSync(path.join(WASM, file)) })], true);
  const c = await submit('client', [Operation.createCustomContract({ address: new Address(G.client), wasmHash: up.value, constructorArgs: args })], true);
  return { id: c.value, hash: c.hash };
}
async function refused(what, promise, pattern) {
  let err; try { await promise; } catch (e) { err = e; }
  assert(err && pattern.test(err.message), `${what}: expected a refusal, got ${err ? err.message.slice(0, 300) : 'success'}`);
  log('Refused', what);
}

(async () => {
  // Accounts and test USDC (bought with free test XLM on the testnet exchange).
  await Promise.all(names.map(async (n) => {
    const r = await fetch('https://friendbot.stellar.org/?addr=' + G[n]); if (!r.ok) throw new Error('friendbot ' + r.status);
    await submit(n, [Operation.changeTrust({ asset: USDC })]);
  }));
  await Promise.all([['client', '100'], ['fan1', '10'], ['fan2', '10']].map(([n, usd]) => submit(n, [Operation.pathPaymentStrictReceive({
    sendAsset: Asset.native(), sendMax: '3000', destination: G[n], destAsset: USDC, destAmount: usd, path: [] })])));

  const dev = await deploy('fulcrum_sample_dev.wasm', []);
  log('Setup', 'Sample developer contract deployed', dev.hash);
  const rule = await deploy('fulcrum_rule.wasm', [nativeToScVal(WINDOW, { type: 'u32' }), new Address(cfg.usdc).toScVal(), nativeToScVal(MIN, { type: 'i128' })]);
  log('Setup', 'Rule contract deployed', rule.hash);
  cfg.rule = rule.id;
  const F = globalThis.FulcrumCore(S, cfg);
  const go = async (section, what, who, call) => { const r = await F.send(G[who], call, sign); log(section, what, r.hash); return r; };
  const open = async (section, o, label, funded = o.amount) => {
    const e = F.newEscrow({ client: G.client, resolver: G.resolver, ...o });
    const id = (await go(section, 'Escrow created', 'client', F.calls.createEscrow(G.client, e))).value[0];
    assert(await F.isEscrow(id)); 
    await go(section, `Client funds ${F.fromUnits(funded)} USDC`, 'client', F.calls.fund(id, G.client, await F.getEscrow(id), funded));
    assert.equal(await F.balance(id), funded);
    cfg.escrows.push({ id, label }); return id;
  };
  const usd = (n) => BigInt(n) * 10000000n;

  // Rule 2: contract check.
  const t = (fn, args, expected) => ({ fn, args, expected });
  const good = [t('add', [2, 3], 5), t('add', [10, 5], 15), t('mul', [3, 4], 12), t('mul', [0, 9], 0), t('add', [100, 1], 101)];
  await go('Contract check', 'Client saves 5 test calls (job 1)', 'client', F.calls.createJob(G.client, 1, dev.id, good));
  await go('Contract check', 'Client saves 2 test calls, one the contract gets wrong (job 2)', 'client', F.calls.createJob(G.client, 2, dev.id, [t('mul', [3, 4], 12), t('add', [2, 3], 6)]));

  // Rule 1: both fans join, then one moves the money away.
  const min = MIN;
  await go('Wallet rule', 'Fan 1 joins the creator', 'fan1', F.calls.join(G.fan1, G.creator, min));
  await go('Wallet rule', 'Fan 2 joins the creator', 'fan2', F.calls.join(G.fan2, G.creator, min));
  const joined = (await server.getLatestLedger()).sequence;
  await refused('A wallet joining twice', F.send(G.fan1, F.calls.join(G.fan1, G.creator, min), sign), /#1\)/);
  await refused('A wallet promising less than the minimum', F.send(G.fan1, F.calls.join(G.fan1, G.client, 1n), sign), /#11\)/);
  await refused('Checking a wallet before the window ends', F.send(G.creator, F.calls.checkWallet(G.creator, G.fan1), sign), /#3\)/);
  log('Wallet rule', 'Fan 2 sends 9 USDC away', (await submit('fan2', [Operation.payment({ destination: G.fan1, asset: USDC, amount: '9' })])).hash);

  // Escrow A: developer job that passes. 10% fee.
  let s = 'Developer payout';
  const A = await open(s, { kind: 'job', n: 1, title: 'Calculator contract', amount: usd(20), payee: G.developer }, 'Developer job, passed and paid');
  assert.equal((await F.proof(await F.getEscrow(A))).ok, false);
  let r = await go('Contract check', 'Anyone runs the check on job 1: Pass (called by the developer)', 'developer', F.calls.checkContract(G.client, 1));
  assert.equal(await F.jobOutcome(G.client, 1), 'Pass');
  await refused('Running a decided check again', F.send(G.developer, F.calls.checkContract(G.client, 1), sign), /#9\)/);
  await go(s, 'Developer submits the result', 'developer', F.calls.submit(A, G.developer, 'Job 1 passed: ' + r.hash));
  assert.equal((await F.proof(await F.getEscrow(A))).ok, true);
  await refused('Developer releasing before approval', F.send(G.developer, F.calls.release(A, G.developer), sign), /Error\(Contract/);
  await refused('Developer approving their own work', F.send(G.developer, F.calls.approve(A, G.developer), sign), /Error\(Contract/);
  await go(s, 'Client approves after the Pass', 'client', F.calls.approve(A, G.client));
  const feeBefore = await F.balance(cfg.platform);
  await go(s, 'Developer releases: 17.94 to them, 2.00 fee to Fulcrum, 0.06 to Trustless Work', 'developer', F.calls.release(A, G.developer));
  assert.equal(await F.balance(G.developer), 179400000n);
  assert.equal(await F.balance(cfg.platform) - feeBefore, usd(2));

  // Escrow C: developer job that fails, disputed and split by the resolver.
  s = 'Disputed job';
  const C = await open(s, { kind: 'job', n: 2, title: 'Broken calculator', amount: usd(10), payee: G.developer }, 'Developer job, failed and disputed');
  await go('Contract check', 'Anyone runs the check on job 2: Fail (called by the resolver)', 'resolver', F.calls.checkContract(G.client, 2));
  assert.equal(await F.jobOutcome(G.client, 2), 'Fail');
  await go(s, 'Client opens a dispute', 'client', F.calls.dispute(C, G.client));
  await go(s, 'Resolver splits 10 USDC: 8 to the client, 2 to the developer, before fees', 'resolver', F.calls.resolve(C, G.resolver, [[G.client, usd(8)], [G.developer, usd(2)]]));
  assert.equal(F.stage(await F.getEscrow(C), await F.balance(C)), 'Settled'); assert.equal(await F.balance(C), 0n);

  // Escrow D: nothing delivered, full refund.
  s = 'Refund';
  const D = await open(s, { kind: 'job', n: 3, title: 'Work never delivered', amount: usd(10), payee: G.developer }, 'Nothing delivered, client refunded');
  await go(s, 'Client opens a dispute', 'client', F.calls.dispute(D, G.client));
  const before = await F.balance(G.client);
  await go(s, 'Resolver returns the unspent money to the client: 8.97 back, 1.00 and 0.03 kept as fees', 'resolver', F.calls.resolve(D, G.resolver, [[G.client, usd(10)]]));
  assert.equal(await F.balance(G.client) - before, 89700000n);

  // Escrow B: creator campaign needing one verified wallet. 15% fee, 5 USDC too much in the escrow.
  s = 'Creator payout';
  const B = await open(s, { kind: 'wallets', n: 1, title: 'Creator campaign', amount: usd(20), payee: G.creator }, 'Creator campaign, passed and paid', usd(25));
  while ((await server.getLatestLedger()).sequence < joined + WINDOW + 1) await sleep(3000);
  await go('Wallet rule', 'Anyone checks fan 1 again: Pass, balance kept', 'creator', F.calls.checkWallet(G.creator, G.fan1));
  await go('Wallet rule', 'Anyone checks fan 2 again: Fail, balance moved', 'creator', F.calls.checkWallet(G.creator, G.fan2));
  assert.equal(await F.walletOutcome(G.creator, G.fan1), 'Pass'); assert.equal(await F.walletOutcome(G.creator, G.fan2), 'Fail');
  await go(s, 'Creator submits the wallets', 'creator', F.calls.submit(B, G.creator, [G.fan1, G.fan2].join(' ')));
  const p = await F.proof(await F.getEscrow(B)); assert.equal(p.ok, true); assert.equal(p.verified, 1);
  await go(s, 'Client approves after the Pass', 'client', F.calls.approve(B, G.client));
  await go(s, 'Creator releases: 16.94 to them, 3.00 fee to Fulcrum, 0.06 to Trustless Work', 'creator', F.calls.release(B, G.creator));
  assert.equal(await F.balance(G.creator), 169400000n);
  await go(s, 'Resolver returns the unspent 5 USDC to the client, less 15.3% fees', 'resolver', F.calls.withdraw(B, G.resolver, [[G.client, usd(5)]]));
  assert.equal(await F.balance(B), 0n);

  fs.writeFileSync(at('web/payouts.json'), JSON.stringify(cfg, null, 2) + '\n');
  fs.writeFileSync(at('web/config.json'), JSON.stringify({ rule: rule.id, dev: dev.id, client: G.client, creator: G.creator,
    jobs: [{ id: 1, label: '5 test calls, all correct' }, { id: 2, label: '2 test calls, one wrong' }],
    wallets: [{ label: 'Fan 1 (kept balance)', address: G.fan1 }, { label: 'Fan 2 (sent funds away)', address: G.fan2 }], usdc: cfg.usdc }, null, 2) + '\n');
  fs.writeFileSync(at('docs/evidence.json'), JSON.stringify({ date: new Date().toISOString().slice(0, 10), rule: rule.id, dev: dev.id, accounts: { ...G, platform: cfg.platform }, escrows: cfg.escrows, steps }, null, 2) + '\n');
  console.log('ALL CHECKS PASSED');
})().catch((e) => { console.error(e); process.exit(1); });
