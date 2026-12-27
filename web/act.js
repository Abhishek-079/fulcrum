// Fulcrum signing screens. A person connects a wallet (Stellar Wallets Kit),
// then signs one transaction per action. Fulcrum never sees a key.
(function () {
  const S = StellarSdk, { rpc, Contract, TransactionBuilder, Networks, Address, nativeToScVal, scValToNative, xdr, BASE_FEE } = S;
  const PASS = Networks.TESTNET, RPC = 'https://soroban-testnet.stellar.org', EXP = 'https://stellar.expert/explorer/testnet/';
  const server = new rpc.Server(RPC);
  let cfg = null, me = null, kitReady = false;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const sec = $('act');
  if (!sec) return;
  // Fan wallet screens only show on their own page (wallet-rule.html).
  const WALLET_RULE = document.body.hasAttribute('data-wallet-rule');
  sec.innerHTML = `<h2>${WALLET_RULE ? 'Try it in a minute.' : 'Test a developer\'s code.'}</h2>
  <p class="lead">This runs on a test network with play money, so nothing real is at risk. Connect a wallet, pick what you want to do, and press the button.${WALLET_RULE ? '' : ' Creator or brand? Go to <a href="campaigns.html">brand campaigns</a>.'}</p>
  <div class="app">
    <div class="acct" id="acct"><span id="me">No wallet connected</span><button id="connect" class="main">Connect wallet</button></div>
    <p class="hint" id="w-hint">Using Freighter? It is now called Varial, so pick Varial in the list.</p>
    <div class="app-b">
      <div class="tabs" id="tabs"><button data-t="join" class="on" aria-pressed="true">Join a campaign</button><button data-t="job" aria-pressed="false">Set up a code test</button><button data-t="check" aria-pressed="false">Check a result</button></div>
      <div class="panel" id="p-join">
        <h3>Join a creator's campaign</h3>
        <p class="note">You promise to keep some USDC in your wallet. Later, a check proves whether you did.</p>
        <label for="j-creator">Creator's wallet</label><input id="j-creator" class="key" placeholder="Starts with G" autocomplete="off" spellcheck="false">
        <label for="j-min">Keep at least</label><div class="unit"><input id="j-min" value="5" inputmode="decimal"><span>USDC</span></div>
        <div class="go"><button id="do-join" class="main">Join campaign</button></div><div class="msg" id="m-join" role="status"></div>
      </div>
      <div class="panel" id="p-job" hidden>
        <h3>Set up a code test</h3>
        <p class="note">Say what a developer's contract must return. For example: add(2, 3) must give 5. Once saved, it can't be changed.</p>
        <label for="k-target">Developer's contract</label><input id="k-target" class="key" placeholder="Starts with C" autocomplete="off" spellcheck="false">
        <div class="q">Tests, up to five</div>
        <div class="c hd" aria-hidden="true"><span>Function</span><span>Inputs</span><span>Answer</span></div>
        <div class="calls" id="k-calls"></div>
        <button id="add-call">Add another test</button>
        <label for="k-id">Job number (any new number)</label><input id="k-id" value="10" inputmode="numeric">
        <div class="go"><button id="do-job" class="main">Save the test</button></div><div class="msg" id="m-job" role="status"></div>
      </div>
      <div class="panel" id="p-check" hidden>
        <h3>Check a result</h3>
        <p class="note">Anyone can press this. The contract does the check and records Pass or Fail for everyone to see.</p>
        <div id="kind-row"><div class="q">What do you want to check?</div><div class="seg"><button id="c-kind-job" aria-pressed="true">A developer's code</button><button id="c-kind-wallet" aria-pressed="false">A wallet</button></div></div>
        <div id="c-job"><label for="c-client">Who set up the test?</label><input id="c-client" class="key" placeholder="Starts with G" autocomplete="off" spellcheck="false"><label for="c-id">Job number</label><input id="c-id" value="10" inputmode="numeric"></div>
        <div id="c-wallet" hidden><label for="c-creator">Creator's wallet</label><input id="c-creator" class="key" placeholder="Starts with G" autocomplete="off" spellcheck="false"><label for="c-wallet-addr">Wallet to check</label><input id="c-wallet-addr" class="key" placeholder="Starts with G" autocomplete="off" spellcheck="false"></div>
        <div class="go"><button id="do-check" class="main">Run the check</button></div><div class="msg" id="m-check" role="status"></div>
      </div>
    </div>
  </div>`;

  let tab = WALLET_RULE ? 'join' : 'job';
  const tabs = sec.querySelectorAll('#tabs button');
  tabs.forEach((b) => b.addEventListener('click', () => {
    tabs.forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
    tab = b.dataset.t;
    ['join', 'job', 'check'].forEach((t) => ($('p-' + t).hidden = t !== b.dataset.t));
  }));
  let kind = 'job';
  const setKind = (k) => { kind = k; $('c-job').hidden = k !== 'job'; $('c-wallet').hidden = k !== 'wallet';
    $('c-kind-job').setAttribute('aria-pressed', k === 'job'); $('c-kind-wallet').setAttribute('aria-pressed', k === 'wallet'); };
  $('c-kind-job').onclick = () => setKind('job'); $('c-kind-wallet').onclick = () => setKind('wallet');

  if (!WALLET_RULE) { sec.querySelector('[data-t=job]').click(); sec.querySelector('[data-t=join]').hidden = true; $('kind-row').hidden = true; }

  const callRow = (f = '', a = '', e = '') => { const d = document.createElement('div'); d.className = 'c';
    d.innerHTML = `<input class="f" aria-label="Function" placeholder="add" value="${esc(f)}"><input class="a" aria-label="Inputs" placeholder="2, 3" value="${esc(a)}"><input class="e" aria-label="Expected answer" placeholder="5" value="${esc(e)}">`; $('k-calls').appendChild(d); };
  callRow('add', '2, 3', '5'); callRow('mul', '3, 4', '12');
  $('add-call').onclick = () => { callRow(); $('add-call').hidden = $('k-calls').children.length >= 5; };

  // What each refusal from the rule contract means, by error number.
  const REFUSED = { 1: 'This wallet has already joined this campaign.', 2: 'This wallet has not joined that creator\'s campaign.', 3: 'Too early. The waiting time since this wallet joined is not over yet. Try again later.', 4: 'This wallet has already been checked. The result is final.',
    5: 'Five tests at most.', 6: 'Add at least one test.', 7: 'No code test was found with that number for that wallet. Check both and try again.', 8: 'You already used that job number. Pick a new one.', 9: 'This code test has already been checked. The result is final.',
    10: 'Only testnet USDC is accepted.', 11: 'That is below the minimum for this campaign. Keep at least 5 USDC.' };
  const refusal = (e) => { const m = /Error\(Contract, #(\d+)\)/.exec(String((e && e.message) || e)); return m ? Number(m[1]) : 0; };
  const nice = (e) => {
    const m = String((e && e.message) || e), n = refusal(e);
    if (REFUSED[n]) return REFUSED[n];
    if (/closed the modal|reject|declin|denied|cancel/i.test(m)) return 'No problem. The wallet window was closed, so nothing was sent. Press the button to try again.';
    if (/Account not found|status code 404/i.test(m)) return 'This wallet has no test XLM yet. Add some in your wallet app (on testnet), then try again.';
    if (/queue full|retry later|Too Many|status code (429|503)/i.test(m)) return 'Stellar testnet is busy. Please try again in a moment.';
    if (/HostError|Budget/i.test(m)) return 'The contract could not run this. Check what you typed and try again.';
    if (/Failed to fetch|Network ?Error|timeout/i.test(m)) return 'Could not reach Stellar testnet. Please try again in a moment.';
    return m.length > 220 ? 'Something went wrong on the network. Please try again.' : m;
  };
  // Checks on what was typed, so mistakes are caught before a wallet opens.
  const { StrKey } = S;
  const need = (id, what, letter) => { const v = $(id).value.trim(); if (!(letter === 'C' ? StrKey.isValidContract(v) : StrKey.isValidEd25519PublicKey(v))) throw new Error(`Check ${what}. It starts with ${letter} and has 56 characters.`); return v; };
  const jobNumber = (id) => { const v = $(id).value.trim(); if (!/^\d{1,18}$/.test(v)) throw new Error('The job number must be a whole number, like 10.'); return v; };
  const whole = (s, what) => { if (!/^-?\d{1,38}$/.test(s)) throw new Error(`${what} must be a whole number, like 5.`); return s; };
  const units = (text) => { const m = /^(\d{1,12})(?:\.(\d{1,7}))?$/.exec(text.trim()); if (!m) throw new Error('Enter an amount like 5 or 7.50.'); return BigInt(m[1]) * 10000000n + BigInt((m[2] || '').padEnd(7, '0')); };
  const say = (id, text, cls) => { const m = $(id); m.className = 'msg ' + (cls || ''); m.innerHTML = text; };
  const addr = (a) => new Address(a.trim()).toScVal();
  const i128 = (n) => nativeToScVal(BigInt(n), { type: 'i128' });
  const u64 = (n) => nativeToScVal(BigInt(n), { type: 'u64' });
  const sym = (s) => xdr.ScVal.scvSymbol(s);
  const entry = (k, v) => new xdr.ScMapEntry({ key: sym(k), val: v });

  async function ensureKit() {
    if (kitReady) return;
    const K = window.SWK.StellarWalletsKit;
    K.init({ modules: window.SWK.modules(), network: PASS, theme: window.SWK.theme });
    kitReady = true;
  }
  let demo = null;
  async function ready() {
    if (cfg) return;
    const r = await fetch('config.json', { cache: 'no-store' }); if (!r.ok) throw new Error('This page did not load fully. Please refresh it.');
    const c = await r.json(); cfg = c; demo = c.creator || c.client;
    if (!$('k-target').value) $('k-target').value = c.dev; if (!$('j-creator').value) $('j-creator').value = demo; if (!$('c-client').value) $('c-client').value = c.client;
  }
  async function connect() {
    await ensureKit();
    const { address } = await window.SWK.StellarWalletsKit.authModal();
    me = address; $('me').textContent = 'Connected: ' + me.slice(0, 4) + '...' + me.slice(-4);
    $('acct').classList.add('on'); $('connect').textContent = 'Switch wallet'; $('connect').classList.remove('main');
    ['m-join', 'm-job', 'm-check'].forEach((id) => { if ($(id).classList.contains('err')) say(id, ''); });
    // Suggest this wallet where it makes sense, without touching anything the person typed.
    const old = connect.last; connect.last = me;
    const mine = (id, also) => { const v = $(id).value.trim(); if (!v || v === also || v === old) $(id).value = me; };
    mine('c-client', cfg && cfg.client); mine('c-wallet-addr');
    if (!$('c-creator').value && demo) $('c-creator').value = demo;
  }
  $('connect').onclick = () => connect().catch((e) => say('m-' + tab, esc(nice(e)), 'err'));

  async function send(fn, args, outId) {
    await ready();
    if (!me) await connect();
    say(outId, 'Getting things ready...');
    const account = await server.getAccount(me);
    let tx = new TransactionBuilder(account, { fee: '100000', networkPassphrase: PASS })
      .addOperation(new Contract(cfg.rule).call(fn, ...args)).setTimeout(120).build();
    tx = await server.prepareTransaction(tx);
    say(outId, 'Please approve in your wallet window.');
    const { signedTxXdr } = await window.SWK.StellarWalletsKit.signTransaction(tx.toXDR(), { networkPassphrase: PASS, address: me });
    say(outId, 'Sending...');
    const sent = await server.sendTransaction(TransactionBuilder.fromXDR(signedTxXdr, PASS));
    if (sent.status !== 'PENDING' && sent.status !== 'DUPLICATE') throw new Error('The network did not accept it. Please try again.');
    let r; for (let i = 0; i < 60; i++) { r = await server.getTransaction(sent.hash); if (r.status !== 'NOT_FOUND') break; await new Promise((z) => setTimeout(z, 1500)); }
    const link = `<a href="${EXP}tx/${sent.hash}" target="_blank" rel="noopener">see it on Stellar</a>`;
    if (r.status === 'NOT_FOUND') throw new Error('Still waiting for the network. Wait a minute and check the live results before trying again.');
    if (r.status !== 'SUCCESS') throw new Error('It was sent, but the contract refused it. Nothing changed. Please try again.');
    return { r, link };
  }
  async function usdcOf(who) {
    const tx = new TransactionBuilder(new S.Account(who, '0'), { fee: BASE_FEE, networkPassphrase: PASS }).addOperation(new Contract(cfg.usdc).call('balance', addr(who))).setTimeout(30).build();
    const sim = await server.simulateTransaction(tx);
    if (!rpc.Api.isSimulationError(sim)) return scValToNative(sim.result.retval);
    if (/trustline|#13\)|MissingValue|#6\)/i.test(sim.error)) return 0n; // no account or no USDC yet
    throw new Error(sim.error);
  }
  const outcomeText = (r) => { try { let v = scValToNative(r.returnValue); if (Array.isArray(v)) v = v[0]; return v; } catch (e) { return null; } };
  const wrap = (btn, out, fn) => { $(btn).onclick = async () => { $(btn).disabled = true; try { await fn(); if (window.fulcrumReload) window.fulcrumReload(); } catch (e) { say(out, esc(nice(e)), 'err'); } $(btn).disabled = false; }; };

  wrap('do-join', 'm-join', async () => {
    await ready();
    const creator = need('j-creator', "the creator's wallet", 'G'), min = units($('j-min').value);
    if (min <= 0n) throw new Error('The amount must be above 0.');
    if (!me) await connect();
    say('m-join', 'Getting things ready...');
    // Joining with too little is a permanent Fail, so stop it here.
    await server.getAccount(me);
    if (await usdcOf(me) < min) throw new Error(`This wallet has less than ${$('j-min').value.trim()} USDC, so the check would fail. Add testnet USDC first, then join.`);
    const { link } = await send('join', [addr(me), addr(creator), addr(cfg.usdc), i128(min)], 'm-join');
    $('c-creator').value = creator; $('c-wallet-addr').value = me;
    say('m-join', `Done. You joined the campaign. A check can be run once the waiting time has passed. ${link}`, 'ok');
  });
  wrap('do-job', 'm-job', async () => {
    const rows = [...$('k-calls').children].map((d) => ({ f: d.querySelector('.f').value.trim(), a: d.querySelector('.a').value, e: d.querySelector('.e').value.trim() })).filter((x) => x.f || x.a.trim() || x.e);
    await ready();
    const target = need('k-target', "the developer's contract", 'C');
    if (!rows.length) throw new Error('Add at least one test.');
    rows.forEach((x, i) => { if (!/^[A-Za-z0-9_]{1,32}$/.test(x.f)) throw new Error(`Test ${i + 1}: write the function name, like add. Letters, numbers and _ only.`);
      x.args = x.a.trim() ? x.a.split(',').map((s) => whole(s.trim(), `Test ${i + 1}: each input`)) : []; whole(x.e, `Test ${i + 1}: the answer`); });
    const id = jobNumber('k-id');
    if (!me) await connect();
    const calls = xdr.ScVal.scvVec(rows.map((x) => xdr.ScVal.scvMap([
      entry('args', xdr.ScVal.scvVec(x.args.map(i128))),
      entry('expected', i128(x.e)),
      entry('function', sym(x.f)),
    ])));
    const { link } = await send('create_job', [addr(me), u64(id), addr(target), calls], 'm-job');
    // Carry the new test over to Check a result, and suggest a free number for the next one.
    setKind('job'); $('c-client').value = me; $('c-id').value = id; $('k-id').value = String(BigInt(id) + 1n);
    say('m-job', `Saved as job ${id}. ${rows.length} ${rows.length === 1 ? 'test is' : 'tests are'} now locked in. Next, open Check a result to run them. ${link}`, 'ok');
  });
  wrap('do-check', 'm-check', async () => {
    await ready();
    const [fn, readFn, args] = kind === 'job'
      ? ['check_contract', 'job_outcome', [addr(need('c-client', 'the wallet that set up the test', 'G')), u64(jobNumber('c-id'))]]
      : ['check_wallet', 'wallet_outcome', [addr(need('c-creator', "the creator's wallet", 'G')), addr(need('c-wallet-addr', 'the wallet to check', 'G'))]];
    let res;
    try { res = await send(fn, args, 'm-check'); }
    catch (e) {
      if (![4, 9].includes(refusal(e))) throw e;
      const old = await readOutcome(cfg, readFn, args);
      if (old !== 'Pass' && old !== 'Fail') throw e;
      return say('m-check', `Already checked. The result is ${old}, and it is final.`, old === 'Fail' ? 'err' : 'ok');
    }
    const o = outcomeText(res.r);
    say('m-check', `${o === 'Pass' ? 'Pass. The work met the rule.' : o === 'Fail' ? 'Fail. The work did not meet the rule.' : 'Recorded.'} ${res.link}`, o === 'Fail' ? 'err' : 'ok');
  });

  ready().catch(() => {}); // tried again when a button is pressed
})();
