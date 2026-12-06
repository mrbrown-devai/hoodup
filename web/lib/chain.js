// Read-only access to the contract for the site's endpoints.
const { ethers } = require('ethers');
const saved = require('../deployed.json');

const RPC = process.env.SEPOLIA_RPC || 'https://ethereum-sepolia-rpc.publicnode.com';
const CHAIN = Number(process.env.CHAIN_ID || 11155111);
const ADDRESS = process.env.HOODUP_ADDRESS || saved.address || '';
const ABI = [
  'function playerCount() view returns (uint256)',
  'function runCount() view returns (uint256)',
  'function seasonClosed() view returns (bool)',
  'function gamesLeft(address) view returns (uint32)',
  'function activeRun(address) view returns (uint256)',
  'function ladder(uint256 from, uint256 count) view returns (tuple(address player, string name, string handle, uint32 runs, uint32 arrivals, uint32 xp)[])',
  'function getRun(uint256 runId) view returns (tuple(address player, uint8 status, uint8 mode, bool shield, uint8 pendingPad, uint8 opened, uint8 risked, uint8 shards, uint64 lastMove, uint128 openedMask, uint128 knownWatchers, uint128 sanctMask, uint128 shardMask, uint256 counts0, uint256 counts1, bytes32 marshHandle, bytes32 stakeHandle, bytes32 pendingHandle, bool marshPublished, uint128 marshClear))',
  'event Sealed(uint256 indexed runId, address indexed player, uint8 mode, uint128 sanctMask, uint128 shardMask)',
  'function profileOf(address) view returns (tuple(string name, string handle, address referrer, uint32 runs, uint32 arrivals, uint32 xp, uint32 bonusGames, uint8 referrals, uint32 day, uint8 usedToday, bool shared))',
];
function provider() {
  const fr = new ethers.FetchRequest(RPC); fr.timeout = 8000; fr.setThrottleParams({ maxAttempts: 2 });
  return new ethers.JsonRpcProvider(fr, CHAIN, { staticNetwork: true });
}
const game = () => new ethers.Contract(ADDRESS, ABI, provider());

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
  const g = game(), head = await g.runner.provider.getBlockNumber(), ids = [];
  for (let w = 0, to = head; w < WINDOWS && to > 0 && ids.length < expected; w++, to -= SPAN + 1) {
    const logs = await g.queryFilter(g.filters.Sealed(null, address), Math.max(0, to - SPAN), to);
    for (const l of logs.reverse()) ids.push(l.args.runId);
  }
  const runs = [];
  for (const id of ids.slice(0, 50)) {
    const r = await g.getRun(id), status = STATUS[Number(r.status)] || 'none', mode = Number(r.mode);
    const risked = Number(r.risked), shards = Number(r.shards);
    runs.push({ id: Number(id), marsh: MODES[mode] ? MODES[mode].name : '?', status, opened: Number(r.opened), risked, shards, mult: multiplier(mode, status, risked, shards),
      xp: status === 'busted' || status === 'active' ? 0 : risked * (mode + 1) + (status === 'arrived' ? [10, 30, 60][mode] : 0), at: Number(r.lastMove) * 1000 });
  }
  runsCache.set(address, { at: Date.now(), runs }); if (runsCache.size > 2000) runsCache.clear();
  return runs;
}
module.exports = { ethers, ADDRESS, provider, game, history, multiplier };
