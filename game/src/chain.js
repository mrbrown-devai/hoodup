// Onchain mode: talks to the HoodUp contract on Sepolia through ethers and Zama's relayer SDK.
// The player needs no wallet: the browser keeps a player key, and the game's own wallet sends it gas money
// through /api/fuel. Every transaction, encryption and decryption then happens without a single popup.
// RealChain is the only backend in a production build. MockChain is a stand-in for interface tests and exists
// only in development builds (__DEV__), where ?mockchain=1, ?c= and ?rpc= are also honoured.
import { ethers } from 'ethers';
import ABI from './abi.json';

const Q = new URLSearchParams(__DEV__ ? location.search : '');
export const CFG = {
  address: Q.get('c') || '0x0000000000000000000000000000000000000000',
  rpc: Q.get('rpc') || 'https://ethereum-sepolia-rpc.publicnode.com',
  sdk: '/sdk/',                                   // Zama relayer SDK 0.4.1 and its WASM, served from our own origin
  explorer: 'https://sepolia.etherscan.io',
  maxFeeGwei: 60n,                                // never pay more than this per gas, whatever the RPC says
};
// The three marshes, mirrored from the contract (HoodUp.mode). Odd rows hold one pad less.
export const MODES = [
  { key: 'easy', cols: 7, rows: 8, density: 1 / 8, shield: true, shards: 1, sancts: 2, step: 10, cap: 180, goal: 400 },
  { key: 'normal', cols: 9, rows: 10, density: 3 / 16, shield: false, shards: 2, sancts: 3, step: 20, cap: 360, goal: 800 },
  { key: 'hard', cols: 9, rows: 12, density: 1 / 4, shield: false, shards: 3, sancts: 3, step: 40, cap: 720, goal: 1600 },
];
export const modeIndex = key => MODES.findIndex(m => m.key === key);
const exists = (m, r, c) => r >= 0 && c >= 0 && r < m.rows && c < m.cols - (r % 2);
export const allPads = mi => { const m = MODES[mi], out = []; for (let r = 0; r < m.rows; r++) for (let c = 0; c < m.cols; c++) if (exists(m, r, c)) out.push(r * m.cols + c); return out; };
export const goalPads = mi => { const m = MODES[mi], mid = Math.floor((m.cols - 1) / 2); return [mid - 1, mid, mid + 1].filter(c => exists(m, m.rows - 1, c)).map(c => (m.rows - 1) * m.cols + c); };
/** Banking pays for risk taken: `risked` counts opened pads that could have held a Watcher. */
export const bankMult = (mi, risked) => Math.min(MODES[mi].cap, 100 + MODES[mi].step * risked);
export const goalMult = (mi, shards) => Math.floor(MODES[mi].goal * (MODES[mi].shards + Math.min(shards, MODES[mi].shards)) / (2 * MODES[mi].shards));
export function neighbors(mi, pad) {
  const m = MODES[mi], r = Math.floor(pad / m.cols), c = pad % m.cols, s = r % 2 === 1 ? 0 : -1;
  return [[r, c - 1], [r, c + 1], [r - 1, c + s], [r - 1, c + s + 1], [r + 1, c + s], [r + 1, c + s + 1]].filter(([rr, cc]) => exists(m, rr, cc)).map(([rr, cc]) => rr * m.cols + cc);
}
const bits = x => { const out = []; for (let p = 0; p < 128; p++) if ((x >> BigInt(p)) & 1n) out.push(p); return out; };
/**
 * Recheck a finished run against the revealed marsh, in the browser: every number shown, every pad opened as safe,
 * every Watcher that was exposed, and the pads that must never hold one.
 */
export function recheck(mi, mask, opened, exposed, free) {
  const bit = p => ((mask >> BigInt(p)) & 1n) === 1n;
  const rows = opened.map(o => ({ pad: o.pad, shown: o.count, real: neighbors(mi, o.pad).filter(bit).length, safe: !bit(o.pad) }));
  const m = MODES[mi], shore = allPads(mi).filter(p => Math.floor(p / m.cols) === 0);
  const numbers = rows.every(r => r.safe && r.shown === r.real);
  const watchers = (exposed || []).every(bit);
  const safeZone = [...shore, ...goalPads(mi), ...(free || [])].every(p => !bit(p)) && bits(mask).every(p => allPads(mi).includes(p));
  return { rows, numbers, watchers, safeZone, ok: numbers && watchers && safeZone, count: bits(mask).length, list: bits(mask) };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const HASH = /^0x[0-9a-fA-F]{64}$/;
// Fixed gas limits: sends are queued back to back, so a later one cannot be estimated against a state that the
// earlier one has not reached yet. They are deliberately generous: unused gas is not charged, and a limit that is
// too tight on the live network would fail a move. Measured on the FHEVM mock: seal 740k, hop 430k.
const RUN_GAS = 8000000n;   // rough gas for one whole run: a seal, about ten hops with their proofs, and a bank
// Generous on purpose: Sepolia has repriced state creation, and unused gas is not charged.
const GAS = { lesson: 1000000n, register: 3000000n, shareBonus: 1500000n, seal: 12000000n, hop: 6000000n, resolve: 4000000n, bank: 6000000n, plugIn: 6000000n, publishMarsh: 4000000n, forfeit: 4000000n };

class Base {
  constructor() { this.account = null; this.session = null; this.runId = 0n; this.stage = null; this.onStage = () => { }; this.txs = []; }
  _stage(s, extra) { this.stage = s; this.onStage(s, extra); }
  short(a) { return a ? a.slice(0, 6) + '…' + a.slice(-4) : ''; }
}

export class RealChain extends Base {
  constructor() { super(); this.kind = 'sepolia'; this.nonce = null; this.queue = Promise.resolve(); this.resolving = Promise.resolve(); this.lastProof = null; this.permit = null; this.otherTab = false; }
  get ready() { return /^0x[0-9a-fA-F]{40}$/.test(CFG.address) && !/^0x0+$/.test(CFG.address); }

  /** Where is the contract? Only the host says, at /api/config. */
  async init() {
    if (!this.ready) { try { const r = await fetch('/api/config'); if (r.ok) { const j = await r.json(); if (typeof j.address === 'string') CFG.address = j.address; if (typeof j.rpc === 'string' && /^https:\/\//.test(j.rpc) && !Q.get('rpc')) CFG.rpc = j.rpc; } } catch (e) { } }
    // One tab at a time: two tabs with one key would fight over transaction order.
    try { if (navigator.locks) navigator.locks.request('hoodup-tab', { ifAvailable: true }, lock => { if (!lock) { this.otherTab = true; return; } return new Promise(() => { }); }); } catch (e) { }
    return this.ready;
  }

  /** No wallet to connect: the player key lives in this browser. Fails loudly if the browser cannot keep it. */
  async connect() {
    if (this.otherTab) throw new Error('Hood Up is already open in another tab. Close it and reload this one.');
    this.rpc = new ethers.JsonRpcProvider(CFG.rpc, 11155111, { staticNetwork: true });
    let pk = null;
    try {
      pk = localStorage.getItem('hoodup-player');
      if (!pk || !HASH.test(pk)) { localStorage.setItem('hoodup-player', ethers.Wallet.createRandom().privateKey); pk = localStorage.getItem('hoodup-player'); }
    } catch (e) { pk = null; }
    if (!pk || !HASH.test(pk)) throw new Error('This browser will not keep your frog (storage is blocked or private mode is on). Open the game in a normal window.');
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { }
    this.session = new ethers.Wallet(pk, this.rpc);
    this.account = this.session.address;
    this.read = new ethers.Contract(CFG.address, ABI, this.rpc);
    this.game = new ethers.Contract(CFG.address, ABI, this.session);
    return this.account;
  }
  /** The player key, for a backup. Whoever holds it plays as this frog. */
  exportKey() { return this.session ? this.session.privateKey : null; }
  /** Replace the player key with a backed-up one. The page must reload afterwards. */
  importKey(pk) {
    pk = String(pk || '').trim(); if (!HASH.test(pk)) throw new Error('That is not a frog key.');
    new ethers.Wallet(pk); localStorage.setItem('hoodup-player', pk);
    if (localStorage.getItem('hoodup-player') !== pk) throw new Error('This browser did not keep the key.');
  }

  async _fees() {
    const fee = await this.rpc.getFeeData();
    const cap = CFG.maxFeeGwei * 1000000000n;
    let tip = fee.maxPriorityFeePerGas ?? 1000000000n; if (tip > 1000000000n) tip = 1000000000n;
    const base = fee.gasPrice ?? fee.maxFeePerGas ?? 2000000000n;
    let max = base * 2n + tip; if (max > cap) max = cap;
    return { tip, max };
  }
  /** Does the player key hold enough to send a seal? Nodes ask for gas limit x max fee up front. */
  /** What the next run costs on top of gas: nothing for the first run, then the contract's price. */
  async runCost() {
    const [price, p] = await Promise.all([this.read.runPrice(), this.read.profileOf(this.account)]);
    return p.runs >= 1n && p.bonusGames === 0n ? price : 0n;   // a free game earned by inviting covers the price
  }
  async sessionState() {
    const [bal, f, cost] = await Promise.all([this.rpc.getBalance(this.account), this._fees(), this.runCost()]);
    const need = (GAS.seal + GAS.hop) * f.max + cost;
    return { fuel: ethers.formatEther(bal), enough: bal >= need, need: ethers.formatEther(need) };
  }
  /** The frog's gas tank: what it holds, what a game costs now, and how many games that buys. */
  async tank() {
    const [bal, f, price] = await Promise.all([this.rpc.getBalance(this.account), this._fees(), this.read.runPrice()]);
    const need = (GAS.seal + GAS.hop) * f.max + price;      // what must be there before a paid run can be sealed
    const perGame = RUN_GAS * f.max / 2n + price;           // the price of a run plus its gas, at about the going rate
    const games = bal < need ? 0 : Number((bal - need) / (perGame > 0n ? perGame : 1n)) + 1;
    const suggest = perGame * 10n + (GAS.seal + GAS.hop) * f.max;   // ten runs
    return { address: this.account, balance: ethers.formatEther(bal), price: ethers.formatEther(price), perGame: ethers.formatEther(perGame), games, suggest: ethers.formatEther(suggest) };
  }
  /** Ask the game's wallet for gas money. The first game is on the house; after that the player tops up the frog. */
  async startSession() {
    this._stage('fuel');
    try {
      const r = await fetch('/api/fuel', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: this.account }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { const err = new Error(typeof j.error === 'string' ? j.error.slice(0, 140) : 'The game wallet could not fuel this session.'); err.topup = j.topup === true; throw err; }
      if (typeof j.hash === 'string') this._note('gas from the game wallet', j.hash);
      for (let i = 0; i < 30; i++) { const s = await this.sessionState().catch(() => null); if (s && s.enough) return s; await sleep(2000); }
      throw new Error('The gas money has not arrived yet. Try again in a moment.');
    } finally { this._stage(null); }
  }

  async _fhe() {
    if (this.inst) return this.inst;
    if (!window.relayerSDK) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = CFG.sdk + 'relayer-sdk-js.umd.js'; s.onload = ok; s.onerror = () => no(new Error('Could not load the Zama relayer SDK.')); document.head.appendChild(s); });
    const sdk = window.relayerSDK;
    await sdk.initSDK({ tfheParams: CFG.sdk + 'tfhe_bg.wasm', kmsParams: CFG.sdk + 'kms_lib_bg.wasm' });
    this.inst = await sdk.createInstance({ ...sdk.SepoliaConfig, network: CFG.rpc });
    return this.inst;
  }
  _note(label, hash) { if (HASH.test(hash)) this.txs.push({ label, hash, url: CFG.explorer + '/tx/' + hash }); }

  /**
   * Send from the player key. Sends are strictly serialised: each one takes the next nonce and is broadcast before
   * the following one starts, so a hop can be queued right behind the proof of the previous hop.
   */
  _send(fn, args, label, value) {
    const run = this.queue.then(() => this._sendNow(fn, args, label, value));
    this.queue = run.catch(() => { });
    return run;
  }
  async _sendNow(fn, args, label, value) {
    if (this.nonce === null) this.nonce = await this.rpc.getTransactionCount(this.account, 'pending');
    const f = await this._fees();
    const nonce = this.nonce;
    try {
      const tx = await this.game[fn](...args, { nonce, gasLimit: GAS[fn], maxFeePerGas: f.max, maxPriorityFeePerGas: f.tip, ...(value ? { value } : {}) });
      this.nonce = nonce + 1; this._note(label || fn, tx.hash);
      return tx;
    } catch (e) { this.nonce = null; throw e; }
  }
  async _mined(tx, what) {
    let r;
    try { r = await tx.wait(1, 180000); } catch (e) { this.nonce = null; throw new Error(what + ' was not confirmed in time. Reload the page to resume.'); }
    if (!r || r.status !== 1) { this.nonce = null; throw new Error(what + ' failed onchain.'); }
    return r;
  }
  _event(receipt, name) {
    for (const l of receipt.logs) { try { const p = this.game.interface.parseLog(l); if (p && p.name === name) return p.args; } catch (e) { } }
    throw new Error('Missing ' + name + ' event.');
  }
  /** Public decryption with KMS signatures, checked by the SDK. The relayer can lag a little behind the chain. */
  async _public(handle, second) {
    if (!handle || !HASH.test(handle) || /^0x0+$/.test(handle)) throw new Error('Nothing to decrypt yet.');
    const inst = await this._fhe();
    for (let i = 0; ; i++) {
      try { const res = await inst.publicDecrypt(second ? [handle, second] : [handle]); return { res, value: BigInt(Object.values(res.clearValues)[0]) }; }
      catch (e) { if (i >= 20) throw e; await sleep(2000 + i * 300); }
    }
  }

  /** The public face of the player: ladder name, X handle, public stats and runs left today. */
  async profile() {
    const [p, left, price] = await Promise.all([this.read.profileOf(this.account), this.read.gamesLeft(this.account), this.read.runPrice()]);
    return { free: Number(p.bonusGames), price: ethers.formatEther(price), name: p.name, handle: p.handle, runs: Number(p.runs), arrivals: Number(p.arrivals), xp: Number(p.xp), staked: Number(p.staked), banked: Number(p.banked), left: Number(left), shared: p.shared && Number(p.day) === Math.floor(Date.now() / 86400000) };
  }
  /** Choose a ladder name. `refName` is the name of the player who shared the invite link, if any. */
  async register(name, handle, refName) {
    let ref = ethers.ZeroAddress;
    if (refName) { try { ref = await this.read.ownerOfName(refName); } catch (e) { } }
    if (ref.toLowerCase() === this.account.toLowerCase()) ref = ethers.ZeroAddress;
    this._stage('tx');
    try { await this._mined(await this._send('register', [name, handle, ref], 'register ladder name'), 'Registering'); }
    catch (e) { const taken = await this.read.ownerOfName(name).catch(() => ethers.ZeroAddress); if (taken !== ethers.ZeroAddress && taken.toLowerCase() !== this.account.toLowerCase()) throw new Error('That name is taken. Pick another one.'); throw e; }
    finally { this._stage(null); }
  }
  /** Sharing a result earns one free run, once a day. */
  async share() { await this._mined(await this._send('shareBonus', [], 'share bonus'), 'Share bonus'); }
  /** The public Season 1 ladder, best Pond XP first. Reads every page, however many players there are. */
  async ladder() {
    const n = Number(await this.read.playerCount()), rows = [];
    for (let i = 0; i < n && i < 20000; i += 200) rows.push(...await this.read.ladder(i, 200));
    return rows.map(e => ({ player: e.player, name: e.name, handle: e.handle, runs: Number(e.runs), arrivals: Number(e.arrivals), xp: Number(e.xp), net: Number(e.banked) - Number(e.staked) })).filter(e => e.runs > 0).sort((a, b) => b.net - a.net || b.arrivals - a.arrivals || b.xp - a.xp);
  }

  /** A right answer at a sanctuary: 50 Pond XP, recorded in the background so the game does not wait. */
  lesson(right) { if (this.runId) this._send('lesson', [this.runId, right], 'sanctuary answer').catch(() => { }); }

  /** Pick a marsh and seal: the stake is encrypted here, the Watchers are drawn onchain. */
  async seal(stake, mi) {
    this.txs = this.txs.filter(t => t.label.startsWith('gas'));
    try {
      this._stage('encrypt');
      const inst = await this._fhe();
      const enc = await inst.createEncryptedInput(CFG.address, this.account).add64(BigInt(stake)).encrypt();
      this._stage('tx');
      const cost = await this.runCost();
      const receipt = await this._mined(await this._send('seal', [mi, enc.handles[0], enc.inputProof], 'seal stake, encrypt marsh', cost), 'Sealing');
      const ev = this._event(receipt, 'Sealed'); this.runId = ev.runId; this.mode = mi; this.marshHandle = null; this.lastProof = null; this.resolving = Promise.resolve();
      try { localStorage.setItem('hoodup-stake-' + this.runId, String(stake)); } catch (e) { }
      return { runId: this.runId, sanct: bits(ev.sanctMask), shard: bits(ev.shardMask) };
    } finally { this._stage(null); }
  }

  /**
   * If the proof of the previous hop did not land, the contract is still waiting for it and every next move would
   * revert. Deliver it again. Returns true when something was repaired.
   */
  async _repair() {
    await this.resolving.catch(() => { });
    const r = await this.read.getRun(this.runId).catch(() => null);
    if (!r || Number(r.status) !== 2) return false;
    let proof = this.lastProof && this.lastProof.handle === r.pendingHandle ? this.lastProof.res : null;
    if (!proof) proof = (await this._public(r.pendingHandle)).res;
    await this._mined(await this._send('resolve', [this.runId, proof.abiEncodedClearValues, proof.decryptionProof], 'deliver KMS proof again'), 'Delivering the proof');
    return true;
  }
  async _move(fn, args, label) {
    try { return await this._mined(await this._send(fn, args, label), label); }
    catch (e) { await sleep(2500); if (!(await this._repair().catch(() => false))) { const r = await this.read.getRun(this.runId).catch(() => null); if (!r || Number(r.status) !== 1) throw e; } return this._mined(await this._send(fn, args, label), label); }
  }

  /** Hop: one transaction, then the public decryption of the small result. The proof is delivered in the background. */
  async hop(pad) {
    try {
      this._stage('tx');
      const receipt = await this._move('hop', [pad], 'hop to pad ' + pad);
      return await this._finish(this._event(receipt, 'Hopped').handle);
    } finally { this._stage(null); }
  }
  async _finish(handle) {
    this._stage('decrypt');
    const { res, value } = await this._public(handle);
    const runId = this.runId; this.lastProof = { handle, res };
    this.resolving = this._send('resolve', [runId, res.abiEncodedClearValues, res.decryptionProof], 'deliver KMS proof').then(tx => this._mined(tx, 'Delivering the proof'));
    this.resolving.catch(() => { });
    this._stage(null);
    return { watcher: (value & 1n) === 1n, count: Number(value >> 1n) };
  }
  async _end(fn, label) {
    try {
      this._stage('tx');
      const receipt = await this._move(fn, fn === 'forfeit' ? [this.runId] : [], label);
      this.marshHandle = this._event(receipt, 'Ended').marshHandle;
    } finally { this._stage(null); }
  }
  bank() { return this._end('bank', 'bank'); }
  plugIn() { return this._end('plugIn', 'plug into FROG Mark 1'); }
  /** Give up the run: the stake is lost and the marsh opens. */
  forfeit() { return this._end('forfeit', 'abandon run'); }

  /**
   * After the run: decrypt the whole marsh (the SDK checks the KMS signatures), post it onchain with its proof and
   * ask the contract to recheck the run. Reports only what was actually confirmed.
   */
  async reveal() {
    const runId = this.runId;
    await this.resolving.catch(() => this._repair().catch(() => { }));
    let run = null;
    for (let i = 0; i < 20; i++) { run = await this.read.getRun(runId).catch(() => null); if (run && Number(run.status) > 2) break; run = null; await sleep(2000); }
    if (!run) throw new Error('The run has not ended onchain yet.');
    let value, res = null;
    if (run.marshPublished) value = run.marshClear;
    else { ({ res } = await this._public(run.marshHandle, run.stakeHandle)); value = BigInt(res.clearValues[run.marshHandle] ?? Object.values(res.clearValues)[0]); }   // the marsh and the stake open together
    let onchain = null;
    try {
      if (res) await this._mined(await this._send('publishMarsh', [runId, res.abiEncodedClearValues, res.decryptionProof], 'publish marsh with KMS proof'), 'Publishing the marsh').catch(() => { });
      for (let i = 0; i < 15; i++) {
        const r = await this.read.getRun(runId).catch(() => null);
        if (r && r.marshPublished) { onchain = r.marshClear === value && await this.read.verifyRun(runId); break; }
        await sleep(2000);
      }
    } catch (e) { onchain = null; }
    const opened = bits(run.openedMask).map(p => ({ pad: p, count: Number(((p < 64 ? run.counts0 >> BigInt(3 * p) : run.counts1 >> BigInt(3 * (p - 64)))) & 7n) }));
    return { mask: value, onchain, proven: true, runId, opened, exposed: bits(run.knownWatchers), free: [...bits(run.sanctMask), ...bits(run.shardMask)], txs: this.txs.slice(), contract: CFG.explorer + '/address/' + CFG.address };
  }

  /** The mosquito balance, decrypted for the player only. The player key signs the request itself: no popup. */
  async balance() {
    const handle = await this.read.balanceOf(this.account);
    if (/^0x0+$/.test(handle)) return null;
    const inst = await this._fhe();
    if (!this.permit) {
      const kp = inst.generateKeypair(), start = Math.floor(Date.now() / 1000).toString(), days = '1';
      const eip = inst.createEIP712(kp.publicKey, [CFG.address], start, days);
      const sig = await this.session.signTypedData(eip.domain, { UserDecryptRequestVerification: eip.types.UserDecryptRequestVerification }, eip.message);
      this.permit = { kp, start, days, sig: sig.replace('0x', '') };
    }
    const p = this.permit;
    const res = await inst.userDecrypt([{ handle, contractAddress: CFG.address }], p.kp.privateKey, p.kp.publicKey, p.sig, [CFG.address], this.account, p.start, p.days);
    return Number(BigInt(Object.values(res)[0]));
  }

  /** A run left open by a reload: rebuild what the player already knew. */
  async resume() {
    const runId = await this.read.activeRun(this.account);
    if (runId === 0n) return null;
    this.runId = runId; this.txs = [];
    const r = await this.read.getRun(runId);
    const mi = Number(r.mode); this.mode = mi;
    const opened = bits(r.openedMask).map(p => ({ pad: p, count: Number(((p < 64 ? r.counts0 >> BigInt(3 * p) : r.counts1 >> BigInt(3 * (p - 64)))) & 7n) }));
    let stake = null; try { stake = Number(localStorage.getItem('hoodup-stake-' + runId)) || null; } catch (e) { }
    return { runId, mode: mi, opened, risked: Number(r.risked), watchers: bits(r.knownWatchers), sanct: bits(r.sanctMask), shard: bits(r.shardMask), shards: Number(r.shards), shield: r.shield, stake, pendingPad: Number(r.status) === 2 ? Number(r.pendingPad) : null, pendingHandle: r.pendingHandle };
  }
  finishPending(handle) { return this._finish(handle).finally(() => this._stage(null)); }
}

/** Stand-in chain with the contract's rules and realistic waits. Development builds only: nothing here is encrypted. */
class MockChain extends Base {
  constructor() { super(); this.kind = 'mock'; this.delay = Number(Q.get('delay') || 900); this.bal = 1000; this.ready = true; this.sess = false; }
  async init() { this.prof = { name: Q.get('mockname') || '', handle: '', runs: 0, arrivals: 0, xp: 0, left: 5, shared: false }; this.others = [{ player: '0x1', name: 'GaryTheGlass', handle: 'FrogMark1', runs: 14, arrivals: 6, xp: 412 }, { player: '0x2', name: 'pond_whale', handle: '', runs: 9, arrivals: 2, xp: 188 }, { player: '0x3', name: 'hooded_one', handle: 'zfrog_fan', runs: 3, arrivals: 0, xp: 21 }]; return true; }
  async connect() { await sleep(this.delay / 3); this.account = '0x5e55100000000000000000000000000000005e55'; this.session = { address: this.account }; return this.account; }
  exportKey() { return '0x' + '5e'.repeat(32); }
  importKey() { }
  async sessionState() { return { fuel: this.sess ? '0.03' : '0', enough: this.sess }; }
  async startSession() { this._stage('fuel'); await sleep(this.delay); this.sess = true; this._stage(null); return this.sessionState(); }
  async profile() { return { ...this.prof }; }
  async register(name, handle) { this._stage('tx'); await sleep(this.delay); this._stage(null); if (this.others.some(o => o.name.toLowerCase() === name.toLowerCase())) throw new Error('That name is taken. Pick another one.'); this.prof.name = name; this.prof.handle = handle; }
  async share() { await sleep(this.delay); if (this.prof.shared) throw new Error('already shared'); this.prof.shared = true; this.prof.left += 2; }
  async ladder() { await sleep(this.delay / 2); return [...this.others, ...(this.prof.runs ? [{ player: this.account, ...this.prof }] : [])].map(r => ({ net: r.xp * 10, ...r })).sort((a, b) => b.net - a.net); }
  _risky(pad) { const m = MODES[this.mode]; return Math.floor(pad / m.cols) > 0 && !goalPads(this.mode).includes(pad) && !this.sanct.includes(pad) && !this.shard.includes(pad); }
  _done(status) { const p = this.prof; p.runs++; if (status !== 'bust') p.xp += this.opened.filter(o => this._risky(o.pad)).length * (this.mode + 1); if (status === 'arrived') { p.arrivals++; p.xp += [10, 30, 60][this.mode]; } this.live = false; }
  _tx(label) { const hash = '0x' + Array.from({ length: 64 }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join(''); this.txs.push({ label, hash, url: '#' }); }
  async seal(stake, mi) {
    this.txs = []; this._stage('encrypt'); await sleep(this.delay / 2); this._stage('tx'); await sleep(this.delay);
    const m = MODES[mi]; this.mode = mi; if (this.prof.left <= 0) throw new Error('No runs left today.'); this.prof.left--;
    stake = Math.min(Math.max(stake, 10), 500, this.bal); this.bal -= stake; this.stake = stake; this.opened = []; this.shield = m.shield; this.known = []; this.shards = 0;
    const inner = allPads(mi).filter(p => Math.floor(p / m.cols) > 0 && Math.floor(p / m.cols) < m.rows - 1);
    const pick = n => { const out = []; while (out.length < n) { const p = inner[Math.floor(Math.random() * inner.length)]; if (!out.includes(p) && !(this.sanct || []).includes(p)) out.push(p); } return out; };
    const fix = Q.get('mocklayout'); this.sanct = null;
    if (fix) { const [a, b] = fix.split('|').map(x => x.split(',').map(Number)); this.sanct = a; this.shard = b; } else { this.sanct = pick(m.sancts); this.shard = pick(m.shards); }
    const free = new Set([...goalPads(mi), ...this.sanct, ...this.shard]);
    let k = 0n; const seed = Q.get('mockmask');
    if (seed) k = BigInt(seed); else for (const p of inner.concat(allPads(mi).filter(p => Math.floor(p / m.cols) === m.rows - 1))) if (!free.has(p) && Math.random() < m.density) k |= 1n << BigInt(p);
    this.mask = k; this.runId = (this.runId || 0n) + 1n; this.live = true; this._tx('seal stake, encrypt marsh'); this._stage(null);
    return { runId: this.runId, sanct: this.sanct.slice(), shard: this.shard.slice() };
  }
  async hop(pad) {
    this._stage('tx'); await sleep(this.delay); this._tx('hop to pad ' + pad); this._stage('decrypt'); await sleep(this.delay * .7);
    const bit = p => ((this.mask >> BigInt(p)) & 1n) === 1n;
    const watcher = bit(pad), count = watcher ? 0 : neighbors(this.mode, pad).filter(bit).length;
    if (watcher) { this.known.push(pad); if (this.shield) this.shield = false; else this._done('bust'); }
    else { this.opened.push({ pad, count }); if (this.sanct.includes(pad)) this.shield = true; if (this.shard.includes(pad)) this.shards++; }
    this._tx('deliver KMS proof'); this._stage(null); return { watcher, count };
  }
  lesson() { }
  async bank() { this._stage('tx'); await sleep(this.delay); this.bal += Math.floor(this.stake * bankMult(this.mode, this.opened.filter(o => this._risky(o.pad)).length) / 100); this._done('banked'); this._tx('bank'); this._stage(null); }
  async plugIn() { this._stage('tx'); await sleep(this.delay); this.bal += Math.floor(this.stake * goalMult(this.mode, this.shards) / 100); this._done('arrived'); this._tx('plug into FROG Mark 1'); this._stage(null); }
  async forfeit() { this._stage('tx'); await sleep(this.delay); this._done('bust'); this._tx('abandon run'); this._stage(null); }
  async reveal() { await sleep(this.delay * 1.5); this._tx('publish marsh (simulated)'); return { mask: this.mask, onchain: null, proven: false, runId: this.runId, opened: this.opened.slice(), exposed: this.known.slice(), free: [...this.sanct, ...this.shard], txs: this.txs.slice(), contract: '#' }; }
  async balance() { await sleep(this.delay); return this.bal; }
  async resume() { if (!this.live) return null; return { runId: this.runId, mode: this.mode, opened: this.opened.slice(), risked: this.opened.filter(o => this._risky(o.pad)).length, watchers: this.known.slice(), sanct: this.sanct.slice(), shard: this.shard.slice(), shards: this.shards, shield: this.shield, stake: this.stake, pendingPad: null }; }
}

export const Chain = __DEV__ && Q.get('mockchain') ? new MockChain() : new RealChain();
