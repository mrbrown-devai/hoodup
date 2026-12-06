// Local test server: serves the site and its endpoints, like the host will.
//   node dev.js                      (uses the contract address in deployed.json)
//   node dev.js 0xCONTRACT_ADDRESS   (or give one)
// The game wallet key is read from HOUSE_KEY, else .faucet.json, else ../contracts/.burner.json.
const http = require('http'), fs = require('fs'), path = require('path');
if (process.argv[2]) process.env.HOODUP_ADDRESS = process.argv[2];
const ok = k => /^0x[0-9a-fA-F]{64}$/.test(k || '');
const keyIn = file => { try { const k = JSON.parse(fs.readFileSync(file, 'utf8')).privateKey; return ok(k) ? k : null; } catch (e) { return null; } };
// The faucet wallet (node faucet.js new) is used when it exists. Without one, the deployer key stands in: fine on
// this computer, never on a host.
let from = process.env.HOUSE_KEY ? 'HOUSE_KEY' : null;
if (!from && keyIn(path.join(__dirname, '.faucet.json'))) { process.env.HOUSE_KEY = keyIn(path.join(__dirname, '.faucet.json')); from = 'faucet wallet (.faucet.json)'; }
if (!from && keyIn(path.join(__dirname, '..', 'contracts', '.burner.json'))) { process.env.HOUSE_KEY = keyIn(path.join(__dirname, '..', 'contracts', '.burner.json')); from = 'deployer key (make a separate one: node faucet.js new)'; }
const address = process.env.HOODUP_ADDRESS || require('./deployed.json').address;
if (!/^0x[0-9a-fA-F]{40}$/.test(address || '')) { console.error('No contract address found. Deploy first (in ../contracts):\n  npx hardhat run scripts/sepolia/deploy.ts --network sepolia\nor pass the address:  node dev.js 0x<address printed by the deploy>'); process.exit(1); }

const api = {}; for (const f of fs.readdirSync(path.join(__dirname, 'api'))) if (f.endsWith('.js')) api['/api/' + f.slice(0, -3)] = require('./api/' + f);
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const port = Number(process.env.PORT || 5173);
http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  res.status = c => { res.statusCode = c; return res; };
  res.json = j => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(j)); };
  if (Object.prototype.hasOwnProperty.call(api, url)) {
    let raw = ''; req.on('data', d => { raw += d; if (raw.length > 1e4) req.destroy(); });
    req.on('end', () => { try { req.body = raw ? JSON.parse(raw) : {}; } catch (e) { req.body = {}; } Promise.resolve(api[url](req, res)).catch(e => res.status(500).json({ error: String(e) })); });
    return;
  }
  // Static files, only from public/, only plain names.
  if (!/^\/[A-Za-z0-9_./-]*$/.test(url) || url.includes('..')) return res.status(404).end('not found');
  let file = path.join(PUBLIC, url);
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file)) return res.status(404).end('not found');
  res.setHeader('content-type', MIME[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
}).listen(port, '127.0.0.1', () => {
  console.log('Hood Up on http://localhost:' + port);
  console.log('contract   ' + address);
  console.log('game wallet ' + (from || 'NOT SET: players cannot be fuelled'));
});
