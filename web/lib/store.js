// Where private profile details are kept (email, Telegram, payout wallet). One small JSON document per player.
// On the host: a private Vercel Blob store (BLOB_READ_WRITE_TOKEN is set when the store is connected to the project).
// On a developer machine: plain files under .data/, which is ignored by git.
const fs = require('fs'), path = require('path');
const DIR = path.join(__dirname, '..', '.data');
const hosted = () => !!process.env.BLOB_READ_WRITE_TOKEN;
const file = key => path.join(DIR, key.replace(/[^a-z0-9/_.-]/gi, '_'));

async function read(key) {
  if (hosted()) {
    const { get } = require('@vercel/blob');
    const hit = await get(key, { access: 'private', useCache: false });
    if (!hit || !hit.stream) return null;
    return JSON.parse(await new Response(hit.stream).text());
  }
  try { return JSON.parse(fs.readFileSync(file(key), 'utf8')); } catch (e) { return null; }
}
async function write(key, value) {
  const body = JSON.stringify(value);
  if (hosted()) {
    const { put } = require('@vercel/blob');
    await put(key, body, { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json' });
    return;
  }
  fs.mkdirSync(path.dirname(file(key)), { recursive: true });
  fs.writeFileSync(file(key), body);
}
/** Write only if nothing is there yet. Throws when the key already exists. */
async function create(key, value) {
  const body = JSON.stringify(value);
  if (hosted()) {
    const { put } = require('@vercel/blob');
    await put(key, body, { access: 'private', addRandomSuffix: false, allowOverwrite: false, contentType: 'application/json' });
    return;
  }
  fs.mkdirSync(path.dirname(file(key)), { recursive: true });
  fs.writeFileSync(file(key), body, { flag: 'wx' });
}
async function remove(key) {
  if (hosted()) { const { del } = require('@vercel/blob'); try { await del(key); } catch (e) { } return; }
  try { fs.unlinkSync(file(key)); } catch (e) { }
}
const available = () => hosted() || !process.env.VERCEL;
module.exports = { read, write, create, remove, available };
