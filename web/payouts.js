// Payouts page: reads every escrow live, and lets each person sign their own step.
(async function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const short = (a) => a.slice(0, 6) + '...' + a.slice(-6);
  const cfg = await (await fetch('payouts.json', { cache: 'no-store' })).json();
  const F = FulcrumCore(StellarSdk, cfg);
  const usd = (n) => F.fromUnits(n) + ' USDC';
  const isG = (a) => /^G[A-Z2-7]{55}$/.test(a) && StellarSdk.StrKey.isValidEd25519PublicKey(a);
  const isC = (a) => /^C[A-Z2-7]{55}$/.test(a) && StellarSdk.StrKey.isValidContract(a);
  const link = (kind, id, text) => `<a href="${cfg.explorer}${kind}/${esc(id)}" target="_blank" rel="noopener">${text}</a>`;
  let me = null, kind = 'job', open = null;

  // ---------- saved payouts: the ones in payouts.json plus those made in this browser ----------
  const mine = () => { try { return JSON.parse(localStorage.getItem('fulcrum-payouts') || '[]').filter(isC); } catch (e) { return []; } };
  const remember = (id) => { try { localStorage.setItem('fulcrum-payouts', JSON.stringify([...new Set([id, ...mine()])].slice(0, 20))); } catch (e) { /* private window */ } };

  async function load(id) {
    if (!isC(id)) throw new Error('That is not an escrow address. It starts with C and has 56 characters.');
    if (!(await F.isEscrow(id))) throw new Error('This address is not a Trustless Work escrow that Fulcrum supports.');
    const [e, bal] = await Promise.all([F.getEscrow(id).catch((x) => { throw /Error\(Contract/.test(x.message) ? new Error('There is no payout at this address.') : x; }), F.balance(id)]);
    if (e.trustline.address !== cfg.usdc) throw new Error('This escrow does not use testnet USDC, so Fulcrum will not open it.');
    return { id, e, bal, proof: await F.proof(e), stage: F.stage(e, bal) };
  }

  // ---------- dashboard ----------
  const LOOK = { Paid: 'good', Approved: 'good', Disputed: 'bad' };
  function sentence(x) {
    const p = x.proof;
    if (x.stage === 'Paid') return p.kind === 'job' ? 'The code passed every test and the payment was released.' : `${p.verified} verified ${p.verified === 1 ? 'wallet' : 'wallets'}, ${p.need} needed. The payment was released.`;
    if (x.stage === 'Settled') return p.state === 'Fail' ? 'The check failed. The dispute resolver split the money.' : 'The dispute resolver decided where the money went.';
    if (x.stage === 'Disputed') return 'Waiting for the dispute resolver.';
    if (x.stage === 'Approved') return 'Approved. The person being paid can release it.';
    if (x.stage === 'Not funded') return 'Created, waiting for the client to add the money.';
    return p.ok ? 'The check passed.' : 'The money is locked until the check passes.';
  }
  async function board() {
    $('status').textContent = 'Checking the chain...';
    const ids = [...new Set([...cfg.escrows.map((x) => x.id), ...mine()])];
    const all = await Promise.all(ids.map((id) => load(id).catch(() => ({ id, failed: true }))));
    const ok = all.filter((x) => !x.failed), paid = ok.filter((x) => x.stage === 'Paid');
    const total = paid.reduce((n, x) => n + x.e.amount, 0n), verified = paid.reduce((n, x) => n + x.proof.verified, 0);
    const fees = paid.reduce((n, x) => n + x.e.amount * BigInt(x.e.platform_fee) / 10000n, 0n);
    $('sums').innerHTML = [['Paid out', usd(total)], ['Verified results paid for', verified],
      ['Cost per verified result', verified ? usd(total / BigInt(verified)) : 'None yet'], ['Fulcrum fees on these', usd(fees)]]
      .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
    $('rows').innerHTML = all.map((x) => x.failed
      ? `<div class="rc"><span class="badge">No answer</span><div><h3>Could not read this escrow</h3><p>Try Refresh in a moment.</p></div><div class="id">Escrow<code>${short(x.id)}</code></div>${link('contract', x.id, 'See it on Stellar')}</div>`
      : `<div class="rc ${LOOK[x.stage] || ''}"><span class="badge">${x.stage}</span><div><h3>${esc(x.e.title)}</h3><p>${sentence(x)}</p></div>
        <div class="id">${usd(x.e.amount)}${x.stage === 'Paid' && x.proof.verified ? `<br>${usd(x.e.amount / BigInt(x.proof.verified))} per result` : ''}</div><a href="?id=${x.id}#use" data-open="${x.id}">Open</a></div>`).join('')
      || '<p class="empty">No payouts yet.</p>';
    $('status').textContent = `Updated ${new Date().toLocaleTimeString()}`;
  }
  const refresh = () => board().catch(() => { $('status').textContent = 'Could not reach Stellar testnet. Try Refresh.'; });
  $('refresh').onclick = refresh;
  $('rows').addEventListener('click', (ev) => { const a = ev.target.closest('[data-open]'); if (a) { ev.preventDefault(); show(a.dataset.open); $('use').scrollIntoView(); } });

  // ---------- wallet ----------
  let kit = false;
  async function connect() {
    const K = window.SWK.StellarWalletsKit;
    if (!kit) { K.init({ modules: window.SWK.modules(), network: StellarSdk.Networks.TESTNET, theme: window.SWK.theme }); kit = true; }
    me = (await K.authModal()).address;
    $('me').textContent = 'Connected: ' + short(me); $('acct').classList.add('on'); $('connect').textContent = 'Change wallet';
    if (open) draw();
  }
  const sign = async (x, address) => (await window.SWK.StellarWalletsKit.signTransaction(x, { networkPassphrase: StellarSdk.Networks.TESTNET, address })).signedTxXdr;
  const plain = (e) => {
    const m = String((e && e.message) || e);
    if (/closed the modal|reject|declin|denied|cancel/i.test(m)) return 'Nothing was sent, because the wallet window was closed.';
    if (/Account not found|status code 404/i.test(m)) return 'This wallet has no test XLM yet. Add some in your wallet app, then try again.';
    if (/trustline|#13\)/i.test(m)) return 'One of these wallets has not added USDC yet. Add USDC in the wallet app, then try again.';
    if (/#10\)|balance is not sufficient|insufficient/i.test(m) || /InsufficientFunds/i.test(m)) return 'There is not enough USDC in this wallet.';
    if (/queue full|retry later|Too Many|status code (429|503)/i.test(m)) return 'Stellar testnet is busy. Please try again in a moment.';
    if (/Error\(Contract/.test(m)) return 'The contract refused this step. Open the payout again to see where it stands.';
    return m.length > 220 ? 'Something went wrong on the network. Please try again.' : m;
  };
  const say = (id, html, cls) => { $(id).className = 'msg ' + (cls || ''); $(id).innerHTML = html; };
  const STEP = { prepare: 'Getting things ready...', sign: 'Please approve in your wallet window.', send: 'Sending...' };
  const run = (call, out) => F.send(me, call, sign, (s) => say(out, STEP[s]));
  const press = (btn, out, fn) => { btn.onclick = async () => { btn.disabled = true; try { await fn(); } catch (e) { say(out, esc(plain(e)), 'err'); } btn.disabled = false; }; };
  press($('connect'), 'm-new', connect);  $('connect').disabled = false;

  // ---------- tabs ----------
  const tab = (t) => { document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === t)); $('p-new').hidden = t !== 'new'; $('p-open').hidden = t !== 'open'; };
  document.querySelectorAll('.tabs button').forEach((b) => { b.onclick = () => tab(b.dataset.t); });

  // ---------- create ----------
  const cut = (amount, bps) => { const f = amount * BigInt(bps) / 10000n, t = amount * 30n / 10000n; return { f, t, net: amount - f - t }; };
  const setKind = (k) => { kind = k; ['job', 'wallets'].forEach((x) => { $('kind-' + x).classList.toggle('on', x === k); $('kind-' + x).setAttribute('aria-pressed', x === k); $('f-' + x).hidden = x !== k; }); split(); };
  const split = () => { try { const c = cut(F.toUnits($('n-amount').value), cfg.feeBps[kind]); $('n-split').textContent = `They receive ${usd(c.net)}. Fulcrum gets ${usd(c.f)} and Trustless Work ${usd(c.t)}.`; } catch (e) { $('n-split').textContent = ''; } };
  $('kind-job').onclick = () => setKind('job'); $('kind-wallets').onclick = () => setKind('wallets'); $('n-amount').oninput = split;
  press($('do-create'), 'm-new', async () => {
    const v = (id) => $(id).value.trim();
    const n = kind === 'job' ? v('n-job') : v('n-need');
    if (!v('n-title')) throw new Error('Add a title.');
    if (!/^\d{1,18}$/.test(n) || (kind === 'wallets' && (Number(n) < 1 || Number(n) > 50))) throw new Error(kind === 'job' ? 'Add the code test number.' : 'Verified wallets needed must be between 1 and 50.');
    const amount = F.toUnits(v('n-amount'));
    if (amount <= 0n) throw new Error('The amount must be above 0.');
    if (!isG(v('n-payee'))) throw new Error('Check the wallet of the person being paid. It starts with G and has 56 characters.');
    if (!isG(v('n-resolver'))) throw new Error("Check the dispute resolver's wallet. It starts with G and has 56 characters.");
    if (!me) await connect();
    if (kind === 'job' && (await F.jobOutcome(me, n)) === 'None') throw new Error(`This wallet has not saved code test ${n} yet. Save it first, then create the payout.`);
    const e = F.newEscrow({ kind, n, title: v('n-title'), amount, client: me, payee: v('n-payee'), resolver: v('n-resolver') });
    const r = await run(F.calls.createEscrow(me, e), 'm-new');
    const id = r.value[0]; remember(id);
    say('m-new', `Created. ${link('tx', r.hash, 'See it on Stellar')}`, 'ok');
    await show(id); refresh();
  });

  // ---------- open one payout ----------
  async function show(id) {
    tab('open'); $('o-id').value = id; $('detail').innerHTML = ''; open = null;
    say('m-open', 'Reading the escrow...');
    try { open = await load(id); say('m-open', ''); history.replaceState(null, '', '?id=' + id); draw(); }
    catch (e) { say('m-open', esc(plain(e)), 'err'); }
  }
  press($('do-open'), 'm-open', () => show($('o-id').value.trim()));

  // What can happen next, as [who, heading, note, button, extra fields, call].
  function steps(x) {
    const { id, e, bal, proof: p, stage } = x, r = e.roles, c = F.calls, out = [];
    const linked = p.kind && p.rule === cfg.rule;
    const live = !e.flags.released && !e.flags.resolved && !e.flags.disputed;
    if (live && linked && p.kind === 'job' && p.state === 'Pending') out.push(['anyone', 'Run the check', 'The contract calls the developer\'s code with every saved test. It runs once, so wait until the code is deployed.', 'Run the check', '', () => c.checkContract(r.approver, p.n)]);
    if (stage === 'Not funded') out.push(['client', 'Add the money', `${usd(e.amount - bal)} moves from your wallet into the escrow.`, `Add ${usd(e.amount - bal)}`, '', () => c.fund(id, me, e, e.amount - bal)]);
    if (stage === 'Funded' || (stage === 'Submitted' && !p.ok)) out.push(['payee', stage === 'Funded' ? 'Submit the result' : 'Update the result', p.kind === 'wallets' ? 'Paste the fan wallets that joined your campaign. Each one is looked up in the rule contract.' : 'Tell the client the work is ready.', 'Submit result',
      p.kind === 'wallets' ? '<label for="x-ev">Fan wallets</label><textarea id="x-ev" placeholder="Starts with G, one per line"></textarea>' : '<label for="x-ev">Note or link</label><input id="x-ev" maxlength="300">',
      () => { let t = $('x-ev').value.trim(); if (p.kind === 'wallets') { const w = F.walletsIn(t).filter(isG); if (!w.length) throw new Error('Add at least one full wallet address.'); if (w.length > 50) throw new Error('50 wallets at most.'); t = w.join(' '); } return c.submit(id, me, t || 'Submitted'); }]);
    if (stage === 'Submitted') out.push(p.ok ? ['client', 'Approve the payment', 'The on-chain check passed.', 'Approve', '', () => c.approve(id, me)] : ['client', 'Approve the payment', 'Locked. Approve appears here once the on-chain check passes.', null]);
    if (stage === 'Approved') out.push(['payee', 'Release the payment', `${usd(cut(e.amount, e.platform_fee).net)} goes to your wallet. Fees are taken out first.`, 'Release payment', '', () => c.release(id, me)]);
    if (live && bal > 0n) out.push(['client or payee', 'Something wrong?', 'A dispute freezes the money until the resolver decides. Fees apply to refunds too.', 'Open a dispute', '', () => c.dispute(id, me)]);
    const amt = (f, l) => `<div><label for="${f}">${l}</label><div class="unit"><input id="${f}" inputmode="decimal" placeholder="0"><span>USDC</span></div></div>`;
    if (stage === 'Disputed' && bal > 0n) out.push(['resolver', 'Decide the split', `The two amounts must add up to ${usd(bal)}. Fees come out of each share.`, 'Settle the dispute', `<div class="two">${amt('x-c', 'To the client')}${amt('x-p', 'To the person being paid')}</div>`,
      () => { const a = F.toUnits($('x-c').value || '0'), b = F.toUnits($('x-p').value || '0'); if (a + b !== bal) throw new Error(`The two amounts must add up to ${usd(bal)}.`); return c.resolve(id, me, [[r.approver, a], [r.receiver, b]].filter((s) => s[1] > 0n)); }]);
    if ((e.flags.released || e.flags.resolved) && bal > 0n) out.push(['resolver', 'Return leftover money', `${usd(bal)} is still in the escrow. It goes back to the client, less fees.`, 'Return it to the client', '', () => c.withdraw(id, me, [[r.approver, bal]])]);
    return out;
  }
  const roleOf = (r) => ({ client: me === r.approver, payee: me === r.receiver, resolver: me === r.dispute_resolver, anyone: !!me, 'client or payee': me === r.approver || me === r.receiver });
  function draw() {
    const x = open, { e, proof: p } = x, r = e.roles, am = roleOf(r);
    const rule = !p.kind || p.rule !== cfg.rule ? p.text : p.kind === 'job' ? { Pass: 'Pass. The code gave every right answer.', Fail: 'Fail. At least one answer was wrong.', Pending: 'The check has not been run yet.', None: `The client has not saved code test ${p.n} yet.` }[p.state]
      : `${p.verified} of ${p.need} verified ${p.need === 1 ? 'wallet' : 'wallets'}.` + (p.wallets.length ? ` ${p.wallets.length} submitted.` : '');
    const who = (a) => `<code>${short(a)}</code>${a === me ? ' (you)' : ''}`;
    const todo = steps(x), my = todo.map((s, i) => [s, i]).filter(([s]) => am[s[0]]);
    const NAMES = { client: 'the client', payee: 'the person being paid', resolver: 'the dispute resolver', anyone: 'anyone', 'client or payee': 'the client or the person being paid' };
    $('detail').innerHTML = `<h3 style="margin-top:32px">${esc(e.title)}</h3><p class="note">${sentence(x)}</p>
      <dl class="facts"><dt>Status</dt><dd>${x.stage}</dd><dt>On-chain check</dt><dd>${esc(rule)}</dd><dt>Payment</dt><dd>${usd(e.amount)}, with a ${e.platform_fee / 100}% Fulcrum fee</dd>
      <dt>In escrow now</dt><dd>${usd(x.bal)}</dd><dt>Client</dt><dd>${who(r.approver)}</dd><dt>Being paid</dt><dd>${who(r.receiver)}</dd><dt>Dispute resolver</dt><dd>${who(r.dispute_resolver)}</dd>
      <dt>Escrow</dt><dd>${link('contract', x.id, 'See it on Stellar')}</dd></dl>`
      + my.map(([s, i]) => `<div class="next"><h4>${s[1]}</h4><p class="note">${s[2]}</p>${s[4] || ''}${s[3] ? `<div class="go"><button class="${s[0] === 'client or payee' ? '' : 'main'}" data-s="${i}">${s[3]}</button></div>` : ''}</div>`).join('')
      + (!me && todo.length ? '<div class="next"><p class="note">Connect your wallet to see your next step.</p></div>'
        : me && !my.length && todo.length ? `<div class="next"><p class="note">Nothing for this wallet to do. Waiting for ${NAMES[todo[0][0]]}.</p></div>` : '')
      + '<div class="msg" id="m-step" role="status"></div>';
    $('detail').querySelectorAll('[data-s]').forEach((b) => press(b, 'm-step', async () => {
      const res = await run(todo[b.dataset.s][5](), 'm-step');
      open = await load(x.id); draw();
      say('m-step', `Done. ${link('tx', res.hash, 'See it on Stellar')}`, 'ok'); refresh();
    }));
  }

  const first = new URLSearchParams(location.search).get('id');
  if (first) show(first);
  refresh();
})().catch(() => { document.getElementById('status').textContent = 'This page could not load. Please refresh it.'; });
