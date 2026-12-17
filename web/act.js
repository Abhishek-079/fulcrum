// Fulcrum signing screens. A person connects a wallet (Stellar Wallets Kit),
// then signs one transaction per action. Fulcrum never sees a key.
(function () {
  const S = StellarSdk, { rpc, Contract, TransactionBuilder, Networks, Address, nativeToScVal, scValToNative, xdr, BASE_FEE } = S;
  const PASS = Networks.TESTNET, RPC = 'https://soroban-testnet.stellar.org', EXP = 'https://stellar.expert/explorer/testnet/';
  const server = new rpc.Server(RPC);
  let cfg = null, me = null, kitReady = false;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const css = `#act .tabs{display:flex;gap:8px;flex-wrap:wrap;margin:20px 0 14px}
#act .tabs button.on{background:var(--ink);color:#050506;border-color:var(--ink)}
#act .panel{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:22px}
#act label{display:block;font:400 12px "JetBrains Mono",monospace;text-transform:uppercase;letter-spacing:.04em;color:var(--dim);margin:14px 0 6px}
#act input{width:100%;background:#111114;border:1px solid var(--line);border-radius:10px;color:var(--ink);padding:10px 12px;font:400 14px "JetBrains Mono",monospace}
#act .calls .c{display:grid;grid-template-columns:1fr 1.3fr 90px;gap:8px;margin-bottom:8px}
#act .who{display:flex;gap:12px;align-items:center;flex-wrap:wrap;font:400 13px "JetBrains Mono",monospace;color:var(--mut)}
#act .go{margin-top:18px}#act .go button{background:var(--ink);color:#050506;border-color:var(--ink);padding:9px 20px}
#act .msg{margin-top:14px;font:400 13px "JetBrains Mono",monospace;color:var(--mut);overflow-wrap:anywhere;white-space:pre-wrap}
#act .msg.ok{color:var(--Pass)}#act .msg.err{color:var(--Fail)}#act .msg a{color:inherit}
#act .note{color:var(--mut);font-size:14px;margin:0 0 4px}
#act .stp{display:flex;gap:14px;align-items:center;margin:0 0 18px}#act .sn{flex:none;width:38px;height:38px;border-radius:50%;background:var(--lime);border:3px solid var(--ink);display:grid;place-items:center;font:800 18px 'Bricolage Grotesque',sans-serif;color:var(--ink)}#act .stp .tabs,#act .stp .who{margin:0}#act h3{font-size:26px;margin:0 0 6px}#act button.alt{background:#fff!important;color:var(--ink)!important}
@media (max-width:640px){#act .calls .c{grid-template-columns:1fr}}`;

  const sec = $('act');
  if (!sec) return;
  sec.innerHTML = `<style>${css}</style>
  <span class="lbl">Hands on</span>
  <h2>Try it in a minute.</h2>
  <p class="lead">This runs on a test network with play money, so nothing real is at risk. Connect a wallet, pick what you want to do, and press the button.</p>
  <div class="stp"><span class="sn">1</span><div class="who"><button id="connect">Connect wallet</button><span id="me">Not connected yet</span></div></div>
  <div class="stp"><span class="sn">2</span><div class="tabs" id="tabs"><button data-t="join" class="on">Join a campaign</button><button data-t="job">Set up a code test</button><button data-t="check">Check a result</button></div></div>
  <div class="panel" id="p-join">
    <h3>Join a creator's campaign</h3>
    <p class="note">You promise to keep some USDC in your wallet. Later, a check proves whether you did.</p>
    <label>Creator's wallet</label><input id="j-creator" placeholder="Starts with G">
    <label>Keep at least (USDC)</label><input id="j-min" value="5" inputmode="decimal">
    <div class="go"><button id="do-join">Join campaign</button></div><div class="msg" id="m-join"></div>
  </div>
  <div class="panel" id="p-job" hidden>
    <h3>Set up a code test</h3>
    <p class="note">Say what a developer's contract must return. For example: add(2, 3) must give 5. Once saved, it can't be changed.</p>
    <label>Developer's contract</label><input id="k-target" placeholder="Starts with C">
    <label>Tests (function, inputs, expected answer)</label>
    <div class="calls" id="k-calls"></div>
    <label>Job number (any new number)</label><input id="k-id" value="10" inputmode="numeric">
    <div class="go"><button id="add-call" class="alt">Add another test</button> <button id="do-job">Save the test</button></div><div class="msg" id="m-job"></div>
  </div>
  <div class="panel" id="p-check" hidden>
    <h3>Check a result</h3>
    <p class="note">Anyone can press this. The contract does the check and records Pass or Fail for everyone to see.</p>
    <label>What do you want to check?</label><div class="who"><button id="c-kind-job" class="on">A developer's code</button><button id="c-kind-wallet">A wallet</button></div>
    <div id="c-job"><label>Who set up the test?</label><input id="c-client" placeholder="Starts with G"><label>Job number</label><input id="c-id" value="10" inputmode="numeric"></div>
    <div id="c-wallet" hidden><label>Creator's wallet</label><input id="c-creator" placeholder="Starts with G"><label>Wallet to check</label><input id="c-wallet-addr" placeholder="Starts with G"></div>
    <div class="go"><button id="do-check">Run the check</button></div><div class="msg" id="m-check"></div>
  </div>`;

  const tabs = sec.querySelectorAll('#tabs button');
  tabs.forEach((b) => b.addEventListener('click', () => {
    tabs.forEach((x) => x.classList.toggle('on', x === b));
    ['join', 'job', 'check'].forEach((t) => ($('p-' + t).hidden = t !== b.dataset.t));
  }));
  let kind = 'job';
  const setKind = (k) => { kind = k; $('c-job').hidden = k !== 'job'; $('c-wallet').hidden = k !== 'wallet';
    $('c-kind-job').classList.toggle('on', k === 'job'); $('c-kind-wallet').classList.toggle('on', k === 'wallet'); };
  $('c-kind-job').onclick = () => setKind('job'); $('c-kind-wallet').onclick = () => setKind('wallet');

  const callRow = (f = '', a = '', e = '') => { const d = document.createElement('div'); d.className = 'c';
    d.innerHTML = `<input class="f" placeholder="add" value="${esc(f)}"><input class="a" placeholder="2, 3" value="${esc(a)}"><input class="e" placeholder="5" value="${esc(e)}">`; $('k-calls').appendChild(d); };
  callRow('add', '2, 3', '5'); callRow('mul', '3, 4', '12');
  $('add-call').onclick = () => { if ($('k-calls').children.length < 5) callRow(); };

    const nice = (e) => { const m = String((e && e.message) || e); if (/closed the modal|rejected|declin|denied/i.test(m)) return 'No problem. The wallet window was closed, so nothing was sent. Press the button to try again.'; if (/already joined/i.test(m)) return 'This wallet has already joined.'; return m; };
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
  async function connect() {
    await ensureKit();
    const { address } = await window.SWK.StellarWalletsKit.authModal();
    me = address; $('me').textContent = 'Connected: ' + me.slice(0, 4) + '...' + me.slice(-4);
    ['j-creator', 'c-client', 'c-creator', 'c-wallet-addr'].forEach((id) => { if (!$(id).value) $(id).value = me; });
    if (cfg) { if (!$('k-target').value) $('k-target').value = cfg.dev; if (!$('j-creator').value || $('j-creator').value === me) $('j-creator').value = cfg.client; }
  }
  $('connect').onclick = () => connect().catch((e) => say('m-join', esc(nice(e)), 'err'));

  async function send(fn, args, outId) {
    if (!me) await connect();
    say(outId, 'Getting things ready...');
    const account = await server.getAccount(me);
    let tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: PASS })
      .addOperation(new Contract(cfg.rule).call(fn, ...args)).setTimeout(60).build();
    tx = await server.prepareTransaction(tx);
    say(outId, 'Please approve in your wallet window.');
    const { signedTxXdr } = await window.SWK.StellarWalletsKit.signTransaction(tx.toXDR(), { networkPassphrase: PASS, address: me });
    say(outId, 'Sending...');
    const sent = await server.sendTransaction(TransactionBuilder.fromXDR(signedTxXdr, PASS));
    if (sent.status === 'ERROR') throw new Error('Rejected by the network');
    let r; for (let i = 0; i < 30; i++) { r = await server.getTransaction(sent.hash); if (r.status !== 'NOT_FOUND') break; await new Promise((z) => setTimeout(z, 1500)); }
    const link = `<a href="${EXP}tx/${sent.hash}" target="_blank" rel="noopener">see it on Stellar</a>`;
    if (r.status !== 'SUCCESS') throw new Error('Transaction failed on-chain. The contract refused it (for example: already joined, or the check is not due yet).');
    return { r, link };
  }
  const outcomeText = (r) => { try { let v = scValToNative(r.returnValue); if (Array.isArray(v)) v = v[0]; return v; } catch (e) { return null; } };
  const wrap = (btn, out, fn) => { $(btn).onclick = async () => { $(btn).disabled = true; try { await fn(); if (window.fulcrumReload) window.fulcrumReload(); } catch (e) { say(out, esc(nice(e)), 'err'); } $(btn).disabled = false; }; };

  wrap('do-join', 'm-join', async () => {
    const min = BigInt(Math.round(parseFloat($('j-min').value) * 1e7));
    if (!me) await connect();
    const { link } = await send('join', [addr(me), addr($('j-creator').value), addr(cfg.usdc), i128(min)], 'm-join');
    say('m-join', `Done. You joined the campaign. A check can be run once the waiting time has passed. ${link}`, 'ok');
  });
  wrap('do-job', 'm-job', async () => {
    const rows = [...$('k-calls').children].map((d) => ({ f: d.querySelector('.f').value.trim(), a: d.querySelector('.a').value, e: d.querySelector('.e').value.trim() })).filter((x) => x.f);
    if (!rows.length) throw new Error('Add at least one test.');
    if (!me) await connect();
    const calls = xdr.ScVal.scvVec(rows.map((x) => xdr.ScVal.scvMap([
      entry('args', xdr.ScVal.scvVec(x.a.split(',').map((s) => s.trim()).filter(Boolean).map(i128))),
      entry('expected', i128(x.e)),
      entry('function', sym(x.f)),
    ])));
    const { link } = await send('create_job', [addr(me), u64($('k-id').value), addr($('k-target').value), calls], 'm-job');
    say('m-job', `Saved. ${rows.length} test(s) are now locked in. Next, open Check a result to run them. ${link}`, 'ok');
  });
  wrap('do-check', 'm-check', async () => {
    const res = kind === 'job'
      ? await send('check_contract', [addr($('c-client').value), u64($('c-id').value)], 'm-check')
      : await send('check_wallet', [addr($('c-creator').value), addr($('c-wallet-addr').value)], 'm-check');
    const o = outcomeText(res.r);
    say('m-check', `${o === 'Pass' ? 'Pass. The work met the rule.' : o === 'Fail' ? 'Fail. The work did not meet the rule.' : 'Recorded.'} ${res.link}`, o === 'Fail' ? 'err' : 'ok');
  });

  fetch('config.json', { cache: 'no-store' }).then((r) => r.json()).then((c) => { cfg = c; $('k-target').value = c.dev; $('j-creator').value = c.client; $('c-client').value = c.client; });
})();
