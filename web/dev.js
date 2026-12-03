// Local test server: serves the game and the two endpoints, like the host will.
//   node dev.js                      (uses the address saved by the last deploy)
//   node dev.js 0xCONTRACT_ADDRESS   (or give one)
// The game wallet key is read from HOUSE_KEY, else .faucet.json, else ../contracts/.burner.json.
const http = require('http'), fs = require('fs'), path = require('path');
if (process.argv[2]) process.env.HOODUP_ADDRESS = process.argv[2];
// No address given: use the one the last deploy saved in deployed.json.
const saved = path.join(__dirname, 'deployed.json');
if (!process.env.HOODUP_ADDRESS && fs.existsSync(saved)) { try { process.env.HOODUP_ADDRESS = JSON.parse(fs.readFileSync(saved, 'utf8')).address; } catch (e) { } }
// The faucet wallet (node faucet.js new) is used when it exists. Without one, the deployer key stands in: fine on
// this computer, never on a host.
const own = path.join(__dirname, '.faucet.json');
if (!process.env.HOUSE_KEY && fs.existsSync(own)) { const k = JSON.parse(fs.readFileSync(own, 'utf8')).privateKey; if (/^0x[0-9a-fA-F]{64}$/.test(k || '')) { process.env.HOUSE_KEY = k; process.env.HOUSE_FROM = 'faucet wallet (.faucet.json)'; } }
const burner = path.join(__dirname, '..', 'contracts', '.burner.json');
if (!process.env.HOUSE_KEY && fs.existsSync(burner)) { const k = JSON.parse(fs.readFileSync(burner, 'utf8')).privateKey; if (/^0x[0-9a-fA-F]{64}$/.test(k || '')) process.env.HOUSE_KEY = k; }
if (!/^0x[0-9a-fA-F]{40}$/.test(process.env.HOODUP_ADDRESS || '')) { console.error('No contract address found. Deploy first (in ../contracts):\n  npx hardhat run scripts/sepolia/deploy.ts --network sepolia\nor pass the address:  node dev.js 0x<address printed by the deploy>'); process.exit(1); }
const api = { '/api/config': require('./api/config.js'), '/api/fuel': require('./api/fuel.js'), '/api/status': require('./api/status.js') };
const port = Number(process.env.PORT || 5173);
http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  res.status = c => { res.statusCode = c; return res; };
  res.json = j => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(j)); };
  if (api[url]) {
    let raw = ''; req.on('data', d => { raw += d; if (raw.length > 1e4) req.destroy(); });
    req.on('end', () => { try { req.body = raw ? JSON.parse(raw) : {}; } catch (e) { req.body = {}; } Promise.resolve(api[url](req, res)).catch(e => res.status(500).json({ error: String(e) })); });
    return;
  }
  const sdk = /^\/sdk\/([A-Za-z0-9_.-]+)$/.exec(url);
  if (sdk && !sdk[1].includes('..')) {
    const file = path.join(__dirname, 'public', 'sdk', sdk[1]);
    if (fs.existsSync(file)) { res.setHeader('content-type', file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript; charset=utf-8'); return fs.createReadStream(file).pipe(res); }
  }
  if (url === '/' || url === '/index.html') { res.setHeader('content-type', 'text/html; charset=utf-8'); return fs.createReadStream(path.join(__dirname, 'public', 'index.html')).pipe(res); }
  res.status(404).end('not found');
}).listen(port, '127.0.0.1', () => {
  console.log('Hood Up on http://localhost:' + port);
  console.log('contract   ' + (process.env.HOODUP_ADDRESS || 'NOT SET: run  node dev.js 0xADDRESS'));
  console.log('game wallet ' + (process.env.HOUSE_KEY ? (process.env.HOUSE_FROM || 'deployer key (make a separate one: node faucet.js new)') : 'NOT SET: players cannot be fuelled'));
});
