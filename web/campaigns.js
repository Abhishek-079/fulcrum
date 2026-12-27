// Campaigns page: reads every campaign live, and lets brands and creators sign
// their own steps. Text written by brands and creators is always escaped.
(async function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const short = (a) => a.slice(0, 6) + '...' + a.slice(-6);
  const json = async (f) => (await fetch(f, { cache: 'no-store' })).json();
  const [cfg, camp] = await Promise.all([json('payouts.json'), json('campaigns.json')]);
  const F = FulcrumCore(StellarSdk, cfg), C = FulcrumCampaigns(StellarSdk, F, camp.contract);
  const rules = await C.settings();
  const usd = (n) => F.fromUnits(n) + ' USDC', num = (n) => Number(n).toLocaleString('en');
  const day = (t) => new Date(t * 1000).toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric' });
  const time = (t) => new Date(t * 1000).toLocaleString('en', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const span = (s) => { const [n, w] = s < 7200 ? [Math.max(1, Math.round(s / 60)), 'minute'] : s < 172800 ? [Math.round(s / 3600), 'hour'] : [Math.round(s / 86400), 'day']; return `${n} ${w}${n === 1 ? '' : 's'}`; };
  const many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const link = (href, text) => `<a href="${esc(href)}" target="_blank" rel="noopener">${text}</a>`;
  const tx = (r) => link(`${cfg.explorer}tx/${r.hash}`, 'See it on Stellar');
  const watch = (v) => link('https://www.youtube.com/watch?v=' + v, 'Watch the video');
  let me = null, open = null, own = null;
  $('contract').innerHTML = link(`${cfg.explorer}contract/${camp.contract}`, 'View the contract');

  // ---------- list ----------
  const LOOK = { Open: 'good', Full: '', Ended: 'off', Closed: 'off' };
  async function board() {
    $('status').textContent = 'Checking the chain...';
    const all = (await C.all()).reverse(), rank = (c) => ['Open', 'Full', 'Ended', 'Closed'].indexOf(C.state(c));
    all.sort((a, b) => rank(a) - rank(b));
    $('rows').innerHTML = all.map((c) => { const st = C.state(c);
      return `<div class="rc ${LOOK[st]}"><span class="badge">${st}</span><div><h3>${esc(c.title)}</h3><p>${usd(c.reward)} per creator at ${num(c.target)} YouTube views.</p></div>
        <div class="id">${st === 'Open' ? `${c.left} of ${many(c.spots, 'spot')} left<br>Ends ${day(c.ends)}` : many(c.paid, 'creator') + ' paid'}</div><a href="?id=${c.id}#use" data-open="${c.id}">Open</a></div>`; }).join('')
      || '<p class="empty">No campaigns yet. Post the first one below.</p>';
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
    $('me').textContent = 'Connected: ' + short(me); $('acct').classList.add('on'); $('connect').textContent = 'Switch wallet'; $('connect').classList.remove('main');
    if (open) await show(open.id);
  }
  const sign = async (x, address) => (await window.SWK.StellarWalletsKit.signTransaction(x, { networkPassphrase: StellarSdk.Networks.TESTNET, address })).signedTxXdr;
  // What each refusal from the campaign contract means, by error number.
  const REFUSED = { 1: 'There is no campaign with that number.', 2: 'The contract did not accept these terms. Check the numbers and try again.', 3: 'This campaign is over.', 4: 'Every spot is taken right now.', 5: 'This wallet has already entered this campaign.',
    6: 'That is not a YouTube video link.', 7: 'This entry no longer exists.', 8: 'This entry has already been decided.', 9: 'The review time is over, so this entry can no longer be turned down.', 11: 'This video was already paid once. Enter with a new one.',
    12: 'A creator still holds a spot. You can take the rest back once the campaign and its last checks are over.' };
  const plain = (e) => {
    const m = String((e && e.message) || e), n = /Error\(Contract, #(\d+)\)/.exec(m);
    if (/closed the modal|reject|declin|denied|cancel/i.test(m) && !n) return 'Nothing was sent, because the wallet window was closed.';
    if (/Account not found|status code 404/i.test(m)) return 'This wallet has no test XLM yet. Add some in your wallet app, then try again.';
    // The USDC contract has its own numbers: 10 means too little, 13 means USDC was never added.
    if (/#13\)|trustline/i.test(m)) return 'This wallet has not added USDC yet. Add it in your wallet app, then try again.';
    if (/#10\)|balance is not sufficient|InsufficientFunds/i.test(m)) return 'There is not enough USDC in this wallet for the full budget.';
    if (n && REFUSED[n[1]]) return REFUSED[n[1]];
    if (/queue full|retry later|Too Many|status code (429|503)|Failed to fetch|Network ?Error/i.test(m)) return 'Stellar testnet is busy. Please try again in a moment.';
    return m.length > 220 || n ? 'Something went wrong on the network. Please try again.' : m;
  };
  const say = (id, html, cls) => { $(id).className = 'msg ' + (cls || ''); $(id).innerHTML = html; };
  const STEP = { prepare: 'Getting things ready...', sign: 'Please approve in your wallet window.', send: 'Sending...' };
  const run = (call, out) => F.send(me, call, sign, (s) => say(out, STEP[s]));
  const press = (btn, out, fn) => { btn.onclick = async () => { btn.disabled = true; try { await fn(); } catch (e) { say(out, esc(plain(e)), 'err'); } btn.disabled = false; }; };
  const tab = (t) => { document.querySelectorAll('.tabs button').forEach((b) => { b.classList.toggle('on', b.dataset.t === t); b.setAttribute('aria-pressed', b.dataset.t === t); }); $('p-new').hidden = t !== 'new'; $('p-open').hidden = t !== 'open'; };
  document.querySelectorAll('.tabs button').forEach((b) => { b.onclick = () => tab(b.dataset.t); });
  $('top-new').onclick = () => tab('new');
  $('connect').onclick = async () => { $('connect').disabled = true; try { await connect(); } catch (e) { say($('p-new').hidden ? 'm-open' : 'm-new', esc(plain(e)), 'err'); } $('connect').disabled = false; };
  $('connect').disabled = false;

  // ---------- post a campaign ----------
  const whole = (id, what, max) => { const v = $(id).value.trim().replace(/,/g, ''); if (!/^\d{1,12}$/.test(v) || Number(v) < 1 || Number(v) > max) throw new Error(`${what} must be a whole number from 1 to ${num(max)}.`); return Number(v); };
  function budget() {
    const reward = F.toUnits($('n-reward').value.trim()); if (reward <= 0n) throw new Error('The reward must be above 0.');
    const spots = whole('n-spots', 'Creators', 50), fee = reward * BigInt(rules.fee_bps) / 10000n;
    return { reward, spots, fees: fee * BigInt(spots), total: (reward + fee) * BigInt(spots) };
  }
  const sum = () => { try { const b = budget(); $('n-sum').textContent = `You lock ${usd(b.total)}: ${usd(b.reward * BigInt(b.spots))} for creators and ${usd(b.fees)} (${rules.fee_bps / 100}%) for Fulcrum. Money for unused spots comes back in full, fee included.`; } catch (e) { $('n-sum').textContent = ''; } };
  ['n-reward', 'n-spots'].forEach((id) => { $(id).oninput = sum; });
  const size = (s) => new TextEncoder().encode(s).length;
  press($('do-create'), 'm-new', async () => {
    const title = $('n-title').value.trim(), brief = $('n-brief').value.trim();
    if (!title) throw new Error('Add a title.');
    if (!brief) throw new Error('Add a brief, so creators know what to make.');
    if (size(title) > 80 || size(brief) > 600) throw new Error('The title or brief is too long. Emoji and accents count as more than one letter.');
    const target = whole('n-target', 'The view target', 1e9), b = budget(), days = whole('n-days', 'Days', 90);
    if (!me) await connect();
    // A little under the full 90 days, so a slow signature cannot push it past the limit.
    const r = await run(C.calls.create(me, { title, brief, target, reward: b.reward, spots: b.spots, ends: C.now() + days * 86400 - 300 }), 'm-new');
    const id = Array.isArray(r.value) ? r.value[0] : r.value;
    say('m-new', ''); await show(id); say('m-open', `Posted, and ${usd(b.total)} is locked. ${tx(r)}`, 'ok'); refresh();
  });

  // ---------- one campaign ----------
  async function show(id) {
    tab('open'); $('detail').innerHTML = ''; say('m-open', 'Reading the campaign...'); open = own = null;
    if (!/^\d{1,9}$/.test(String(id))) return say('m-open', 'That is not a campaign number.', 'err');
    try { const c = await C.get(id); own = me ? await C.mine(id, me) : null; open = c; say('m-open', ''); history.replaceState(null, '', '?id=' + id); draw(); }
    catch (e) { say('m-open', esc(plain(e)), 'err'); }
  }
  const reviewEnds = (e) => e.entered + rules.review;
  const CHECKS = camp.checking ? 'Views are checked about every 30 minutes.' : 'View checks are not switched on yet, so payments wait until they are.';
  function entryText(c, e) {
    if (e.status === 'Paid') return `Paid ${usd(c.reward)}.`;
    if (C.now() < reviewEnds(e)) return `In review until ${time(reviewEnds(e))}.`;
    if (C.now() >= c.ends + rules.grace) return 'The target was not reached in time.';
    return `Accepted. Waiting for ${num(c.target)} views.`;
  }
  function creatorPart(c) {
    const st = C.state(c), e = own;
    if (e && e.status !== 'Rejected') {
      const reviewing = e.status === 'Open' && C.now() < reviewEnds(e);
      return `<div class="next"><h4>Your entry</h4><p class="note">${entryText(c, e)} ${reviewing ? 'The brand can still turn it down. You can keep the video unlisted until then.' : e.status === 'Open' && C.now() < c.ends + rules.grace ? `The video must be public and keep your code in its description. ${CHECKS}` : ''}</p><p class="note">${watch(e.video)}</p>
        ${e.status === 'Open' ? `<label>Your code</label>${codeBox(c)}<div class="go"><button data-do="leave">Take my entry back</button></div>` : ''}</div>`;
    }
    const no = e ? `<div class="next"><h4>Your video was turned down</h4><p class="note">The brand's reason: ${esc(e.reason)}</p></div>` : '';
    if (st !== 'Open') return no;
    if (me === c.brand) return no;
    if (!me) return no + '<div class="next"><h4>Want to join?</h4><p class="note">Connect your wallet to get your campaign code.</p><div class="go"><button class="main" data-do="connect">Connect wallet</button></div></div>';
    return no + `<div class="next"><h4>${e ? 'Try again' : 'Join this campaign'}</h4><ol>
      <li>Make a video that follows the brief, and upload it to YouTube. Turn on YouTube's paid promotion setting.</li>
      <li>Put this code in the video description. It proves the video is yours.${codeBox(c)}</li>
      <li>Paste the link and enter. Your spot and its money are then held for you. The brand has ${span(rules.review)} to turn the video down, so you can keep it unlisted until then.</li></ol>
      <label for="x-video">YouTube link</label><input id="x-video" placeholder="https://youtu.be/..." autocomplete="off" spellcheck="false">
      <div class="go"><button class="main" data-do="enter">Enter with this video</button></div></div>`;
  }
  const codeBox = (c) => `<div class="copy"><code>${C.code(c.id, me)}</code><button data-do="copy">Copy</button></div>`;
  function brandPart(c) {
    const waiting = c.open > 0 && C.now() < c.ends + rules.grace, left = BigInt(c.spots - c.paid) * (c.reward + c.fee);
    return `<div class="next"><h4>Entries</h4>${me === c.brand && c.open ? `<p class="note">You have ${span(rules.review)} after each entry to turn it down. After that it counts as accepted.</p>` : ''}
      ${c.entries.map((e, i) => `<div class="ent"><b>${short(e.creator)}</b> <span class="note">${entryText(c, e)}</span><br>${watch(e.video)}
        ${me === c.brand && e.status === 'Open' && C.now() < reviewEnds(e) ? `<div class="go"><input id="x-why-${i}" maxlength="200" aria-label="Reason" placeholder="Reason, shown publicly"><button data-do="reject" data-i="${i}">Turn down</button></div>` : ''}</div>`).join('') || '<p class="note">Nobody has entered yet.</p>'}</div>`
      + (me === c.brand && !c.closed ? `<div class="next"><h4>Close the campaign</h4><p class="note">${waiting ? `A creator holds a spot, so the budget stays locked until ${time(c.ends + rules.grace)}.` : `${usd(left)} comes back to your wallet, fee included.`}</p>${waiting ? '' : '<div class="go"><button data-do="close">Close and take back the rest</button></div>'}</div>` : '');
  }
  function draw() {
    const c = open, st = C.state(c);
    $('detail').innerHTML = `<h3>${esc(c.title)}</h3><div class="brief">${esc(c.brief)}</div>
      <dl class="facts"><dt>Status</dt><dd>${st}${st === 'Open' ? `, ${c.left} of ${many(c.spots, 'spot')} left` : ''}</dd><dt>You need</dt><dd>${num(c.target)} YouTube views on one video</dd><dt>You get</dt><dd>${usd(c.reward)}, the full amount</dd>
      <dt>${st === 'Open' || st === 'Full' ? 'Ends' : 'Ended'}</dt><dd>${st === 'Closed' && C.now() < c.ends ? 'Closed early by the brand' : time(c.ends)}</dd><dt>Brand</dt><dd>${link(cfg.explorer + 'account/' + c.brand, short(c.brand))}${c.brand === me ? ' (you)' : ''}</dd></dl>
      ${camp.checking || st === 'Closed' ? '' : `<p class="msg">${CHECKS}</p>`}` + creatorPart(c) + brandPart(c);
    $('detail').querySelectorAll('[data-do]').forEach((b) => press(b, 'm-open', () => DO[b.dataset.do](c, b)));
  }
  const done = async (r, text) => { await show(open.id); say('m-open', `${text} ${tx(r)}`, 'ok'); refresh(); };
  const DO = {
    connect,
    copy: async (c, b) => { await navigator.clipboard.writeText(C.code(c.id, me)); b.textContent = 'Copied'; },
    enter: async (c) => {
      const v = C.videoId($('x-video').value); if (!v) throw new Error('Paste the link to one YouTube video, like https://youtu.be/... or a Shorts link.');
      await F.balance(me); // stops here if this wallet could not receive USDC
      await done(await run(C.calls.enter(c.id, me, v), 'm-open'), 'You are in. Your spot is held.');
    },
    leave: async (c) => done(await run(C.calls.leave(c.id, me), 'm-open'), 'Your entry was taken back.'),
    reject: async (c, b) => {
      const why = $('x-why-' + b.dataset.i).value.trim(); if (!why) throw new Error('Write a short reason. The creator and everyone else can read it.');
      if (size(why) > 200) throw new Error('The reason is too long.');
      await done(await run(C.calls.reject(c.id, c.entries[b.dataset.i].creator, why), 'm-open'), 'Turned down. The spot is free again.');
    },
    close: async (c) => done(await run(C.calls.close(c.id), 'm-open'), 'Closed. The rest is back in your wallet.'),
  };

  const q = new URLSearchParams(location.search);
  if (q.has('id')) show(q.get('id')); else if (q.has('new')) tab('new');
  refresh();
})().catch(() => { document.getElementById('status').textContent = 'This page could not load. Please refresh it.'; });
