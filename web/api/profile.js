// A player's profile. Two halves:
//   public, onchain: ladder name, X handle, runs, crossings, Pond XP, runs left today (read from the contract);
//   private, here: email, Telegram, payout wallet and a note, used only to reach winners.
// There is no password. The player proves who they are by signing the request with the key their browser holds
// (the same key that plays). Only that key can read or change its private details.
const { ethers, game } = require('../lib/chain');
const store = require('../lib/store');

const FIELDS = {
  email: v => v === '' || (v.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)),
  x: v => /^[A-Za-z0-9_]{0,15}$/.test(v),
  telegram: v => /^[A-Za-z0-9_]{0,32}$/.test(v),
  wallet: v => v === '' || /^0x[0-9a-fA-F]{40}$/.test(v) || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v),   // EVM or Solana address
  note: v => v.length <= 280,
};
const hits = new Map();
const fail = (res, code, error) => res.status(code).json({ error });

module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  if (req.method !== 'POST') return fail(res, 405, 'POST only');
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin') return fail(res, 403, 'Not allowed from another site.');
  if (!/^application\/json/i.test(String(req.headers['content-type'] || ''))) return fail(res, 415, 'JSON only.');
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  const action = b.action === 'save' ? 'save' : b.action === 'load' ? 'load' : null;
  const address = typeof b.address === 'string' && ethers.isAddress(b.address) ? ethers.getAddress(b.address) : null;
  const ts = Number(b.ts);
  if (!action || !address || !Number.isFinite(ts) || typeof b.sig !== 'string') return fail(res, 400, 'Bad request.');
  if (Math.abs(Date.now() - ts) > 5 * 60000) return fail(res, 400, 'This request is too old. Check the clock on your device and try again.');

  const ip = String(req.headers['x-real-ip'] || req.headers['x-vercel-forwarded-for'] || (req.socket && req.socket.remoteAddress) || 'unknown').split(',')[0].trim();
  const now = Date.now(), recent = (hits.get(ip) || []).filter(t => now - t < 3600e3);
  if (recent.length >= 120) return fail(res, 429, 'Too many requests. Try again later.');
  recent.push(now); hits.set(ip, recent); if (hits.size > 5000) hits.clear();

  // Clean the private fields first: the signature covers exactly what will be stored.
  let clean = null;
  if (action === 'save') {
    const p = b.profile && typeof b.profile === 'object' ? b.profile : {};
    clean = {};
    for (const k of Object.keys(FIELDS)) {
      const v = typeof p[k] === 'string' ? p[k].trim().replace(/^@/, '') : '';
      if (!FIELDS[k](v)) return fail(res, 400, 'Check the ' + (k === 'x' ? 'X handle' : k === 'wallet' ? 'wallet address' : k) + ' field.');
      clean[k] = v;
    }
    clean.contactOk = p.contactOk === true;
    if ((clean.email || clean.telegram) && !clean.contactOk) return fail(res, 400, 'Tick the box that lets the ZFROG team contact you.');
  }
  const signed = ['Hood Up profile', action, address.toLowerCase(), String(ts), action === 'save' ? JSON.stringify(b.profile) : ''].join('\n');
  let signer = null; try { signer = ethers.verifyMessage(signed, b.sig); } catch (e) { }
  if (!signer || signer.toLowerCase() !== address.toLowerCase()) return fail(res, 401, 'This request was not signed by your frog key.');

  const key = 'profiles/' + address.toLowerCase() + '.json';
  let priv = null, storage = store.available();
  try {
    if (action === 'save') {
      if (!storage) return fail(res, 503, 'Profile storage is not connected on this host yet.');
      const old = await store.read(key);
      priv = { ...clean, address, createdAt: (old && old.createdAt) || new Date().toISOString(), updatedAt: new Date().toISOString() };
      await store.write(key, priv);
    } else if (storage) priv = await store.read(key);
  } catch (e) {
    console.error('profile store failed:', e && (e.code || e.name || 'error'));
    if (action === 'save') return fail(res, 502, 'Could not save right now. Try again in a moment.');
    storage = false;
  }

  let chain = null;
  try {
    const g = game();
    const [p, left] = await Promise.all([g.profileOf(address), g.gamesLeft(address)]);
    chain = { name: p.name, handle: p.handle, runs: Number(p.runs), arrivals: Number(p.arrivals), xp: Number(p.xp), bonusGames: Number(p.bonusGames), referrals: Number(p.referrals), left: Number(left) };
  } catch (e) { chain = null; }
  const pub = priv ? { email: priv.email, x: priv.x, telegram: priv.telegram, wallet: priv.wallet, note: priv.note, contactOk: priv.contactOk, updatedAt: priv.updatedAt } : null;
  res.status(200).json({ ok: true, address, chain, profile: pub, storage });
};
