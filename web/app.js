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

const COPY = {
  job: {
    Pass: ['Code passed every test', 'The developer\'s contract gave the right answer on every test call. Payout unlocked.'],
    Fail: ['Code failed a test', 'At least one answer was wrong, so the payout stays locked.'],
    Pending: ['Still checking', 'The check has not been run yet.'],
  },
  wallet: {
    Pass: ['Wallet kept its balance', 'This fan wallet held the required USDC at both checks. It counts toward the payout.'],
    Fail: ['Wallet sent funds away', 'It dropped below the required balance, so it does not count.'],
    Pending: ['Still checking', 'The second check has not been run yet.'],
  },
};
function row(kind, state, link) {
  if (state === 'NotFound' || state === 'Error') return '';
  const [title, text] = COPY[kind][state];
  const who = kind === 'job' ? 'Developer' : 'Creator';
  const badge = state === 'Pass' ? 'PASS' : state === 'Fail' ? 'FAIL' : 'WAIT';
  return `<div class="rc ${state}"><div class="rt"><span class="rwho">${who}</span><span class="badge">${badge}</span></div><h3>${title}</h3><p>${text}</p><a href="${link}" target="_blank" rel="noopener">See it on Stellar</a></div>`;
}

async function load() {
  $('status').textContent = 'Checking the chain...';
  const cfg = await (await fetch('config.json', { cache: 'no-store' })).json();
  const { nativeToScVal, Address } = StellarSdk;
  const addr = (a) => new Address(a).toScVal();
  $('contract').innerHTML = `<a href="${EXPLORER}contract/${cfg.rule}" target="_blank" rel="noopener">View the contract</a>`;
  const jobs = await Promise.all(cfg.jobs.map(async (j) => ({
    j, s: await readOutcome(cfg, 'job_outcome', [addr(cfg.client), nativeToScVal(j.id, { type: 'u64' })]).catch(() => 'Error'),
  })));
  const wallets = await Promise.all(cfg.wallets.map(async (w) => ({
    w, s: await readOutcome(cfg, 'wallet_outcome', [addr(cfg.client), addr(w.address)]).catch(() => 'Error'),
  })));
  const jrows = jobs.map(({ s }) => row('job', s, `${EXPLORER}contract/${cfg.dev}`));
  const wrows = wallets.map(({ w, s }) => row('wallet', s, `${EXPLORER}account/${w.address}`));
  $('rows').innerHTML = [...jrows, ...wrows].join('');
  const all = [...jobs, ...wallets].map((x) => x.s);
  const n = (k) => all.filter((s) => s === k).length;
  $('stats').innerHTML = [['Passed', n('Pass')], ['Failed', n('Fail')]]
    .map(([l, v]) => `<div><b>${v}</b>${l}</div>`).join('');
  $('status').textContent = 'Updated ' + new Date().toLocaleTimeString();
}

$('refresh').addEventListener('click', () => load().catch((e) => ($('status').textContent = 'Could not load: ' + e.message)));
load().catch((e) => ($('status').textContent = 'Could not load: ' + e.message));
setInterval(() => load().catch(() => {}), 20000);
window.fulcrumReload = load;
