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
const address_ = address;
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
// A player's runs, newest first. Read straight from the contract's state, run by run from the latest one: the public
// node prunes old event logs, so a search through events loses runs after a few days. State is never pruned.
const runsCache = new Map(), settledRuns = new Map();
async function runAt(g, at, id) {
  const k = at + ':' + id, hit = settledRuns.get(k); if (hit) return hit;
  const r = await g.getRun(id);
  if (r.marshPublished) { settledRuns.set(k, r); if (settledRuns.size > 5000) settledRuns.clear(); }
  return r;
}
async function history(address, expected) {
  const hit = runsCache.get(address);
  if (hit && Date.now() - hit.at < 15000) return hit.runs;
  const g = await game(), at = await address_(), total = Number(await g.runCount()), who = address.toLowerCase();
  const want = Math.min(Number(expected) || 0, 50), runs = [];
  for (let hi = total; hi >= 1 && runs.length < want && total - hi < 1500; hi -= 25) {
    const ids = []; for (let id = hi; id >= Math.max(1, hi - 24); id--) ids.push(id);
    const page = await Promise.all(ids.map(id => runAt(g, at, id)));
    page.forEach((r, i) => {
      if (r.player.toLowerCase() !== who || runs.length >= want) return;
      const status = STATUS[Number(r.status)] || 'none', mode = Number(r.mode), risked = Number(r.risked), shards = Number(r.shards);
      runs.push({ id: ids[i], stake: r.marshPublished ? Number(r.stakeClear) : null, marsh: MODES[mode] ? MODES[mode].name : '?', status, opened: Number(r.opened), risked, shards,
        mult: multiplier(mode, status, risked, shards), verified: r.marshPublished, at: Number(r.lastMove) * 1000 });
    });
  }
  runsCache.set(address, { at: Date.now(), runs }); if (runsCache.size > 2000) runsCache.clear();
  return runs;
}
module.exports = { ethers, ABI, address, refresh, provider, game, history, multiplier };
