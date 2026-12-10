// The public Season 1 ladder, read from the contract and ranked by mosquitos won: what each frog banked minus what
// it staked, counted once a finished run has been settled onchain with its proof.
const { game, address } = require('../lib/chain');

let cache = { at: 0, body: null };
module.exports = async (req, res) => {
  res.setHeader('cache-control', 'public, max-age=20, s-maxage=20');
  if (cache.body && Date.now() - cache.at < 20000) return res.status(200).json(cache.body);
  try {
    const g = await game(), ADDRESS = await address();
    const [count, runs, closed] = await Promise.all([g.playerCount(), g.runCount(), g.seasonClosed()]);
    const n = Math.min(Number(count), 4000), rows = [];
    for (let i = 0; i < n; i += 200) for (const e of await g.ladder(i, 200)) rows.push({ player: e.player, name: e.name, handle: e.handle, runs: Number(e.runs), arrivals: Number(e.arrivals), xp: Number(e.xp), staked: Number(e.staked), banked: Number(e.banked), net: Number(e.banked) - Number(e.staked) });
    const ranked = rows.filter(r => r.runs > 0).sort((a, b) => b.net - a.net || b.arrivals - a.arrivals || b.xp - a.xp);
    cache = { at: Date.now(), body: { contract: ADDRESS, players: Number(count), runs: Number(runs), seasonClosed: closed, rows: ranked.slice(0, 500) } };
    res.status(200).json(cache.body);
  } catch (e) {
    console.error('ladder failed:', e && (e.code || e.shortMessage || 'error'));
    if (cache.body) return res.status(200).json(cache.body);
    res.status(502).json({ error: 'Could not read the ladder from Sepolia right now.' });
  }
};
