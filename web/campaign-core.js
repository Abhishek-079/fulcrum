// Shared campaign code. Builds and reads calls to the campaign contract. Used by
// the campaigns page, the view checker and the testnet run, so all three agree.
// It never touches a key.
(function (root) {
  // F is the object returned by FulcrumCore (escrow-core.js).
  root.FulcrumCampaigns = function (S, F, contract) {
    const { nativeToScVal, scValToNative, xdr } = S;
    const { addr } = F;
    const u32 = (n) => xdr.ScVal.scvU32(Number(n));
    const u64 = (n) => nativeToScVal(BigInt(n), { type: 'u64' });
    const i128 = (n) => nativeToScVal(BigInt(n), { type: 'i128' });
    const str = (s) => xdr.ScVal.scvString(s);

    // Every write, as [contract, function, args], ready for F.send.
    const calls = {
      create: (brand, c) => [contract, 'create', [addr(brand), str(c.title), str(c.brief), u64(c.target), i128(c.reward), u32(c.spots), u64(c.ends)]],
      enter: (id, creator, video) => [contract, 'enter', [u32(id), addr(creator), str(video)]],
      leave: (id, creator) => [contract, 'leave', [u32(id), addr(creator)]],
      reject: (id, creator, reason) => [contract, 'reject', [u32(id), addr(creator), str(reason)]],
      confirm: (id, creator, video) => [contract, 'confirm', [u32(id), addr(creator), str(video)]],
      close: (id) => [contract, 'close', [u32(id)]],
    };

    const one = (v) => (Array.isArray(v) ? v[0] : v);
    const entry = (creator, e) => ({ creator, video: String(e.video), entered: Number(e.entered), status: one(e.status), reason: String(e.reason) });
    async function settings() {
      const s = await F.read(contract, 'settings', []);
      return { ...s, review: Number(s.review_secs), grace: Number(s.grace_secs) };
    }
    async function get(id) {
      const [c, list] = await Promise.all([F.read(contract, 'campaign', [u32(id)]), F.read(contract, 'entries', [u32(id)])]);
      return { ...c, id: Number(id), title: String(c.title), brief: String(c.brief), target: Number(c.target), created: Number(c.created), ends: Number(c.ends),
        left: c.spots - c.open - c.paid, entries: list.map(([who, e]) => entry(who, e)) };
    }
    async function all() {
      const n = await F.read(contract, 'count', []), out = [];
      // A few at a time, so the public test network does not turn us away.
      for (let i = 1; i <= n; i += 5) out.push(...await Promise.all(Array.from({ length: Math.min(5, n - i + 1) }, (_, k) => get(i + k))));
      return out;
    }
    // One creator's entry, including a rejected one. null when there is none.
    const mine = (id, creator) => F.read(contract, 'entry', [u32(id), addr(creator)]).then((e) => entry(creator, e))
      .catch((e) => { if (/Error\(Contract, #7\)/.test(e.message)) return null; throw e; });

    // The creator puts this in the video description. It ties the video to one
    // campaign and one wallet, so nobody can enter somebody else's video.
    const code = (id, creator) => `fulcrum-${id}-${creator.slice(-12)}`;

    // Accepts a full YouTube link of any usual kind, or the bare video id.
    function videoId(text) {
      const t = String(text).trim();
      if (/^[A-Za-z0-9_-]{11}$/.test(t)) return t;
      let u; try { u = new URL(/^https?:\/\//i.test(t) ? t : 'https://' + t); } catch (e) { return null; }
      const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
      const id = host === 'youtu.be' ? u.pathname.split('/')[1]
        : host === 'youtube.com' ? (u.pathname === '/watch' ? u.searchParams.get('v') : (/^\/(?:shorts|live|embed)\/([^/]+)/.exec(u.pathname) || [])[1]) : null;
      return /^[A-Za-z0-9_-]{11}$/.test(id || '') ? id : null;
    }

    const now = () => Math.floor(Date.now() / 1000);
    // Where a campaign stands: Open, Full, Ended or Closed.
    const state = (c, t = now()) => c.closed ? 'Closed' : t >= c.ends ? 'Ended' : c.left < 1 ? 'Full' : 'Open';

    return { contract, calls, settings, get, all, mine, code, videoId, state, now };
  };
})(typeof window !== 'undefined' ? window : globalThis);
