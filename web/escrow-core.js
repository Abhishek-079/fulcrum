// Shared escrow code. Builds and reads Trustless Work escrow calls and Fulcrum
// rule calls. Used by the payouts page and by scripts/e2e.cjs, so the code the
// page runs is the code that was tested on testnet. It never touches a key.
(function (root) {
  root.FulcrumCore = function (S, cfg) {
    const { rpc, Contract, TransactionBuilder, Networks, Address, Account, nativeToScVal, scValToNative, xdr } = S;
    const PASS = Networks.TESTNET;
    const server = new rpc.Server(cfg.rpc);
    const V = xdr.ScVal;

    const sym = (s) => V.scvSymbol(s);
    const str = (s) => V.scvString(s);
    const addr = (a) => new Address(String(a).trim()).toScVal();
    const i128 = (n) => nativeToScVal(BigInt(n), { type: 'i128' });
    const u64 = (n) => nativeToScVal(BigInt(n), { type: 'u64' });
    const u32 = (n) => V.scvU32(n);
    const bool = (b) => V.scvBool(b);
    // Contract structs are maps whose keys must be in alphabetical order.
    const struct = (o) => V.scvMap(Object.keys(o).sort().map((k) => new xdr.ScMapEntry({ key: sym(k), val: o[k] })));

    // "12.5" -> 125000000n, without going through a float.
    function toUnits(text) {
      const m = /^(\d+)(?:\.(\d{1,7}))?$/.exec(String(text).trim());
      if (!m) throw new Error('Enter an amount like 20 or 12.50 (7 decimals at most).');
      return BigInt(m[1]) * 10000000n + BigInt((m[2] || '').padEnd(7, '0'));
    }
    function fromUnits(n) {
      const v = BigInt(n), whole = v / 10000000n, frac = (v % 10000000n).toString().padStart(7, '0').replace(/0+$/, '');
      return whole + (frac ? '.' + frac.padEnd(2, '0') : '');
    }

    // The proof an escrow depends on is written into its engagement id, on-chain:
    //   fulcrum:job:<job number>:<rule contract>
    //   fulcrum:wallets:<wallets needed>:<rule contract>
    const engagement = (kind, n) => `fulcrum:${kind}:${n}:${cfg.rule}`;
    function parseEngagement(id) {
      const m = /^fulcrum:(job|wallets):(\d{1,18}):(C[A-Z2-7]{55})$/.exec(id || '');
      return m ? { kind: m[1], n: m[2], rule: m[3] } : null;
    }

    const escrowVal = (e) => struct({
      amount: i128(e.amount), description: str(e.description), engagement_id: str(e.engagement_id),
      flags: struct({ disputed: bool(e.flags.disputed), released: bool(e.flags.released), resolved: bool(e.flags.resolved) }),
      milestones: V.scvVec(e.milestones.map((m) => struct({
        approved: bool(m.approved), description: str(m.description), evidence: str(m.evidence), status: str(m.status) }))),
      platform_fee: u32(e.platform_fee), receiver_memo: u32(e.receiver_memo),
      roles: struct({ approver: addr(e.roles.approver), dispute_resolver: addr(e.roles.dispute_resolver), platform: addr(e.roles.platform),
        receiver: addr(e.roles.receiver), release_signer: addr(e.roles.release_signer), service_provider: addr(e.roles.service_provider) }),
      title: str(e.title), trustline: struct({ address: addr(e.trustline.address) }),
    });

    function newEscrow({ kind, n, title, description, amount, client, payee, resolver }) {
      if (new Set([client, payee, resolver]).size !== 3) throw new Error('The client, the person being paid and the dispute resolver must be three different wallets.');
      return {
        amount, title, description: description || title, engagement_id: engagement(kind, n),
        flags: { disputed: false, released: false, resolved: false },
        milestones: [{ approved: false, description: 'Result proven on-chain', evidence: '', status: 'pending' }],
        platform_fee: kind === 'job' ? cfg.feeBps.job : cfg.feeBps.wallets, receiver_memo: 0,
        roles: { approver: client, dispute_resolver: resolver, platform: cfg.platform, receiver: payee, release_signer: payee, service_provider: payee },
        trustline: { address: cfg.usdc },
      };
    }

    const splitVal = (split) => V.scvMap(split.map(([a, v]) => [addr(a), v])
      .sort((x, y) => Buffer_compare(x[0].toXDR(), y[0].toXDR()))
      .map(([k, v]) => new xdr.ScMapEntry({ key: k, val: i128(v) })));
    function Buffer_compare(a, b) { for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i]; return a.length - b.length; }

    const HASH = Uint8Array.from(cfg.escrowWasm.match(/../g).map((h) => parseInt(h, 16)));
    const bytes = (u8) => nativeToScVal(u8, { type: 'bytes' });
    // Every write, as [contract, function, args].
    const calls = {
      createEscrow: (client, escrow) => [cfg.factory, 'tw_new_single_release_escrow', [addr(client), bytes(HASH),
        bytes(root.crypto.getRandomValues(new Uint8Array(32))), sym('initialize_escrow'), V.scvVec([escrowVal(escrow)]), V.scvVec([])]],
      fund: (id, client, escrow, amount) => [id, 'fund_escrow', [addr(client), escrowVal(escrow), i128(amount)]],
      submit: (id, payee, evidence) => [id, 'change_milestone_status', [u32(0), str('completed'), str(evidence), addr(payee)]],
      approve: (id, client) => [id, 'approve_milestone', [u32(0), addr(client)]],
      release: (id, payee) => [id, 'release_funds', [addr(payee), addr(cfg.twFee)]],
      dispute: (id, who) => [id, 'dispute_escrow', [addr(who)]],
      resolve: (id, resolver, split) => [id, 'resolve_dispute', [addr(resolver), addr(cfg.twFee), splitVal(split)]],
      withdraw: (id, resolver, split) => [id, 'withdraw_remaining_funds', [addr(resolver), addr(cfg.twFee), splitVal(split)]],
      join: (wallet, creator, min) => [cfg.rule, 'join', [addr(wallet), addr(creator), addr(cfg.usdc), i128(min)]],
      checkWallet: (creator, wallet) => [cfg.rule, 'check_wallet', [addr(creator), addr(wallet)]],
      createJob: (client, id, target, tests) => [cfg.rule, 'create_job', [addr(client), u64(id), addr(target), V.scvVec(tests.map((t) =>
        struct({ function: sym(t.fn), args: V.scvVec(t.args.map(i128)), expected: i128(t.expected) })))]],
      checkContract: (client, id) => [cfg.rule, 'check_contract', [addr(client), u64(id)]],
    };

    async function read(contract, fn, args) {
      const tx = new TransactionBuilder(new Account(cfg.platform, '0'), { fee: '100', networkPassphrase: PASS })
        .addOperation(new Contract(contract).call(fn, ...args)).setTimeout(30).build();
      const sim = await server.simulateTransaction(tx);
      if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
      return scValToNative(sim.result.retval);
    }
    // sign(xdr, address) returns the signed xdr. In the page that is the user's wallet.
    async function send(who, [contract, fn, args], sign, onStep = () => {}) {
      onStep('prepare');
      let tx = new TransactionBuilder(await server.getAccount(who), { fee: '100000', networkPassphrase: PASS })
        .addOperation(new Contract(contract).call(fn, ...args)).setTimeout(120).build();
      tx = await server.prepareTransaction(tx);
      onStep('sign');
      const signed = TransactionBuilder.fromXDR(await sign(tx.toXDR(), who), PASS);
      onStep('send');
      const sent = await server.sendTransaction(signed);
      if (sent.status !== 'PENDING' && sent.status !== 'DUPLICATE') throw new Error('The network did not accept the transaction. Please try again.');
      for (let i = 0; i < 60; i++) {
        const r = await server.getTransaction(sent.hash);
        if (r.status === 'SUCCESS') return { hash: sent.hash, value: r.returnValue ? scValToNative(r.returnValue) : null };
        if (r.status === 'FAILED') throw new Error('The transaction failed on-chain. ' + sent.hash);
        await new Promise((z) => setTimeout(z, 1000));
      }
      throw new Error('Still waiting for the network. Check this transaction before trying again: ' + sent.hash);
    }

    const outcome = (v) => (Array.isArray(v) ? v[0] : v);
    const notThere = (e) => { if (/Error\(Contract, #(2|7)\)/.test(e.message)) return 'None'; throw e; };
    const jobOutcome = (client, id) => read(cfg.rule, 'job_outcome', [addr(client), u64(id)]).then(outcome).catch(notThere);
    const walletOutcome = (creator, w) => read(cfg.rule, 'wallet_outcome', [addr(creator), addr(w)]).then(outcome).catch(notThere);
    const getEscrow = (id) => read(id, 'get_escrow', []);
    const balance = (who) => read(cfg.usdc, 'balance', [addr(who)]);
    const walletsIn = (text) => [...new Set((text || '').match(/\bG[A-Z2-7]{55}\b/g) || [])];

    // True only when the contract behind an address runs Trustless Work's escrow code.
    async function isEscrow(id) {
      const key = new Contract(id).getFootprint();
      const r = await server.getLedgerEntries(key);
      if (!r.entries.length) return false;
      // Executable as XDR: four zero bytes (meaning "wasm"), then the 32-byte code hash.
      return r.entries[0].val.contractData.val.instance.executable.toXDR('hex') === '00000000' + cfg.escrowWasm;
    }

    // Reads the proof an escrow depends on. Nothing here is taken on trust from the
    // payee: the wallets they list are each looked up in the rule contract.
    async function proof(e) {
      const p = parseEngagement(e.engagement_id);
      if (!p) return { ok: false, state: 'Unknown', text: 'This escrow is not linked to a Fulcrum check.', verified: 0 };
      if (p.rule !== cfg.rule) return { ok: false, state: 'Unknown', text: 'This escrow points at a different rule contract.', verified: 0 };
      if (p.kind === 'job') {
        const s = await jobOutcome(e.roles.approver, p.n);
        return { ...p, ok: s === 'Pass', state: s, verified: s === 'Pass' ? 1 : 0, wallets: [] };
      }
      const need = Number(p.n), wallets = await Promise.all(walletsIn(e.milestones[0].evidence).slice(0, 50)
        .map(async (w) => ({ w, s: await walletOutcome(e.roles.receiver, w) })));
      const passed = wallets.filter((x) => x.s === 'Pass').length;
      const ok = need > 0 && passed >= need;
      return { ...p, ok, state: ok ? 'Pass' : wallets.length && wallets.every((x) => x.s === 'Pass' || x.s === 'Fail') ? 'Fail' : 'Pending', verified: passed, need, wallets };
    }

    const stage = (e, bal) => e.flags.released ? 'Paid' : e.flags.resolved ? 'Settled' : e.flags.disputed ? 'Disputed'
      : e.milestones.every((m) => m.approved) ? 'Approved' : BigInt(bal) < BigInt(e.amount) ? 'Not funded'
      : e.milestones[0].status === 'completed' ? 'Submitted' : 'Funded';

    return { server, calls, send, read, addr, toUnits, fromUnits, newEscrow, parseEngagement, jobOutcome, walletOutcome, getEscrow, balance, isEscrow, proof, stage, walletsIn };
  };
})(typeof window !== 'undefined' ? window : globalThis);
