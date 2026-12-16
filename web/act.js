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
@media (max-width:640px){#act .calls .c{grid-template-columns:1fr}}`;

  const sec = $('act');
  if (!sec) return;
  sec.innerHTML = `<style>${css}</style>
  <span class="lbl">Try it on testnet</span>
  <h2>Sign a rule yourself.</h2>
  <p class="lead">Connect a wallet, pick your role, and sign. Each action is one transaction on Stellar testnet. Fulcrum never holds your keys or your funds.</p>
  <div class="who"><button id="connect">Connect wallet</button><span id="me">Not connected</span></div>
  <div class="tabs" id="tabs"><button data-t="join" class="on">I hold a wallet</button><button data-t="job">I am the client</button><button data-t="check">Run a check</button></div>
  <div class="panel" id="p-join">
    <p class="note">Join a creator's campaign. You promise to keep at least the minimum USDC balance. The contract checks it later, and anyone can run that check.</p>
    <label>Creator address</label><input id="j-creator" placeholder="G...">
    <label>Minimum USDC to keep</label><input id="j-min" value="5" inputmode="decimal">
    <div class="go"><button id="do-join">Sign and join</button></div><div class="msg" id="m-join"></div>
  </div>
  <div class="panel" id="p-job" hidden>
    <p class="note">Fix up to five test calls on a developer's contract. Whole numbers only. The bar is signed on-chain, so it cannot change later.</p>
    <label>Job number</label><input id="k-id" value="10" inputmode="numeric">
    <label>Developer contract</label><input id="k-target" placeholder="C...">
    <label>Test calls: function, arguments (comma separated), expected result</label>
    <div class="calls" id="k-calls"></div>
    <div class="go"><button id="add-call" style="background:#111114;color:var(--ink);border-color:var(--line)">Add a call</button> <button id="do-job">Sign and create job</button></div><div class="msg" id="m-job"></div>
  </div>
  <div class="panel" id="p-check" hidden>
    <p class="note">Anyone can run a check. The contract does the work and records Pass or Fail. You only pay the small network fee.</p>
    <label>Kind</label><div class="who"><button id="c-kind-job" class="on" style="background:var(--ink);color:#050506">Contract check</button><button id="c-kind-wallet">Wallet check</button></div>
    <div id="c-job"><label>Client address</label><input id="c-client" placeholder="G..."><label>Job number</label><input id="c-id" value="10" inputmode="numeric"></div>
    <div id="c-wallet" hidden><label>Creator address</label><input id="c-creator" placeholder="G..."><label>Wallet address</label><input id="c-wallet-addr" placeholder="G..."></div>
    <div class="go"><button id="do-check">Sign and run check</button></div><div class="msg" id="m-check"></div>
  </div>`;

  const tabs = sec.querySelectorAll('#tabs button');
  tabs.forEach((b) => b.addEventListener('click', () => {
    tabs.forEach((x) => x.classList.toggle('on', x === b));
    ['join', 'job', 'check'].forEach((t) => ($('p-' + t).hidden = t !== b.dataset.t));
  }));
  let kind = 'job';
  const setKind = (k) => { kind = k; $('c-job').hidden = k !== 'job'; $('c-wallet').hidden = k !== 'wallet';
    $('c-kind-job').style.cssText = k === 'job' ? 'background:var(--ink);color:#050506' : ''; $('c-kind-wallet').style.cssText = k === 'wallet' ? 'background:var(--ink);color:#050506' : ''; };
  $('c-kind-job').onclick = () => setKind('job'); $('c-kind-wallet').onclick = () => setKind('wallet');

  const callRow = (f = '', a = '', e = '') => { const d = document.createElement('div'); d.className = 'c';
    d.innerHTML = `<input class="f" placeholder="add" value="${esc(f)}"><input class="a" placeholder="2, 3" value="${esc(a)}"><input class="e" placeholder="5" value="${esc(e)}">`; $('k-calls').appendChild(d); };
  callRow('add', '2, 3', '5'); callRow('mul', '3, 4', '12');
  $('add-call').onclick = () => { if ($('k-calls').children.length < 5) callRow(); };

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
    me = address; $('me').textContent = 'Connected: ' + me.slice(0, 6) + '...' + me.slice(-6) + ' (testnet)';
    ['j-creator', 'c-client', 'c-creator', 'c-wallet-addr'].forEach((id) => { if (!$(id).value) $(id).value = me; });
    if (cfg) { if (!$('k-target').value) $('k-target').value = cfg.dev; if (!$('j-creator').value || $('j-creator').value === me) $('j-creator').value = cfg.client; }
  }
  $('connect').onclick = () => connect().catch((e) => say('m-join', esc(e.message || e), 'err'));

  async function send(fn, args, outId) {
    if (!me) await connect();
    say(outId, 'Preparing transaction...');
    const account = await server.getAccount(me);
    let tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: PASS })
      .addOperation(new Contract(cfg.rule).call(fn, ...args)).setTimeout(60).build();
    tx = await server.prepareTransaction(tx);
    say(outId, 'Approve the transaction in your wallet...');
    const { signedTxXdr } = await window.SWK.StellarWalletsKit.signTransaction(tx.toXDR(), { networkPassphrase: PASS, address: me });
    say(outId, 'Submitting...');
    const sent = await server.sendTransaction(TransactionBuilder.fromXDR(signedTxXdr, PASS));
    if (sent.status === 'ERROR') throw new Error('Rejected by the network');
    let r; for (let i = 0; i < 30; i++) { r = await server.getTransaction(sent.hash); if (r.status !== 'NOT_FOUND') break; await new Promise((z) => setTimeout(z, 1500)); }
    const link = `<a href="${EXP}tx/${sent.hash}" target="_blank" rel="noopener">view on explorer</a>`;
    if (r.status !== 'SUCCESS') throw new Error('Transaction failed on-chain. The contract refused it (for example: already joined, or the check is not due yet).');
    return { r, link };
  }
  const outcomeText = (r) => { try { let v = scValToNative(r.returnValue); if (Array.isArray(v)) v = v[0]; return v; } catch (e) { return null; } };
  const wrap = (btn, out, fn) => { $(btn).onclick = async () => { $(btn).disabled = true; try { await fn(); if (window.fulcrumReload) window.fulcrumReload(); } catch (e) { say(out, esc(e.message || e), 'err'); } $(btn).disabled = false; }; };

  wrap('do-join', 'm-join', async () => {
    const min = BigInt(Math.round(parseFloat($('j-min').value) * 1e7));
    if (!me) await connect();
    const { link } = await send('join', [addr(me), addr($('j-creator').value), addr(cfg.usdc), i128(min)], 'm-join');
    say('m-join', `You joined. The check can be run once the window has passed. ${link}`, 'ok');
  });
  wrap('do-job', 'm-job', async () => {
    const rows = [...$('k-calls').children].map((d) => ({ f: d.querySelector('.f').value.trim(), a: d.querySelector('.a').value, e: d.querySelector('.e').value.trim() })).filter((x) => x.f);
    if (!rows.length) throw new Error('Add at least one test call.');
    if (!me) await connect();
    const calls = xdr.ScVal.scvVec(rows.map((x) => xdr.ScVal.scvMap([
      entry('args', xdr.ScVal.scvVec(x.a.split(',').map((s) => s.trim()).filter(Boolean).map(i128))),
      entry('expected', i128(x.e)),
      entry('function', sym(x.f)),
    ])));
    const { link } = await send('create_job', [addr(me), u64($('k-id').value), addr($('k-target').value), calls], 'm-job');
    say('m-job', `Job ${esc($('k-id').value)} created with ${rows.length} test call(s). Now anyone can run the check. ${link}`, 'ok');
  });
  wrap('do-check', 'm-check', async () => {
    const res = kind === 'job'
      ? await send('check_contract', [addr($('c-client').value), u64($('c-id').value)], 'm-check')
      : await send('check_wallet', [addr($('c-creator').value), addr($('c-wallet-addr').value)], 'm-check');
    const o = outcomeText(res.r);
    say('m-check', `Result: ${esc(o || 'recorded')}. ${res.link}`, o === 'Fail' ? 'err' : 'ok');
  });

  fetch('config.json', { cache: 'no-store' }).then((r) => r.json()).then((c) => { cfg = c; $('k-target').value = c.dev; $('j-creator').value = c.client; $('c-client').value = c.client; });
})();
