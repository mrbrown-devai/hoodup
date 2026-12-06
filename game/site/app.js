// Shared by the site pages. The player is a key kept in this browser (the same one the game uses): it signs the
// requests that read or change the private profile, so no password and no wallet are needed.
import { Wallet } from 'ethers';

const KEY = 'hoodup-player', HASH = /^0x[0-9a-fA-F]{64}$/;
function wallet(create) {
  let pk = null;
  try {
    pk = localStorage.getItem(KEY);
    if ((!pk || !HASH.test(pk)) && create) { localStorage.setItem(KEY, Wallet.createRandom().privateKey); pk = localStorage.getItem(KEY); }
  } catch (e) { pk = null; }
  return pk && HASH.test(pk) ? new Wallet(pk) : null;
}
/** The exact text that gets signed. The server rebuilds it the same way. */
const message = (action, address, ts, body) => ['Hood Up profile', action, address.toLowerCase(), String(ts), body].join('\n');
async function call(action, profile) {
  const w = wallet(action === 'save'); if (!w) return null;
  const ts = Date.now(), body = action === 'save' ? JSON.stringify(profile) : '';
  const sig = await w.signMessage(message(action, w.address, ts, body));
  const r = await fetch('/api/profile', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, address: w.address, ts, sig, profile: action === 'save' ? profile : undefined }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof j.error === 'string' ? j.error : 'That did not go through.');
  return j;
}
window.HU = {
  address: () => { const w = wallet(false); return w ? w.address : null; },
  load: () => call('load'),
  save: profile => call('save', profile),
};
