// The game's own wallet pays the gas: it sends a little Sepolia ETH to a player's browser key, so players need
// no wallet and never sign anything. Testnet only. HOUSE_KEY must be a throwaway key that holds test ETH and
// nothing else: this endpoint gives that ETH away by design, the rules below only slow down abuse.
//
// Who gets gas:
//   - a brand-new key (never sent a transaction, holds nothing): one first top-up, limited per network address;
//   - a registered player who still has runs left today or a run in progress, when the key is running low.
// Nobody else. That ties what one identity can cost us to the contract's own daily run limit.
const { ethers } = require('ethers');
const { houseKey } = require('../lib/house');

// SEPOLIA_RPC stays on the server (it may carry a provider key). The page gets PUBLIC_RPC from /api/config instead.
const RPC = process.env.SEPOLIA_RPC || 'https://ethereum-sepolia-rpc.publicnode.com';
const CHAIN = Number(process.env.CHAIN_ID || 11155111);
const { address: contractAddress, ABI: GAME_ABI } = require('../lib/chain');
const DRIP = ethers.parseEther(process.env.FUEL_DRIP || '0.0003');      // a new key is topped up to at least this much
const FREE_RUNS = Number.isFinite(Number(process.env.FUEL_FREE_RUNS)) && process.env.FUEL_FREE_RUNS ? Number(process.env.FUEL_FREE_RUNS) : 1;   // finished runs the house pays for
const FLOOR = ethers.parseEther(process.env.FUEL_FLOOR || '0.03');      // the house keeps at least this much
const num = (v, d) => (Number.isFinite(Number(v)) && String(v || '').trim() !== '' ? Number(v) : d);   // a typo in a setting must not switch a limit off
const NEW_PER_IP = num(process.env.FUEL_NEW_PER_IP, 2);                 // first top-ups per network address per day
const PER_HOUR = num(process.env.FUEL_PER_HOUR, 60);                    // all top-ups per hour, per warm instance
const ASKS_PER_IP = num(process.env.FUEL_ASKS_PER_IP, 40);              // requests of any kind per network address per hour
const RECENT_CAP = num(process.env.FUEL_RECENT_CAP, 45);                // top-ups in the last ~20 minutes, counted onchain, all instances together
const NEED_GAS = 18000000n;                                              // what the page needs up front: the gas limits of one seal and one hop
const ABI = [
  'function gamesLeft(address) view returns (uint32)',
  'function activeRun(address) view returns (uint256)',
  'function profileOf(address) view returns (tuple(string name, string handle, address referrer, uint32 runs, uint32 arrivals, uint32 xp, uint32 bonusGames, uint8 referrals, uint32 day, uint8 usedToday, bool shared))',
];

const newByIp = new Map();
const asksByIp = new Map();
let hourly = [];
let chain = Promise.resolve();          // one send at a time: parallel sends would collide on the nonce
const pending = new Set();              // addresses with a top-up in flight

function overLimit(map, key, max, windowMs) {
  const now = Date.now();
  const hits = (map.get(key) || []).filter(t => now - t < windowMs);
  map.set(key, hits);
  return hits.length >= max;
}
const record = (map, key) => map.set(key, [...(map.get(key) || []), Date.now()]);
const fail = (res, code, error) => res.status(code).json({ error });

module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  if (req.method !== 'POST') return fail(res, 405, 'POST only');
  // Only our own page may ask: blocks other websites from spending their visitors' network addresses here.
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin') return fail(res, 403, 'Not allowed from another site.');
  if (!/^application\/json/i.test(String(req.headers['content-type'] || ''))) return fail(res, 415, 'JSON only.');
  const KEY = await houseKey().catch(() => null);
  const ADDRESS = await contractAddress().catch(() => '');
  if (!KEY || !ethers.isAddress(ADDRESS)) return fail(res, 503, 'The game wallet is not configured on this host.');
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const address = typeof body.address === 'string' && ethers.isAddress(body.address) ? ethers.getAddress(body.address) : null;
  if (!address) return fail(res, 400, 'Bad address.');
  if (pending.has(address)) return fail(res, 429, 'A top-up for this key is already on its way.');

  // Vercel sets x-real-ip itself. x-forwarded-for can be written by the caller, so it is only a last resort.
  const ip = String(req.headers['x-real-ip'] || req.headers['x-vercel-forwarded-for'] || (req.socket && req.socket.remoteAddress) || 'unknown').split(',')[0].trim();
  const now = Date.now();
  hourly = hourly.filter(t => now - t < 3600e3);
  if (hourly.length >= PER_HOUR) return fail(res, 429, 'The game wallet is busy. Try again in a few minutes.');
  // Checked before any call to Sepolia, so a flood cannot use us to hammer the node.
  if (overLimit(asksByIp, ip, ASKS_PER_IP, 3600e3)) return fail(res, 429, 'Too many requests from this network. Try again later.');
  record(asksByIp, ip);
  if (asksByIp.size > 5000) asksByIp.clear();
  if (newByIp.size > 5000) newByIp.clear();

  pending.add(address);
  let reserved = false, sent = false;
  hourly.push(now);
  try {
    let house;
    try {
      const fr = new ethers.FetchRequest(RPC); fr.timeout = 8000; fr.setThrottleParams({ maxAttempts: 2 });   // fail fast instead of hanging
      house = new ethers.Wallet(KEY, new ethers.JsonRpcProvider(fr, CHAIN, { staticNetwork: true }));
    }
    catch (e) { return fail(res, 503, 'The game wallet is not configured on this host.'); }
    const provider = house.provider;
    const game = new ethers.Contract(ADDRESS, GAME_ABI, provider);
    if (address === ethers.ZeroAddress) return fail(res, 400, 'Bad address.');
    const [balance, nonce, fee, code] = await Promise.all([provider.getBalance(address), provider.getTransactionCount(address), provider.getFeeData(), provider.getCode(address)]);
    if (code !== '0x') return fail(res, 400, 'Only player keys can be fuelled.');

    // Same sum as the page: gas limit x max fee, so a key the page calls "low" is never refused here.
    let tip = fee.maxPriorityFeePerGas ?? 1000000000n; if (tip > 1000000000n) tip = 1000000000n;
    const need = NEED_GAS * ((fee.gasPrice ?? 2000000000n) * 2n + tip);
    if (balance >= need * 2n) return res.status(200).json({ ok: true, skipped: true });

    const fresh = nonce === 0;             // never sent a transaction, so it cannot have moved earlier gas elsewhere
    if (fresh) {
      if (overLimit(newByIp, ip, NEW_PER_IP, 24 * 3600e3)) return fail(res, 429, 'Too many new frogs from this network today. Try again tomorrow.');
      record(newByIp, ip); reserved = true;      // taken now, so parallel requests cannot all slip under the limit
    } else {
      const [profile, left, run] = await Promise.all([game.profileOf(address), game.gamesLeft(address), game.activeRun(address)]);
      if (!profile.name) return fail(res, 403, 'Register a ladder name first.');
      if (left === 0n && run === 0n) return fail(res, 403, 'No runs left today, so no gas is needed until tomorrow.');
      // The first game is on the house. After that a frog pays its own gas: the player tops it up with test ETH.
      // A run already under way can always be finished.
      if (run === 0n && Number(profile.runs) >= FREE_RUNS) return res.status(402).json({ error: 'Your free game is used. Top up your frog with Sepolia ETH to keep playing.', topup: true });
    }

    let target = DRIP > need * 3n ? DRIP : need * 3n;
    if (target > ethers.parseEther('0.06')) target = ethers.parseEther('0.06');
    const value = target - balance;
    const send = chain.then(async () => {
      if ((await provider.getBalance(house.address)) < value + FLOOR) throw new Error('empty');
      // A cap that holds across every instance and restart: how many transfers this wallet sent in the last ~100 blocks.
      try {
        const head = await provider.getBlockNumber();
        const [nowCount, then] = await Promise.all([provider.getTransactionCount(house.address, head), provider.getTransactionCount(house.address, head - 100)]);
        if (nowCount - then >= RECENT_CAP) throw new Error('busy');
      } catch (e) { if (e && e.message === 'busy') throw e; }          // a node that keeps no history just skips this check
      // Estimated, then capped: Sepolia no longer charges exactly 21000 for a plain transfer, and the cap means a
      // hostile recipient could never make us pay for more than a transfer's worth of gas.
      let gas = 21000n;
      try { gas = await provider.estimateGas({ from: house.address, to: address, value }); } catch (e) { }
      // Sepolia now charges about 207,000 gas to send ETH to an address that has never been used (21,000 to a known
      // one), so the estimate is trusted with a margin, up to a ceiling that still bounds a bad estimate.
      gas = gas * 13n / 10n; if (gas < 300000n) gas = 300000n; if (gas > 1000000n) gas = 1000000n;
      return house.sendTransaction({ to: address, value, gasLimit: gas });
    });
    chain = send.catch(() => { });
    let tx;
    try { tx = await send; }
    catch (e) {
      if (e && e.message === 'empty') return fail(res, 503, 'The game wallet is out of test ETH. Tell the ZFROG team.');
      if (e && e.message === 'busy') return fail(res, 429, 'The game wallet is busy. Try again in a few minutes.');
      console.error('fuel send failed:', e && (e.code || e.shortMessage || 'error'));
      return fail(res, 502, 'Could not send gas right now. Try again in a moment.');
    }
    sent = true;
    console.log('fuel', fresh ? 'new' : 'refill', ip, address, tx.hash);
    return res.status(200).json({ ok: true, hash: tx.hash });
  } catch (e) {
    console.error('fuel failed:', e && (e.code || e.shortMessage || 'error'));
    return fail(res, 502, 'Could not reach Sepolia right now. Try again in a moment.');
  } finally {
    if (!sent) { hourly.splice(hourly.indexOf(now), 1); if (reserved) { const hits = newByIp.get(ip) || []; hits.pop(); newByIp.set(ip, hits); } }
    pending.delete(address);
  }
};
