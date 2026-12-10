// A signed-in player's profile.
//   From the contract (public): ladder name, runs, crossings, Pond XP, runs left today.
//   Stored here (private): X handle, Telegram handle, EVM and Solana wallets, a note. Used only to reach winners.
// The account also keeps the player's frog key, encrypted, so the same frog follows them to another device.
// One account holds one frog, and a frog belongs to one account.
const { ethers, game, history } = require('../lib/chain');
const S = require('../lib/session');
const store = require('../lib/store');

const FIELDS = {
  x: [/^[A-Za-z0-9_]{0,15}$/, 'X handle'],
  telegram: [/^[A-Za-z0-9_]{0,32}$/, 'Telegram handle'],
  evmWallet: [/^(0x[0-9a-fA-F]{40})?$/, 'ETH wallet'],
  solWallet: [/^([1-9A-HJ-NP-Za-km-z]{32,44})?$/, 'SOL wallet'],
  note: [/^[\s\S]{0,280}$/, 'note'],
};
const KEY = /^0x[0-9a-fA-F]{64}$/;

module.exports = async (req, res) => {
  const b = S.guard(req, res); if (!b) return;
  const fail = (c, e) => res.status(c).json({ error: e });
  const me = S.who(req);
  if (!me) return fail(401, 'Sign in first.');
  const email = me.email, NS = me.test ? 'test/' : '';   // accounts made with an on-screen test code live apart and never hold a key
  if (!store.available()) return fail(503, 'Account storage is not connected on this host yet.');
  const akey = NS + 'accounts/' + S.emailId(email) + '.json';
  try {
    let a = (await store.read(akey)) || { email, createdAt: new Date().toISOString() };

    if (b.action === 'link') {            // attach the frog in this browser to the account
      if (a.frog) return fail(409, 'This account already has a frog.');
      if (typeof b.privateKey !== 'string' || !KEY.test(b.privateKey)) return fail(400, 'Bad request.');
      const address = new ethers.Wallet(b.privateKey).address, fkey = NS + 'frogs/' + address.toLowerCase() + '.json';
      const owner = await store.read(fkey);
      if (owner && owner.id !== S.emailId(email)) return fail(409, 'The frog in this browser already belongs to another account.');
      await store.write(fkey, { id: S.emailId(email) });
      a = { ...a, frog: address, frogKey: me.test ? null : S.seal(b.privateKey), updatedAt: new Date().toISOString() };
      await store.write(akey, a);
    } else if (b.action === 'restore') {  // hand the account's frog to a signed-in browser
      if (me.test) return fail(403, 'Test accounts do not carry a frog to other devices. Sign in with Google for that.');
      if (!a.frog || !a.frogKey) return fail(404, 'This account has no frog yet.');
      return res.status(200).json({ ok: true, address: a.frog, privateKey: S.open(a.frogKey) });
    } else if (b.action === 'save') {
      const p = b.profile && typeof b.profile === 'object' ? b.profile : {}, clean = {};
      for (const k of Object.keys(FIELDS)) {
        const v = typeof p[k] === 'string' ? p[k].trim().replace(k === 'x' || k === 'telegram' ? /^@/ : /^$/, '') : '';
        if (!FIELDS[k][0].test(v)) return fail(400, 'Check the ' + FIELDS[k][1] + ' field.');
        clean[k] = v;
      }
      a = { ...a, ...clean, contactOk: p.contactOk === true, updatedAt: new Date().toISOString() };
      await store.write(akey, a);
    } else if (b.action !== 'load') return fail(400, 'Bad request.');

    let chain = null;
    if (a.frog) try {
      const g = await game(), [p, left] = await Promise.all([g.profileOf(a.frog), g.gamesLeft(a.frog)]);
      chain = { name: p.name, handle: p.handle, runs: Number(p.runs), arrivals: Number(p.arrivals), xp: Number(p.xp), staked: Number(p.staked), banked: Number(p.banked), left: Number(left), bonusGames: Number(p.bonusGames), referrals: Number(p.referrals), active: false, history: null };
      const active = await g.activeRun(a.frog); chain.active = active > 0n; chain.price = ethers.formatEther(await g.runPrice());
      try { chain.history = await history(a.frog, chain.runs + (chain.active ? 1 : 0)); } catch (e) { console.error('history failed:', e && (e.code || e.shortMessage || 'error')); }
    } catch (e) { chain = null; }
    res.status(200).json({ ok: true, email, test: me.test, admin: !me.test && !!process.env.ADMIN_EMAIL && email === process.env.ADMIN_EMAIL.trim().toLowerCase(), frog: a.frog || null, chain,
      profile: { x: a.x || '', telegram: a.telegram || '', evmWallet: a.evmWallet || '', solWallet: a.solWallet || '', note: a.note || '', contactOk: !!a.contactOk } });
  } catch (e) {
    console.error('profile failed:', e && (e.code || e.name || 'error'));
    fail(502, 'Something went wrong on our side. Try again in a moment.');
  }
};
