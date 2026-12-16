// Fulcrum dashboard: read-only. Asks the rule contract for results by simulating
// a call, so nothing is signed, nothing is spent, and no wallet is needed.
const RPC_URL = 'https://soroban-testnet.stellar.org';
const EXPLORER = 'https://stellar.expert/explorer/testnet/';
const short = (a) => (a && a.length > 12 ? a.slice(0, 6) + '...' + a.slice(-6) : a || '');
const $ = (id) => document.getElementById(id);

async function readOutcome(cfg, fn, args) {
  const { rpc, Contract, TransactionBuilder, Networks, Account, BASE_FEE, scValToNative } = StellarSdk;
  const server = new rpc.Server(RPC_URL);
  const source = new Account(cfg.client, '0');
  const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(new Contract(cfg.rule).call(fn, ...args))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    if (/Error\(Contract, #(2|7)\)/.test(sim.error) || /NotJoined|JobNotFound/.test(sim.error)) return 'NotFound';
    return 'Error';
  }
  let v = scValToNative(sim.result.retval);
  if (Array.isArray(v)) v = v[0];
  return ['Pass', 'Fail', 'Pending'].includes(v) ? v : 'Error';
}

function row(name, meta, state) {
  const label = state === 'NotFound' ? 'Not found' : state;
  return `<div class="r"><span class="n">${name}<small>${meta}</small></span><span class="strip ${state}"></span><span class="b ${state}">${label}</span></div>`;
}

async function load() {
  $('status').textContent = 'Reading from testnet...';
  const cfg = await (await fetch('config.json', { cache: 'no-store' })).json();
  const { nativeToScVal, Address } = StellarSdk;
  const addr = (a) => new Address(a).toScVal();
  $('contract').innerHTML = `Rule contract: <a href="${EXPLORER}contract/${cfg.rule}" target="_blank" rel="noopener"><code>${short(cfg.rule)}</code></a>`;
  const jobs = await Promise.all(cfg.jobs.map(async (j) => ({
    j, s: await readOutcome(cfg, 'job_outcome', [addr(cfg.client), nativeToScVal(j.id, { type: 'u64' })]).catch(() => 'Error'),
  })));
  const wallets = await Promise.all(cfg.wallets.map(async (w) => ({
    w, s: await readOutcome(cfg, 'wallet_outcome', [addr(cfg.client), addr(w.address)]).catch(() => 'Error'),
  })));
  const jrows = jobs.map(({ j, s }) => row(`Job ${j.id}: ${j.label}`, `contract check &middot; <a href="${EXPLORER}contract/${cfg.dev}" target="_blank" rel="noopener">${short(cfg.dev)}</a>`, s));
  const wrows = wallets.map(({ w, s }) => row(w.label, `wallet rule &middot; <a href="${EXPLORER}account/${w.address}" target="_blank" rel="noopener">${short(w.address)}</a>`, s));
  $('rows').innerHTML = [...jrows, ...wrows].join('');
  const all = [...jobs, ...wallets].map((x) => x.s);
  const n = (k) => all.filter((s) => s === k).length;
  $('stats').innerHTML = [['Pass', n('Pass')], ['Fail', n('Fail')], ['Pending', n('Pending')], ['Checks', all.length]]
    .map(([l, v]) => `<div><b>${v}</b>${l}</div>`).join('');
  $('status').textContent = 'Updated ' + new Date().toLocaleTimeString();
}

$('refresh').addEventListener('click', () => load().catch((e) => ($('status').textContent = 'Could not load: ' + e.message)));
load().catch((e) => ($('status').textContent = 'Could not load: ' + e.message));
setInterval(() => load().catch(() => {}), 20000);
window.fulcrumReload = load;
