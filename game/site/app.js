// Shared by the site pages: the frog key kept in this browser (the same one the game plays with) and the
// calls to the account endpoints.
import { Wallet } from 'ethers';

const KEY = 'hoodup-player', HASH = /^0x[0-9a-fA-F]{64}$/;
const get = () => { try { const k = localStorage.getItem(KEY); return k && HASH.test(k) ? k : null; } catch (e) { return null; } };
function key(create) {
  let k = get();
  if (!k && create) { try { localStorage.setItem(KEY, Wallet.createRandom().privateKey); } catch (e) { } k = get(); }
  return k;
}
async function post(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(typeof j.error === 'string' ? j.error : 'That did not go through.'); e.status = r.status; throw e; }
  return j;
}
window.HU = {
  address: () => { const k = get(); return k ? new Wallet(k).address : null; },
  me: () => post('/api/auth', { action: 'me' }),
  google: credential => post('/api/auth', { action: 'google', credential }),
  emailStart: email => post('/api/auth', { action: 'email-start', email }),
  emailVerify: (email, code) => post('/api/auth', { action: 'email-verify', email, code }),
  logout: () => post('/api/auth', { action: 'logout' }),
  load: () => post('/api/profile', { action: 'load' }),
  save: profile => post('/api/profile', { action: 'save', profile }),
  /** Attach this browser's frog to the account (a frog is made if the browser has none). */
  link: () => post('/api/profile', { action: 'link', privateKey: key(true) }),
  /** Bring the account's frog into this browser. A different frog that was here is kept aside, not deleted. */
  restore: async () => {
    const r = await post('/api/profile', { action: 'restore' });
    if (!HASH.test(r.privateKey || '')) throw new Error('That did not go through.');
    const old = get();
    try { if (old && old !== r.privateKey) localStorage.setItem(KEY + '-previous', old); localStorage.setItem(KEY, r.privateKey); } catch (e) { throw new Error('This browser blocks storage, so the frog cannot be kept here.'); }
    return r.address;
  },
};
