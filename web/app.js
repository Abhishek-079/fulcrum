// Fulcrum dashboard: read-only. Asks the rule contract for results by simulating
// a call, so nothing is signed, nothing is spent, and no wallet is needed.
const RPC_URL = 'https://soroban-testnet.stellar.org';
const EXPLORER = 'https://stellar.expert/explorer/testnet/';
const short = (a) => (a && a.length > 12 ? a.slice(0, 6) + '...' + a.slice(-6) : a || '');
const $ = (id) => document.getElementById(id);
const WALLET_RULE = document.body.hasAttribute('data-wallet-rule');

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
function row(kind, state, link, idLabel, id) {
  if (state === 'NotFound' || state === 'Error') return '';
  const [title, text] = COPY[kind][state];
  const badge = state === 'Pending' ? 'Wait' : state;
  return `<div class="rc ${state}"><span class="badge">${badge}</span><div><h3>${title}</h3><p>${text}</p></div><div class="id">${idLabel}<code>${id}</code></div><a href="${link}" target="_blank" rel="noopener">See it on Stellar</a></div>`;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// The newest campaigns, or nothing if they cannot be read right now.
async function campaignRows() {
  if (WALLET_RULE) return '';
  const get = async (f) => (await fetch(f, { cache: 'no-store' })).json();
  const [pay, camp] = await Promise.all([get('payouts.json'), get('campaigns.json')]);
  const F = FulcrumCore(StellarSdk, pay), C = FulcrumCampaigns(StellarSdk, F, camp.contract);
  return (await C.all()).reverse().slice(0, 3).map((c) => {
    const st = C.state(c), paid = c.paid ? `${c.paid} paid so far.` : 'Nobody paid yet.';
    return `<div class="rc ${st === 'Open' ? 'Pass' : ''}"><span class="badge">${st}</span><div><h3>${esc(c.title)}</h3><p>${F.fromUnits(c.reward)} USDC per creator at ${c.target.toLocaleString('en')} views. ${paid}</p></div><div class="id">Brand campaign<code>#${c.id}</code></div><a href="campaigns.html?id=${c.id}#use">Open</a></div>`;
  }).join('');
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
  // The fan wallet check has its own page. The front page shows brand campaigns instead.
  const wallets = await Promise.all((WALLET_RULE ? cfg.wallets : []).map(async (w) => ({
    w, s: await readOutcome(cfg, 'wallet_outcome', [addr(cfg.creator || cfg.client), addr(w.address)]).catch(() => 'Error'),
  })));
  const jrows = jobs.map(({ j, s }) => row('job', s, `${EXPLORER}contract/${cfg.dev}`, 'Developer job', '#' + j.id));
  const wrows = wallets.map(({ w, s }) => row('wallet', s, `${EXPLORER}account/${w.address}`, 'Fan wallet', short(w.address)));
  const crows = await campaignRows().catch(() => '');
  const all = [...jobs, ...wallets].map((x) => x.s);
  // If nothing could be read, say so instead of showing "0 passed, 0 failed".
  if (all.length && all.every((s) => s === 'Error')) throw new Error('Stellar testnet did not answer');
  $('rows').innerHTML = [crows, ...jrows, ...wrows].join('') || '<p class="empty">No results recorded yet.</p>';
  const n = (k) => all.filter((s) => s === k).length;
  $('stats').innerHTML = [[WALLET_RULE ? 'passed' : `code ${n('Pass') === 1 ? 'test' : 'tests'} passed`, n('Pass')], ['failed', n('Fail')]]
    .map(([l, v]) => `<span>${v} ${l}</span>`).join('');
  $('status').textContent = 'Updated ' + new Date().toLocaleTimeString();
}

function failed(e) {
  $('status').textContent = 'Could not load: ' + e.message;
  // Keep results that are already on screen. Only replace the loading placeholder.
  if (!$('rows').querySelector('.rc')) $('rows').innerHTML = '<p class="empty">Results could not be read right now. Press Refresh to try again.</p>';
}

$('refresh').addEventListener('click', () => load().catch(failed));
load().catch(failed);
setInterval(() => load().catch(failed), 20000);
window.fulcrumReload = () => load().catch(failed);
