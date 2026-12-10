// Read-only access to the contract for the site's endpoints.
const { ethers } = require('ethers');
const saved = require('../deployed.json');

const RPC = process.env.SEPOLIA_RPC || 'https://ethereum-sepolia-rpc.publicnode.com';
const CHAIN = Number(process.env.CHAIN_ID || 11155111);
const store = require('./store');
// Which contract the site talks to: HOODUP_ADDRESS if set, else the one this site deployed itself (kept in the
// private store), else the address in deployed.json.
let current = process.env.HOODUP_ADDRESS || saved.address || '', checked = 0;
async function address() {
  if (!process.env.HOODUP_ADDRESS && Date.now() - checked > 20000) {
    checked = Date.now();
    try { const c = await store.read('config/contract.json'); if (c && ethers.isAddress(c.address)) current = c.address; } catch (e) { }
  }
  return current;
}
const refresh = () => { checked = 0; };
const { abi: ABI } = require('./HoodUp.json');   // the compiled contract this site was built with
function provider() {
  const fr = new ethers.FetchRequest(RPC); fr.timeout = 8000; fr.setThrottleParams({ maxAttempts: 2 });
  return new ethers.JsonRpcProvider(fr, CHAIN, { staticNetwork: true });
}
const game = async () => new ethers.Contract(await address(), ABI, provider());

// The three marshes, as the contract defines them (bank step and cap, goal multiplier, key shards), in hundredths.
const MODES = [{ name: 'Tadpole', step: 10, cap: 180, goal: 400, shards: 1 }, { name: 'Hood', step: 20, cap: 360, goal: 800, shards: 2 }, { name: 'Cypherpunk', step: 40, cap: 720, goal: 1600, shards: 3 }];
const STATUS = ['none', 'active', 'active', 'busted', 'banked', 'arrived'];
/** What a finished run paid, as a multiplier of the stake in hundredths (0 when the stake was lost). Public facts only. */
function multiplier(mode, status, risked, shards) {
  const m = MODES[mode]; if (!m) return 0;
  if (status === 'banked') return Math.min(100 + m.step * risked, m.cap);
  if (status === 'arrived') return Math.floor(m.goal * (m.shards + Math.min(shards, m.shards)) / (2 * m.shards));
  return 0;
}
// A player's runs, newest first: found through the Sealed events that carry their address, then read one by one.
// The public node limits how far back one query may look, so we walk back in windows and stop once every run the
// profile counts has been found.
const SPAN = 40000, WINDOWS = 8, runsCache = new Map();
async function history(address, expected) {
  const hit = runsCache.get(address);
  if (hit && Date.now() - hit.at < 30000) return hit.runs;
  const g = await game(), head = await g.runner.provider.getBlockNumber(), ids = [];
  for (let w = 0, to = head; w < WINDOWS && to > 0 && ids.length < expected; w++, to -= SPAN + 1) {
    const logs = await g.queryFilter(g.filters.Sealed(null, address), Math.max(0, to - SPAN), to);
    for (const l of logs.reverse()) ids.push(l.args.runId);
  }
  const runs = [];
  for (const id of ids.slice(0, 50)) {
    const r = await g.getRun(id), status = STATUS[Number(r.status)] || 'none', mode = Number(r.mode);
    const risked = Number(r.risked), shards = Number(r.shards);
    const settled = r.marshPublished;
    runs.push({ id: Number(id), stake: settled ? Number(r.stakeClear) : null, marsh: MODES[mode] ? MODES[mode].name : '?', status, opened: Number(r.opened), risked, shards, mult: multiplier(mode, status, risked, shards),
      at: Number(r.lastMove) * 1000 });
  }
  runsCache.set(address, { at: Date.now(), runs }); if (runsCache.size > 2000) runsCache.clear();
  return runs;
}
module.exports = { ethers, ABI, address, refresh, provider, game, history, multiplier };
