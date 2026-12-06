// Sign-in. Two ways, no passwords:
//   Google: the browser gets an ID token from Google, we check it with Google and read the verified email.
//   Email:  we send a 6-digit code (valid 10 minutes, 5 tries) and the player types it back.
// Either way the result is the same: a signed session cookie for that email address.
const crypto = require('crypto');
const S = require('../lib/session');
const store = require('../lib/store');

const GOOGLE = process.env.GOOGLE_CLIENT_ID || '';
const RESEND = process.env.RESEND_API_KEY || '';
const FROM = process.env.MAIL_FROM || 'Hood Up <onboarding@resend.dev>';
const LOCAL = !process.env.VERCEL;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const hits = new Map();
function limited(key, max, ms) {
  const now = Date.now(), list = (hits.get(key) || []).filter(t => now - t < ms);
  if (list.length >= max) return true;
  list.push(now); hits.set(key, list); if (hits.size > 5000) hits.clear(); return false;
}
async function account(email, provider) {
  const key = S.NS + 'accounts/' + S.emailId(email) + '.json';
  const a = await store.read(key);
  if (!a) await store.write(key, { email, provider, createdAt: new Date().toISOString() });
}

module.exports = async (req, res) => {
  const b = S.guard(req, res); if (!b) return;
  const fail = (c, e) => res.status(c).json({ error: e });
  const ip = S.ipOf(req);
  try {
    if (b.action === 'me') {
      const out = { providers: { google: GOOGLE || null, email: !!RESEND || LOCAL || S.TEST }, test: S.TEST, email: S.emailOf(req), storage: store.available() };
      if (b.check === true && store.available()) {   // one write and read, to prove the store works on this host
        const k = 'health/check.json', v = { at: Date.now() };
        await store.write(k, v); const back = await store.read(k); out.storageWorks = !!back && back.at === v.at;
      }
      return res.status(200).json(out);
    }
    if (b.action === 'logout') { res.setHeader('set-cookie', S.clearCookie()); return res.status(200).json({ ok: true }); }
    if (!store.available()) return fail(503, 'Account storage is not connected on this host yet.');
    if (limited('ip:' + ip, 40, 3600e3)) return fail(429, 'Too many attempts. Try again in an hour.');

    if (b.action === 'google') {
      if (!GOOGLE) return fail(503, 'Google sign-in is not set up yet.');
      if (typeof b.credential !== 'string' || b.credential.length > 4096) return fail(400, 'Bad request.');
      const r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(b.credential));
      const t = await r.json().catch(() => ({}));
      const good = r.ok && t.aud === GOOGLE && /^(https:\/\/)?accounts\.google\.com$/.test(t.iss || '') && String(t.email_verified) === 'true' && Number(t.exp) * 1000 > Date.now() && EMAIL.test(t.email || '');
      if (!good) return fail(401, 'Google did not confirm this sign-in. Try again.');
      const email = t.email.toLowerCase();
      await account(email, 'google'); res.setHeader('set-cookie', S.cookieFor(email));
      return res.status(200).json({ ok: true, email });
    }

    const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
    if (!EMAIL.test(email) || email.length > 120) return fail(400, 'That does not look like an email address.');
    const ckey = S.NS + 'codes/' + S.emailId(email) + '.json';

    if (b.action === 'email-start') {
      if (!RESEND && !LOCAL && !S.TEST) return fail(503, 'Email sign-in is not set up yet.');
      const old = await store.read(ckey), now = Date.now();
      const sent = ((old && old.sent) || []).filter(t => now - t < 15 * 60000);
      if (sent.length >= 3) return fail(429, 'Three codes were already sent to this address. Wait 15 minutes.');
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      await store.write(ckey, { h: S.codeHash(email, code), exp: now + 10 * 60000, tries: 0, sent: sent.concat(now) });
      if (RESEND) {
        const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: 'Bearer ' + RESEND, 'content-type': 'application/json' },
          body: JSON.stringify({ from: FROM, to: [email], subject: code + ' is your Hood Up code', text: 'Your Hood Up sign-in code is ' + code + '.\n\nIt works for 10 minutes. If you did not ask for it, ignore this email.' }) });
        if (!r.ok) { console.error('mail failed:', r.status); return fail(502, 'The code could not be sent. Try again, or use Google.'); }
      } else if (S.TEST) return res.status(200).json({ ok: true, testCode: code });
      else console.log('[local only] sign-in code for ' + email + ': ' + code);
      return res.status(200).json({ ok: true });
    }
    if (b.action === 'email-verify') {
      const code = typeof b.code === 'string' ? b.code.replace(/\D/g, '') : '';
      const c = await store.read(ckey);
      if (!c || !c.h || c.exp < Date.now()) return fail(400, 'This code has expired. Ask for a new one.');
      if (c.tries >= 5) return fail(429, 'Too many wrong codes. Ask for a new one.');
      if (code.length !== 6 || !S.same(c.h, S.codeHash(email, code))) { await store.write(ckey, { ...c, tries: c.tries + 1 }); return fail(401, 'That code is not right.'); }
      await store.write(ckey, { sent: c.sent });   // used: the code is gone, the send history stays for the rate limit
      await account(email, 'email'); res.setHeader('set-cookie', S.cookieFor(email));
      return res.status(200).json({ ok: true, email });
    }
    return fail(400, 'Bad request.');
  } catch (e) {
    console.error('auth failed:', e && (e.code || e.name || 'error'));
    return fail(502, 'Something went wrong on our side. Try again in a moment.');
  }
};
