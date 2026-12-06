// Sessions and secrets for accounts. No password is ever stored: a player signs in with Google or with a code sent
// to their email, and gets a signed cookie.
const crypto = require('crypto');

// One server secret signs sessions, hashes email codes and encrypts stored frog keys. SESSION_SECRET if set,
// otherwise it is derived from the storage token the host already keeps secret.
const root = () => process.env.SESSION_SECRET || process.env.BLOB_READ_WRITE_TOKEN || (process.env.VERCEL ? null : 'local-development-only');
const key = purpose => { const r = root(); return r ? crypto.createHmac('sha256', r).update('hoodup:' + purpose).digest() : null; };
const ready = () => !!root();
const b64 = b => Buffer.from(b).toString('base64url');
const mac = (purpose, text) => crypto.createHmac('sha256', key(purpose)).update(text).digest('base64url');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

// Test mode (OPEN_SIGNIN=1): no email is sent, the code is shown on screen, so anyone can use any address. It exists
// to try the site before a mail sender is connected. Everything it creates lives under its own prefix and its
// sessions are signed differently, so nothing from test mode survives into real sign-in.
const TEST = process.env.OPEN_SIGNIN === '1' && !process.env.RESEND_API_KEY;
const COOKIE = 'hu_session', DAYS = 30;
function cookieFor(email, test) {
  const body = b64(JSON.stringify({ e: email, x: Date.now() + DAYS * 864e5, t: test ? 1 : 0 }));
  return COOKIE + '=' + body + '.' + mac('session', body) + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + DAYS * 86400 + (process.env.VERCEL ? '; Secure' : '');
}
const clearCookie = () => COOKIE + '=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' + (process.env.VERCEL ? '; Secure' : '');
/** Who is signed in: { email, test }, or null. A test-mode session stops working the moment test mode is off. */
function who(req) {
  if (!ready()) return null;
  const m = String(req.headers.cookie || '').split(/;\s*/).find(c => c.startsWith(COOKIE + '='));
  if (!m) return null;
  const [body, sig] = m.slice(COOKIE.length + 1).split('.');
  if (!body || !sig || !same(sig, mac('session', body))) return null;
  try { const j = JSON.parse(Buffer.from(body, 'base64url').toString()); if (!(j.x > Date.now()) || typeof j.e !== 'string' || (j.t && !TEST)) return null; return { email: j.e, test: !!j.t }; } catch (e) { return null; }
}
const emailId = email => crypto.createHash('sha256').update('hoodup-account:' + email).digest('hex');
const codeHash = (email, code) => mac('code', email + ':' + code);
function seal(text) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key('frog'), iv);
  const out = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return [b64(iv), b64(out), b64(c.getAuthTag())].join('.');
}
function open(sealed) {
  const [iv, data, tag] = String(sealed).split('.').map(p => Buffer.from(p, 'base64url'));
  const d = crypto.createDecipheriv('aes-256-gcm', key('frog'), iv); d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString('utf8');
}
/** Shared request checks for the account endpoints. Returns the JSON body, or null after answering. */
function guard(req, res) {
  res.setHeader('cache-control', 'no-store');
  const fail = (c, e) => { res.status(c).json({ error: e }); return null; };
  if (req.method !== 'POST') return fail(405, 'POST only');
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin') return fail(403, 'Not allowed from another site.');
  if (!/^application\/json/i.test(String(req.headers['content-type'] || ''))) return fail(415, 'JSON only.');
  if (!ready()) return fail(503, 'Accounts are not set up on this host yet.');
  return req.body && typeof req.body === 'object' ? req.body : {};
}
const ipOf = req => String(req.headers['x-real-ip'] || req.headers['x-vercel-forwarded-for'] || (req.socket && req.socket.remoteAddress) || 'unknown').split(',')[0].trim();
const emailOf = req => { const w = who(req); return w ? w.email : null; };
module.exports = { TEST, ready, cookieFor, clearCookie, who, emailOf, emailId, codeHash, same, seal, open, guard, ipOf };
