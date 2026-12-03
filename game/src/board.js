// Marsh generator: an open honeycomb of pads. Every pad touches up to six others, so there are always several ways forward.
// In the on-chain version the Watcher draw is the encrypted part; everything else here is public layout.
export const DIFF = {
  easy: { name: 'Tadpole', rows: 8, cols: 7, holes: .08, watch: .15, patrols: 0, shards: 1, goal: 4, shield: 1, sanct: 2, mystery: 2, beacon: 1, warp: 0, gold: 1, leak: false, jack: .01, note: 'Small marsh, you start with a shield. FROG Mark 1 pays x2, or x4 with the key shard.' },
  normal: { name: 'Hood', rows: 10, cols: 9, holes: .11, watch: .21, patrols: 1, shards: 2, goal: 8, shield: 0, sanct: 3, mystery: 3, beacon: 1, warp: 1, gold: 1, leak: true, jack: .02, note: 'Wider marsh, 1 patrol drone. FROG Mark 1 pays x4, up to x8 with both key shards.' },
  hard: { name: 'Cypherpunk', rows: 12, cols: 9, holes: .13, watch: .27, patrols: 2, shards: 3, goal: 16, shield: 0, sanct: 3, mystery: 4, beacon: 2, warp: 1, gold: 2, leak: true, jack: .04, note: 'Deep marsh, 2 patrol drones, more Watchers. FROG Mark 1 pays x8, up to x16 with all 3 key shards.' },
};
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const ek = (a, b) => a < b ? a + '|' + b : b + '|' + a;

export function genBoard(seed, D) {
  for (let attempt = 0; attempt < 400; attempt++) { const b = tryBoard(seed + attempt * 7919, D); if (b) return b; }
  throw new Error('no marsh found');
}
function tryBoard(seed, D) {
  const R = rng(seed), ROWS = D.rows, COLS = D.cols, MID = (COLS - 1) / 2;
  const valid = (r, c) => r >= 0 && r < ROWS && c >= 0 && c < COLS - (r % 2 ? 1 : 0);
  const adj = k => { const [r, c] = k.split(',').map(Number); const o = r % 2 ? [[0, -1], [0, 1], [-1, 0], [-1, 1], [1, 0], [1, 1]] : [[0, -1], [0, 1], [-1, -1], [-1, 0], [1, -1], [1, 0]]; return o.map(([dr, dc]) => [r + dr, c + dc]).filter(([rr, cc]) => valid(rr, cc)).map(([rr, cc]) => rr + ',' + cc); };
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1));[a[i], a[j]] = [a[j], a[i]]; } return a; };
  const rowOf = k => +k.split(',')[0], colOf = k => +k.split(',')[1];
  const all = []; for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (valid(r, c)) all.push(r + ',' + c);
  const goals = [MID - 1, MID, MID + 1].filter(c => valid(ROWS - 1, c)).map(c => (ROWS - 1) + ',' + c);
  // 1. a few mangrove islands break up the honeycomb, never cutting it in two
  const alive = new Set(all), holes = new Set(); const want = Math.round(all.length * D.holes);
  const root = '0,' + MID;
  const connected = () => { const seen = new Set([root]), q = [root]; while (q.length) adj(q.pop()).forEach(n => { if (alive.has(n) && !seen.has(n)) { seen.add(n); q.push(n); } }); return seen.size === alive.size; };
  for (const k of shuffle(all.slice())) { if (holes.size >= want) break; const r = rowOf(k); if (r === 0 || r === ROWS - 1) continue; alive.delete(k); if (connected()) holes.add(k); else alive.add(k); }
  const starts = [...alive].filter(k => rowOf(k) === 0);
  const edges = new Set(); alive.forEach(k => adj(k).forEach(n => { if (alive.has(n) && k < n) edges.add(ek(k, n)); }));
  const links = {}; alive.forEach(k => links[k] = []); edges.forEach(e => { const [a, b] = e.split('|'); links[a].push(b); links[b].push(a); });
  // 2. Watchers. The shore row is always safe: like a first click, your first hop never kills you.
  const watch = new Set(); const safeZone = new Set([...starts, ...goals]);
  alive.forEach(k => { if (!safeZone.has(k) && R() < D.watch) watch.add(k); });
  const dist = {}; const q = []; starts.forEach(k => { dist[k] = 0; q.push(k); });
  while (q.length) { const k = q.shift(); links[k].forEach(n => { if (!(n in dist) && !watch.has(n)) { dist[n] = dist[k] + 1; q.push(n); } }); }
  if (!goals.some(g => g in dist)) return null;
  const par = Math.min(...goals.filter(g => g in dist).map(g => dist[g]));
  const SR = Object.keys(dist).filter(k => rowOf(k) > 0 && !goals.includes(k)); if (SR.length < (D.shards + D.sanct + D.mystery + D.beacon + 8)) return null;
  const used = new Set([...starts, ...goals]), special = {};
  const take = (cands, type) => { const c = cands.filter(k => !used.has(k)); if (!c.length) return null; const k = c[Math.floor(R() * Math.min(c.length, 3))]; used.add(k); if (type) special[k] = type; return k; };
  // key shards sit out on the flanks, spread over the depth of the marsh
  for (let i = 0; i < D.shards; i++) { const lo = 1 + (ROWS - 2) * i / D.shards, hi = 1 + (ROWS - 2) * (i + 1) / D.shards; const side = (i + (R() < .5 ? 0 : 1)) % 2 ? 1 : -1;
    const band = SR.filter(k => rowOf(k) >= lo && rowOf(k) < hi).sort((a, b) => side * (colOf(b) - colOf(a)));
    if (!take(band, 'shard') && !take(shuffle(SR.slice()), 'shard')) return null; }
  for (let i = 0; i < D.sanct; i++) { const target = 1.5 + (ROWS - 3) * (i + .5) / D.sanct; if (!take(shuffle(SR.slice()).sort((a, b) => Math.abs(rowOf(a) - target) - Math.abs(rowOf(b) - target)), 'sanct')) return null; }
  for (let i = 0; i < D.beacon; i++) take(shuffle(SR.filter(k => rowOf(k) >= 2 && rowOf(k) <= ROWS * .7)), 'beacon');
  // a data tunnel only jumps two pads: enough to slip past one Watcher, never to skip the marsh
  const warp = {}; if (D.warp) { const a = take(shuffle(SR.filter(k => rowOf(k) >= 1 && rowOf(k) <= ROWS - 3))); const two = a ? [...new Set(links[a].flatMap(n => links[n]))].filter(k => k !== a && !links[a].includes(k) && SR.includes(k) && rowOf(k) >= rowOf(a)) : []; const b = a && take(shuffle(two)); if (a && b) { special[a] = special[b] = 'warp'; warp[a] = b; warp[b] = a; } else if (a) used.delete(a); }
  for (let i = 0; i < D.mystery; i++) take(shuffle(SR.slice()), 'mystery');
  const swarm = {}; for (let i = 0; i < D.gold; i++) { const k = take(shuffle(SR.filter(k => rowOf(k) >= ROWS * .4 && links[k].some(n => watch.has(n))))) || take(shuffle(SR.slice())); if (k) swarm[k] = 'gold'; }
  alive.forEach(k => { if (!used.has(k) && rowOf(k) > 0 && R() < .12) swarm[k] = 'swarm'; });
  const patrols = [], taken = new Set();
  for (let i = 0; i < D.patrols; i++) {
    for (let tries = 0; tries < 60; tries++) {
      const pool = SR.filter(k => !special[k] && !taken.has(k) && rowOf(k) >= 2); if (!pool.length) break;
      const path = [pool[Math.floor(R() * pool.length)]]; const L = 3 + Math.floor(R() * 3);
      while (path.length < L) { const opts = links[path[path.length - 1]].filter(n => !watch.has(n) && !special[n] && !path.includes(n) && !taken.has(n) && !safeZone.has(n)); if (!opts.length) break; path.push(opts[Math.floor(R() * opts.length)]); }
      if (path.length >= 3) { path.forEach(k => { taken.add(k); delete swarm[k]; }); patrols.push(path); break; }
    }
  }
  return { cells: [...alive], holes: [...holes], edges: [...edges], watch, special, warp, swarm, patrols, walls: [], starts, goals, par, dist, seed };
}

// A live marsh. Its shape is fixed by the contract (same honeycomb as the practice marshes, no holes), and the
// sanctuaries and key shards come from the seal transaction. Nothing here knows where the Watchers are: that only
// exists as ciphertext until the run ends.
export const LIVE_NOTE = {
  easy: 'Small marsh, 1 pad in 8 is watched, you start with a shield. FROG Mark 1 pays x2, or x4 with the key shard.',
  normal: 'Wider marsh, 3 pads in 16 are watched, no shield at the start. FROG Mark 1 pays x4, up to x8 with both key shards.',
  hard: 'Deep marsh, 1 pad in 4 is watched, no shield at the start. FROG Mark 1 pays x8, up to x16 with all 3 key shards.',
};
export function chainBoard(D, layout) {
  const ROWS = D.rows, COLS = D.cols, MID = Math.floor((COLS - 1) / 2), key = p => Math.floor(p / COLS) + ',' + (p % COLS);
  const valid = (r, c) => r >= 0 && r < ROWS && c >= 0 && c < COLS - (r % 2 ? 1 : 0);
  const adj = (r, c) => (r % 2 ? [[0, -1], [0, 1], [-1, 0], [-1, 1], [1, 0], [1, 1]] : [[0, -1], [0, 1], [-1, -1], [-1, 0], [1, -1], [1, 0]]).map(([dr, dc]) => [r + dr, c + dc]).filter(([rr, cc]) => valid(rr, cc)).map(([rr, cc]) => rr + ',' + cc);
  const cells = [], edges = new Set();
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (valid(r, c)) { const k = r + ',' + c; cells.push(k); adj(r, c).forEach(n => edges.add(ek(k, n))); }
  const special = {}; if (layout) { layout.sanct.forEach(p => special[key(p)] = 'sanct'); layout.shard.forEach(p => special[key(p)] = 'shard'); }
  return { cells, holes: [], edges: [...edges], watch: new Set(), special, warp: {}, swarm: {}, patrols: [], walls: [], starts: cells.filter(k => k.startsWith('0,')), goals: [MID - 1, MID, MID + 1].filter(c => valid(ROWS - 1, c)).map(c => (ROWS - 1) + ',' + c), par: ROWS, dist: {}, seed: 0 };
}
