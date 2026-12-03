/**
 * Plays one full round of Hood Up against a deployed contract, with real encryption and real decryption:
 * seal a stake, hop pad by pad, bank or plug in, then publish the marsh and verify the run onchain.
 *
 *   HOODUP=0x... npx hardhat run scripts/sepolia/play.ts --network sepolia
 *
 * If the wallet already has a run in progress, the script resumes it.
 * Dry run without Sepolia: `npx hardhat node` in one terminal, then run this with --network localhost (no HOODUP).
 */
import { ethers, fhevm, network } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";

const MODES = [
  { name: "Tadpole", cols: 7, rows: 8 },
  { name: "Hood", cols: 9, rows: 10 },
  { name: "Cypherpunk", cols: 9, rows: 12 },
];
const MODE = Number(process.env.MODE ?? 0); // 0 Tadpole, 1 Hood, 2 Cypherpunk
const STATUS = ["None", "Active", "Pending", "Busted", "Banked", "Arrived"];
const STAKE = Number(process.env.STAKE ?? 50);

let COLS = MODES[MODE].cols;
let ROWS = MODES[MODE].rows;
const exists = (r: number, c: number) => r >= 0 && c >= 0 && r < ROWS && c < COLS - (r % 2);
const allPads = () => {
  const out: number[] = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (exists(r, c)) out.push(r * COLS + c);
  return out;
};
const goalPads = () => {
  const mid = Math.floor((COLS - 1) / 2);
  return [mid - 1, mid, mid + 1].filter((c) => exists(ROWS - 1, c)).map((c) => (ROWS - 1) * COLS + c);
};
function neighbors(pad: number): number[] {
  const r = Math.floor(pad / COLS);
  const c = pad % COLS;
  const s = r % 2 === 1 ? 0 : -1;
  return [
    [r, c - 1],
    [r, c + 1],
    [r - 1, c + s],
    [r - 1, c + s + 1],
    [r + 1, c + s],
    [r + 1, c + s + 1],
  ]
    .filter(([rr, cc]) => exists(rr, cc))
    .map(([rr, cc]) => rr * COLS + cc);
}
const has = (x: bigint, p: number) => ((x >> BigInt(p)) & 1n) === 1n;

const t0 = Date.now();
const log = (msg: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s] ${msg}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function timed<T>(label: string, fn: () => Promise<T>): Promise<T> {
  const start = Date.now();
  const out = await fn();
  log(`${label} (${((Date.now() - start) / 1000).toFixed(1)}s)`);
  return out;
}

/** Public RPCs are load balanced, so a read right after a transaction can be stale. Poll until it catches up. */
async function until<T>(what: string, read: () => Promise<T>, ok: (v: T) => boolean): Promise<T> {
  for (let i = 0; i < 60; i++) {
    const v = await read().catch(() => undefined);
    if (v !== undefined && ok(v)) return v;
    await sleep(2000);
  }
  throw new Error(`Timed out waiting for: ${what}`);
}

/** The relayer can also lag behind the chain. Retry a decryption a few times before giving up. */
async function retry<T>(fn: () => Promise<T>): Promise<T> {
  let last: unknown;
  for (let i = 0; i < 8; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      await sleep(4000);
    }
  }
  throw last;
}

async function main() {
  await fhevm.initializeCLIApi();
  const [player] = await ethers.getSigners();
  let address = process.env.HOODUP;
  if (!address) {
    if (network.name === "sepolia") throw new Error("Set HOODUP=<contract address>");
    address = await (await (await ethers.getContractFactory("HoodUp")).deploy()).getAddress();
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const game: any = await ethers.getContractAt("HoodUp", address);
  log(`network ${network.name}, contract ${address}, player ${player.address}`);
  let gas = 0n;
  // A send can also hit a node that has not seen the previous transaction yet: its gas estimate then reverts.
  // Retry a few times before treating the revert as real.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const send = async (label: string, tx: () => Promise<any>) => {
    const receipt = await timed(label, async () => {
      for (let i = 0; ; i++) {
        try {
          return await (await tx()).wait();
        } catch (e) {
          if (i >= 7 || !String(e).includes("revert")) throw e;
          await sleep(4000);
        }
      }
    });
    gas += receipt?.gasUsed ?? 0n;
    return receipt;
  };

  let runId: bigint = await game.activeRun(player.address);
  if (runId !== 0n) {
    log(`resuming run #${runId}`);
  } else {
    if ((await game.profileOf(player.address)).name === "") {
      await send("register a ladder name", () => game.register("frog_" + player.address.slice(2, 8), "", ethers.ZeroAddress));
    }
    log(`runs left today: ${await game.gamesLeft(player.address)}`);
    const enc = await timed("encrypt stake", () =>
      fhevm.createEncryptedInput(address!, player.address).add64(STAKE).encrypt(),
    );
    const receipt = await send(
      `seal ${STAKE} mosquitos: ${MODES[MODE].name} marsh encrypted onchain`,
      () => game.seal(MODE, enc.handles[0], enc.inputProof),
    );
    for (const l of receipt.logs) {
      const parsed = game.interface.parseLog(l);
      if (parsed?.name === "Sealed") runId = parsed.args.runId;
    }
    if (runId === 0n) throw new Error("No Sealed event in the receipt");
    log(`run #${runId}`);
  }

  const active = (s: bigint) => Number(s) === 1;
  let run = await until("run visible", () => game.getRun(runId), (r) => Number(r.status) !== 0);
  const counts = new Map<number, number>();
  const dead = new Set<number>();
  COLS = MODES[Number(run.mode)].cols;
  ROWS = MODES[Number(run.mode)].rows;
  const free = run.sanctMask | run.shardMask;
  log(`${MODES[Number(run.mode)].name}: sanctuaries on pads ${allPads().filter((p) => has(run.sanctMask, p))}, key shards on ${allPads().filter((p) => has(run.shardMask, p))}`);
  const sync = () => {
    for (const p of allPads()) {
      const shown = p < 64 ? run.counts0 >> BigInt(3 * p) : run.counts1 >> BigInt(3 * (p - 64));
      if (has(run.openedMask, p)) counts.set(p, Number(shown & 7n));
      if (has(run.knownWatchers, p)) dead.add(p);
    }
  };

  const deliver = async () => {
    const pad = Number(run.pendingPad);
    const res = await timed("  public decryption of the result", () =>
      retry(() => fhevm.publicDecrypt([run.pendingHandle])),
    );
    await send("  resolve with KMS proof", () =>
      game.resolve(runId, res.abiEncodedClearValues, res.decryptionProof),
    );
    run = await until("hop resolved", () => game.getRun(runId), (r) => Number(r.status) !== 2);
    const value = Number(Object.values(res.clearValues)[0]);
    log(value & 1 ? `  WATCHER on pad ${pad}` : `  safe, ${value >> 1} Watcher(s) touching it`);
  };

  if (Number(run.status) === 2) {
    log(`pad ${run.pendingPad} is waiting for its result`);
    await deliver();
  }

  for (let step = 0; step < 60 && active(run.status); step++) {
    sync();
    if (goalPads().some((g) => counts.has(g))) {
      await send("plug into FROG Mark 1", () => game.plugIn());
      run = await until("run ended", () => game.getRun(runId), (r) => Number(r.status) > 2);
      break;
    }
    const frontier: number[] = [];
    for (const p of allPads()) {
      const touches = p < COLS || neighbors(p).some((n) => counts.has(n));
      if (touches && !counts.has(p) && !dead.has(p)) frontier.push(p);
    }
    const risk = (p: number) => {
      const known = neighbors(p).filter((n) => counts.has(n));
      if (goalPads().includes(p) || has(free, p)) return 0;
      if (p < COLS) return counts.size === 0 ? 0 : 1.5;
      if (known.some((n) => counts.get(n) === 0)) return 0;
      return known.length ? Math.min(...known.map((n) => counts.get(n)!)) : 9;
    };
    const dist = (p: number) => ROWS - 1 - Math.floor(p / COLS) + Math.abs((p % COLS) - COLS / 2) * 0.3;
    frontier.sort((a, b) => risk(a) - risk(b) || dist(a) - dist(b));
    const pad = frontier[0];

    await send(`hop to pad ${pad} (row ${Math.floor(pad / COLS)}, col ${pad % COLS})`, () => game.hop(pad));
    run = await until(
      "hop visible",
      () => game.getRun(runId),
      (r) => Number(r.status) === 2 && Number(r.pendingPad) === pad && r.pendingHandle !== ethers.ZeroHash,
    );
    await deliver();
  }

  sync();
  log(`run ended: ${STATUS[Number(run.status)]}, ${run.opened} pads opened, ${run.shards} key shard(s), shield ${run.shield ? "up" : "down"}`);

  let mask: bigint;
  if (run.marshPublished) {
    mask = run.marshClear;
  } else {
    const marsh = await timed("public decryption of the whole marsh", () =>
      retry(() => fhevm.publicDecrypt([run.marshHandle])),
    );
    await send(
      "publish marsh with KMS proof",
      () => game.publishMarsh(runId, marsh.abiEncodedClearValues, marsh.decryptionProof),
    );
    await until("marsh published", () => game.getRun(runId), (r) => r.marshPublished);
    mask = BigInt(Object.values(marsh.clearValues)[0] as bigint);
  }
  for (let r = ROWS - 1; r >= 0; r--) {
    let line = r % 2 === 1 ? " " : "";
    for (let c = 0; c < COLS; c++) {
      const p = r * COLS + c;
      line += !exists(r, c) ? "" : has(mask, p) ? "W " : counts.has(p) ? `${counts.get(p)} ` : ". ";
    }
    console.log(`        ${line}`);
  }
  log(`verifyRun(${runId}) = ${await game.verifyRun(runId)}`);

  const balance = await timed("user decryption of the balance", async () =>
    retry(async () =>
      fhevm.userDecryptEuint(FhevmType.euint64, await game.balanceOf(player.address), address!, player),
    ),
  );
  log(`balance: ${balance} mosquitos (only this wallet can read it)`);
  log(`total gas used by this script: ${gas}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
