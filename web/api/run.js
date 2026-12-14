// The public proof of a run, or the list of a frog's runs. Everything here is read from the contract and its
// event log: nothing is taken from the site's own storage, so anyone can redo these reads on Etherscan.
//   /api/run?id=12        one run: its result, the opened marsh, verifyRun, and every transaction of the run
//   /api/run?player=0x..  the runs of one frog, newest first
const { ethers, game, address, history, multiplier } = require('../lib/chain');

const MODES = ['Tadpole', 'Hood', 'Cypherpunk'];
const STATUS = ['none', 'active', 'active', 'busted', 'banked', 'arrived'];
const LABEL = {
  Sealed: 'Seal: stake encrypted, Watchers drawn with encrypted randomness',
  Hopped: 'Hop: pad computed on ciphertext',
  Resolved: 'Hop result accepted with KMS signatures',
  Ended: 'Run ended: marsh and stake made decryptable',
  Forfeited: 'Run forfeited',
  MarshPublished: 'Marsh opened with KMS proof',
  Settled: 'Ladder settled from the opened stake',
  Lesson: 'Sanctuary question answered',
};
const SPAN = 38000, done = new Map();
const pop = v => { let n = 0; for (let x = BigInt(v); x > 0n; x >>= 1n) n += Number(x & 1n); return n; };

async function one(id) {
  const hit = done.get(id); if (hit && (hit.final || Date.now() - hit.at < 10000)) return hit.body;
  const g = await game(), contract = await address(), provider = g.runner.provider;
  const r = await g.getRun(id);
  if (r.player === ethers.ZeroAddress) return null;
  const status = STATUS[Number(r.status)] || 'none', mode = Number(r.mode), over = Number(r.status) > 2;
  const risked = Number(r.risked), shards = Number(r.shards), mult = multiplier(mode, status, risked, shards);
  const [verified, prof, head] = await Promise.all([
    r.marshPublished ? g.verifyRun(id).catch(() => null) : null,
    g.profileOf(r.player).catch(() => null),
    provider.getBlockNumber(),
  ]);
  // Every event of the contract carries the run id as its first indexed field, so one query finds the whole run.
  // The public node limits how far one query may look: we aim the window at the run's last move.
  const est = head - Math.floor(Math.max(0, Date.now() / 1000 - Number(r.lastMove)) / 12);
  const topic = ethers.zeroPadValue(ethers.toBeHex(id), 32);
  let txs = [], logsOk = true;
  try {
    // The node keeps about 40,000 blocks of logs (some six days). Older runs keep their state, not their event list.
    const from = Math.max(0, est - 5000, head - SPAN), to = Math.min(head, from + SPAN);
    const logs = await provider.getLogs({ address: contract, topics: [null, topic], fromBlock: from, toBlock: to });
    const seen = new Map();
    for (const l of logs) {
      let name = null, pad = null; try { const p = g.interface.parseLog(l); name = p.name; if (p.args.pad != null) pad = Number(p.args.pad); } catch (e) { }
      if (!name || !LABEL[name]) continue;
      const t = seen.get(l.transactionHash) || { hash: l.transactionHash, block: l.blockNumber, events: [], label: '' };
      t.events.push(name); if (pad != null) t.pad = pad; seen.set(l.transactionHash, t);
    }
    // One transaction can carry several events (the last hop also ends the run): name it by the one that matters most.
    const ORDER = ['MarshPublished', 'Sealed', 'Forfeited', 'Ended', 'Resolved', 'Hopped', 'Settled', 'Lesson'];
    txs = [...seen.values()].sort((a, b) => a.block - b.block).map(t => {
      const main = ORDER.find(n => t.events.includes(n));
      return { hash: t.hash, block: t.block, kind: main, label: LABEL[main] + (t.pad != null && (main === 'Hopped' || main === 'Resolved') ? ' (pad ' + t.pad + ')' : '') };
    });
  } catch (e) { logsOk = false; }
  const stake = r.marshPublished ? Number(r.stakeClear) : null;
  const body = {
    contract, id: Number(id), player: r.player, name: prof && prof.name ? prof.name : '', marsh: MODES[mode] || '?', status, over,
    opened: Number(r.opened), risked, shards, mult, stake, payout: stake == null ? null : Math.floor(stake * mult / 100),
    published: r.marshPublished, verified, watchers: r.marshPublished ? pop(r.marshClear) : null, exposed: pop(r.knownWatchers),
    marshHandle: r.marshHandle, at: Number(r.lastMove) * 1000, txs, logsOk,
  };
  done.set(id, { at: Date.now(), final: r.marshPublished && verified === true && logsOk && txs.length > 0, body }); if (done.size > 3000) done.clear();
  return body;
}

module.exports = async (req, res) => {
  const q = req.query || {};
  try {
    if (q.player != null) {
      if (!ethers.isAddress(String(q.player))) return res.status(400).json({ error: 'Not an address.' });
      const who = ethers.getAddress(String(q.player)), g = await game();
      const p = await g.profileOf(who);
      const runs = Number(p.runs) ? await history(who, Number(p.runs)) : [];
      res.setHeader('cache-control', 'public, max-age=20, s-maxage=20');
      return res.status(200).json({ contract: await address(), player: who, name: p.name || '', handle: p.handle || '', runs });
    }
    const id = Number(q.id);
    if (!Number.isInteger(id) || id < 1 || id > 1e9) return res.status(400).json({ error: 'Give a run number, like /api/run?id=1.' });
    const body = await one(id);
    if (!body) return res.status(404).json({ error: 'This run does not exist on the current contract.' });
    res.setHeader('cache-control', 'public, max-age=10, s-maxage=10');
    res.status(200).json(body);
  } catch (e) {
    console.error('run failed:', e && (e.code || e.shortMessage || 'error'));
    res.status(502).json({ error: 'Could not read this from Sepolia right now.' });
  }
};
