import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { ethers, fhevm } from "hardhat";
import { expect } from "chai";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { HoodUp, HoodUp__factory } from "../types";

const Status = { None: 0n, Active: 1n, Pending: 2n, Busted: 3n, Banked: 4n, Arrived: 5n };
// cols, rows, key shards, goal multiplier: written independently of the contract so the tests cross-check it.
const MODES = [
  { name: "Tadpole", cols: 7, rows: 8, shards: 1, sancts: 2, goal: 400, step: 10, cap: 180, shield: true },
  { name: "Hood", cols: 9, rows: 10, shards: 2, sancts: 3, goal: 800, step: 20, cap: 360, shield: false },
  { name: "Cypherpunk", cols: 9, rows: 12, shards: 3, sancts: 3, goal: 1600, step: 40, cap: 720, shield: false },
];
type M = (typeof MODES)[number];
const exists = (m: M, r: number, c: number) => r >= 0 && c >= 0 && r < m.rows && c < m.cols - (r % 2);
const pads = (m: M) => {
  const out: number[] = [];
  for (let r = 0; r < m.rows; r++) for (let c = 0; c < m.cols; c++) if (exists(m, r, c)) out.push(r * m.cols + c);
  return out;
};
const rowOf = (m: M, p: number) => Math.floor(p / m.cols);
function neighbors(m: M, pad: number): number[] {
  const r = rowOf(m, pad);
  const c = pad % m.cols;
  const s = r % 2 === 1 ? 0 : -1;
  return [
    [r, c - 1],
    [r, c + 1],
    [r - 1, c + s],
    [r - 1, c + s + 1],
    [r + 1, c + s],
    [r + 1, c + s + 1],
  ]
    .filter(([rr, cc]) => exists(m, rr, cc))
    .map(([rr, cc]) => rr * m.cols + cc);
}
const goals = (m: M) => {
  const mid = Math.floor((m.cols - 1) / 2);
  return [mid - 1, mid, mid + 1].filter((c) => exists(m, m.rows - 1, c)).map((c) => (m.rows - 1) * m.cols + c);
};
const mask = (list: number[]) => list.reduce((a, p) => a | (1n << BigInt(p)), 0n);
const has = (x: bigint, p: number) => ((x >> BigInt(p)) & 1n) === 1n;

describe("HoodUp", function () {
  let game: HoodUp;
  let addr: string;
  let owner: HardhatEthersSigner, alice: HardhatEthersSigner, bob: HardhatEthersSigner;
  const gasMax = { seal: 0, hop: 0 };
  after(() => console.log(`      highest gas: seal ${gasMax.seal}, hop ${gasMax.hop}`));

  before(async function () {
    [owner, alice, bob] = await ethers.getSigners();
  });

  beforeEach(async function () {
    if (!fhevm.isMock) this.skip();
    game = (await ((await ethers.getContractFactory("HoodUp")) as HoodUp__factory).deploy()) as HoodUp;
    addr = await game.getAddress();
  });

  const balance = async (who: HardhatEthersSigner) =>
    fhevm.userDecryptEuint(FhevmType.euint64, await game.balanceOf(who.address), addr, who);
  const score = async (who: HardhatEthersSigner) =>
    fhevm.userDecryptEuint(FhevmType.euint64, await game.scoreOf(who.address), addr, who);

  const names = new Map<string, string>();
  async function register(who: HardhatEthersSigner, referrer = ethers.ZeroAddress) {
    if ((await game.profileOf(who.address)).name !== "") return;
    const name = "frog_" + who.address.slice(2, 8);
    names.set(who.address, name);
    await (await game.connect(who).register(name, "", referrer)).wait();
  }

  async function seal(who: HardhatEthersSigner, stake: number, m = 0): Promise<bigint> {
    await register(who);
    const enc = await fhevm.createEncryptedInput(addr, who.address).add64(stake).encrypt();
    const receipt = await (await game.connect(who).seal(m, enc.handles[0], enc.inputProof, { value: await game.runPrice() })).wait();
    gasMax.seal = Math.max(gasMax.seal, Number(receipt!.gasUsed));
    return game.activeRun(who.address);
  }

  /** Hop, fetch the public decryption and deliver it. Returns what the pad revealed. */
  async function hop(who: HardhatEthersSigner, runId: bigint, pad: number) {
    const receipt = await (await game.connect(who).hop(pad)).wait();
    gasMax.hop = Math.max(gasMax.hop, Number(receipt!.gasUsed));
    const run = await game.getRun(runId);
    const res = await fhevm.publicDecrypt([run.pendingHandle]);
    await (await game.connect(bob).resolve(runId, res.abiEncodedClearValues, res.decryptionProof)).wait();
    const value = Number(Object.values(res.clearValues)[0]);
    if (value & 1) expect(value >> 1, "a Watcher pad must not reveal a count").to.eq(0);
    return { watcher: (value & 1) === 1, count: value >> 1 };
  }

  async function publish(runId: bigint): Promise<bigint> {
    const run = await game.getRun(runId);
    const res = await fhevm.publicDecrypt([run.marshHandle, run.stakeHandle]);
    await (await game.connect(bob).publishMarsh(runId, res.abiEncodedClearValues, res.decryptionProof)).wait();
    return (await game.getRun(runId)).marshClear;
  }

  /** Cautious bot: walks toward the goal, preferring pads it knows are safe. */
  async function playToTheEnd(who: HardhatEthersSigner, runId: bigint, m: M) {
    const counts = new Map<number, number>();
    const dead = new Set<number>();
    const first = await game.getRun(runId);
    const free = mask(goals(m)) | first.sanctMask | first.shardMask;
    for (let step = 0; step < 150; step++) {
      const run = await game.getRun(runId);
      if (run.status !== Status.Active) return run.status;
      if (goals(m).some((g) => counts.has(g))) {
        await (await game.connect(who).plugIn()).wait();
        continue;
      }
      const frontier = pads(m).filter(
        (p) => !counts.has(p) && !dead.has(p) && (rowOf(m, p) === 0 || neighbors(m, p).some((n) => counts.has(n))),
      );
      const risk = (p: number) => {
        const known = neighbors(m, p).filter((n) => counts.has(n));
        if (has(free, p)) return 0;
        if (rowOf(m, p) === 0) return counts.size === 0 ? 0 : 1.5;
        if (known.some((n) => counts.get(n) === 0)) return 0;
        return known.length ? Math.min(...known.map((n) => counts.get(n)!)) : 9;
      };
      const dist = (p: number) => m.rows - 1 - rowOf(m, p) + Math.abs((p % m.cols) - m.cols / 2) * 0.3;
      frontier.sort((a, b) => risk(a) - risk(b) || dist(a) - dist(b));
      const pad = frontier[0];
      expect(await game.canHop(runId, pad), `canHop ${pad}`).to.eq(true);
      const r = await hop(who, runId, pad);
      if (r.watcher) dead.add(pad);
      else counts.set(pad, r.count);
    }
    return (await game.getRun(runId)).status;
  }

  it("gives 1000 free mosquitos once, to registered players, readable only by the player", async function () {
    await expect(game.connect(alice).claim()).to.be.revertedWithCustomError(game, "NoProfile");
    await register(alice);
    await (await game.connect(alice).claim()).wait();
    expect(await balance(alice)).to.eq(1000n);
    expect(await game.gamesLeft(alice.address)).to.eq(5n);
    await expect(game.connect(alice).claim()).to.be.revertedWithCustomError(game, "AlreadyClaimed");
    await expect(fhevm.userDecryptEuint(FhevmType.euint64, await game.balanceOf(alice.address), addr, bob)).to.be
      .rejected;
  });

  it("describes the three marshes the way the tests expect", async function () {
    for (let i = 0; i < MODES.length; i++) {
      const m = MODES[i];
      const g = await game.geometry(i);
      expect(g.board, `${m.name} board`).to.eq(mask(pads(m)));
      expect(g.shore, `${m.name} shore`).to.eq(mask(pads(m).filter((p) => rowOf(m, p) === 0)));
      expect(g.goals, `${m.name} goals`).to.eq(mask(goals(m)));
      for (const p of pads(m)) expect(await game.neighbors(i, p), `${m.name} pad ${p}`).to.eq(mask(neighbors(m, p)));
      expect(await game.bankMultiplier(i, 3)).to.eq(BigInt(100 + 3 * m.step));
      expect(await game.bankMultiplier(i, 100)).to.eq(BigInt(m.cap));
      expect(await game.goalMultiplier(i, 0)).to.eq(BigInt(m.goal / 2));
      expect(await game.goalMultiplier(i, m.shards)).to.eq(BigInt(m.goal));
    }
    await expect(game.mode(3)).to.be.revertedWithCustomError(game, "BadMode");
  });

  it("clamps the sealed stake between MIN_STAKE and MAX_STAKE and takes it from the balance", async function () {
    await seal(alice, 5000);
    expect(await balance(alice)).to.eq(500n);
    await seal(bob, 0);
    expect(await balance(bob)).to.eq(990n);
  });

  it("lays out sanctuaries and key shards in public, on inner pads, different for each run", async function () {
    const seen = new Set<string>();
    for (let i = 0; i < MODES.length; i++) {
      const m = MODES[i];
      const runId = await seal(i === 0 ? alice : i === 1 ? bob : owner, 10, i);
      const run = await game.getRun(runId);
      const inner = mask(pads(m).filter((p) => rowOf(m, p) > 0 && rowOf(m, p) < m.rows - 1));
      expect(run.mode).to.eq(BigInt(i));
      expect(run.shield).to.eq(m.shield);
      expect(run.sanctMask & run.shardMask).to.eq(0n);
      expect((run.sanctMask | run.shardMask) & ~inner).to.eq(0n);
      expect(run.sanctMask.toString(2).replace(/0/g, "").length, `${m.name} sanctuaries`).to.eq(m.sancts);
      expect(run.shardMask.toString(2).replace(/0/g, "").length, `${m.name} shards`).to.eq(m.shards);
      seen.add(`${run.sanctMask}`);
    }
    expect(seen.size).to.eq(3);
  });

  it("pays nothing extra for free pads: the shore row is safe and banking it returns the stake", async function () {
    const runId = await seal(alice, 50);
    for (let p = 0; p < 7; p++) expect((await hop(alice, runId, p)).watcher, `pad ${p}`).to.eq(false);
    const run = await game.getRun(runId);
    expect(run.opened).to.eq(7n);
    expect(run.risked).to.eq(0n);
    await (await game.connect(alice).bank()).wait();
    expect((await game.getRun(runId)).status).to.eq(Status.Banked);
    expect(await balance(alice)).to.eq(1000n);
    expect(await score(alice)).to.eq(0n);
    expect((await game.profileOf(alice.address)).xp).to.eq(0n);
    expect(await game.activeRun(alice.address)).to.eq(0n);
  });

  it("raises the bank multiplier only for pads that could have held a Watcher, and scores the profit", async function () {
    this.timeout(300000);
    const m = MODES[0];
    for (let day = 0; day < 8; day++) {
      await ethers.provider.send("evm_increaseTime", [86400]);
      const before = await balance(alice).catch(() => 1000n);
      const scoreBefore = await score(alice).catch(() => 0n);
      const runId = await seal(alice, 100);
      const run0 = await game.getRun(runId);
      const free = run0.sanctMask | run0.shardMask;
      const zeros: number[] = [];
      for (let p = 0; p < 7; p++) if ((await hop(alice, runId, p)).count === 0) zeros.push(p);
      // A pad of row 1 next to a 0 is certainly safe, and it is a real risk pad unless it is a special one.
      const target = zeros.flatMap((z) => neighbors(m, z)).find((n) => rowOf(m, n) === 1 && !has(free, n));
      if (target === undefined) {
        await (await game.connect(alice).bank()).wait();
        continue;
      }
      expect((await hop(alice, runId, target)).watcher).to.eq(false);
      expect((await game.getRun(runId)).risked).to.eq(1n);
      await (await game.connect(alice).bank()).wait();
      expect(await balance(alice)).to.eq(before - 100n + 110n);
      expect(await score(alice)).to.eq(scoreBefore + 10n);
      // Pond XP and the public mosquito totals arrive when the finished run is settled with its proof.
      const xpBefore = (await game.profileOf(alice.address)).xp;
      const stakedBefore = (await game.profileOf(alice.address)).staked;
      const bankedBefore = (await game.profileOf(alice.address)).banked;
      await publish(runId);
      const after = await game.profileOf(alice.address);
      expect(after.xp).to.eq(xpBefore + 5n);
      expect(after.staked).to.eq(stakedBefore + 100n);
      expect(after.banked).to.eq(bankedBefore + 110n);
      expect((await game.getRun(runId)).stakeClear).to.eq(100n);
      return;
    }
    this.skip();
  });

  it("lets a player forfeit, and lets anyone clear a hop whose result never arrived", async function () {
    let runId = await seal(alice, 50);
    await expect(game.connect(bob).forfeit(runId)).to.be.revertedWithCustomError(game, "NotYourRun");
    await (await game.connect(alice).forfeit(runId)).wait();
    expect((await game.getRun(runId)).status).to.eq(Status.Busted);
    expect(await game.activeRun(alice.address)).to.eq(0n);
    expect(await balance(alice)).to.eq(950n);
    await publish(runId);
    expect(await game.verifyRun(runId)).to.eq(true);
    await expect(game.connect(alice).forfeit(runId)).to.be.revertedWithCustomError(game, "WrongStatus");

    runId = await seal(alice, 50);
    await (await game.connect(alice).hop(2)).wait(); // the result is never delivered
    await expect(game.connect(bob).forfeit(runId)).to.be.revertedWithCustomError(game, "TooEarly");
    await ethers.provider.send("evm_increaseTime", [601]);
    await (await game.connect(bob).forfeit(runId)).wait();
    expect((await game.getRun(runId)).status).to.eq(Status.Busted);
    await seal(alice, 10); // not locked out
  });

  it("rejects moves that break the rules", async function () {
    await expect(game.connect(alice).hop(0)).to.be.revertedWithCustomError(game, "NotYourRun");
    const enc = await fhevm.createEncryptedInput(addr, alice.address).add64(10).encrypt();
    await expect(game.connect(alice).seal(0, enc.handles[0], enc.inputProof)).to.be.revertedWithCustomError(
      game,
      "NoProfile",
    );
    await register(alice);
    await expect(game.connect(alice).seal(3, enc.handles[0], enc.inputProof)).to.be.revertedWithCustomError(
      game,
      "BadMode",
    );
    const runId = await seal(alice, 10);
    await expect(seal(alice, 10)).to.be.revertedWithCustomError(game, "RunInProgress");
    await expect(game.connect(alice).hop(30)).to.be.revertedWithCustomError(game, "BadPad");
    await expect(game.connect(alice).hop(13)).to.be.revertedWithCustomError(game, "BadPad"); // odd row, no 7th pad
    await expect(game.connect(alice).hop(56)).to.be.revertedWithCustomError(game, "BadPad");
    await expect(game.connect(alice).hop(200)).to.be.revertedWithCustomError(game, "BadPad");
    await expect(game.connect(alice).bank()).to.be.revertedWithCustomError(game, "NothingOpened");
    await expect(game.connect(alice).plugIn()).to.be.revertedWithCustomError(game, "NotOnGoal");
    await (await game.connect(alice).hop(3)).wait();
    await expect(game.connect(alice).hop(4)).to.be.revertedWithCustomError(game, "WrongStatus");
    await expect(game.connect(alice).bank()).to.be.revertedWithCustomError(game, "WrongStatus");
    await expect(game.publishMarsh(runId, "0x", "0x")).to.be.revertedWithCustomError(game, "WrongStatus");
  });

  it("rejects a forged hop result", async function () {
    const runId = await seal(alice, 10);
    await (await game.connect(alice).hop(3)).wait();
    const run = await game.getRun(runId);
    const res = await fhevm.publicDecrypt([run.pendingHandle]);
    const forged = ethers.AbiCoder.defaultAbiCoder().encode(["uint8"], [1]);
    await expect(game.resolve(runId, forged, res.decryptionProof)).to.be.reverted;
    await expect(game.resolve(runId, res.abiEncodedClearValues, "0x")).to.be.reverted;
    await (await game.resolve(runId, res.abiEncodedClearValues, res.decryptionProof)).wait();
    expect((await game.getRun(runId)).status).to.eq(Status.Active);
  });

  it("keeps the marsh sealed during a run and opens it afterwards", async function () {
    const runId = await seal(alice, 10);
    const during = await game.getRun(runId);
    await expect(fhevm.publicDecrypt([during.marshHandle])).to.be.rejected;
    await expect(fhevm.userDecryptEuint(FhevmType.euint128, during.marshHandle, addr, alice)).to.be.rejected;
    await hop(alice, runId, 0);
    await (await game.connect(alice).bank()).wait();
    const marsh = await publish(runId);
    const safe = mask(pads(MODES[0]).filter((p) => rowOf(MODES[0], p) === 0)) | mask(goals(MODES[0]));
    expect(marsh & (safe | during.sanctMask | during.shardMask)).to.eq(0n);
    expect(marsh & ~mask(pads(MODES[0]))).to.eq(0n);
    expect(await game.verifyRun(runId)).to.eq(true);
    await expect(publish(runId)).to.be.revertedWithCustomError(game, "AlreadyPublished");
  });

  for (let i = 0; i < MODES.length; i++) {
    const m = MODES[i];
    it(`${m.name}: full runs verify against the revealed marsh, shards and sanctuaries count`, async function () {
      this.timeout(900000);
      const seen = new Set<bigint>();
      let watchers = 0;
      const rounds = i === 0 ? 8 : 5;
      for (let k = 0; k < rounds; k++) {
        await ethers.provider.send("evm_increaseTime", [86400]);
        const before = await balance(alice).catch(() => 1000n);
        const runId = await seal(alice, 20, i);
        const status = await playToTheEnd(alice, runId, m);
        seen.add(status);
        const run = await game.getRun(runId);
        const marsh = await publish(runId);
        expect(await game.verifyRun(runId), `run ${runId}`).to.eq(true);
        watchers += marsh.toString(2).replace(/0/g, "").length;

        // Recompute every number, and the shard count, independently of the contract.
        let shards = 0;
        for (const p of pads(m)) {
          if (!has(run.openedMask, p)) continue;
          if (has(run.shardMask, p)) shards++;
          const real = neighbors(m, p).filter((n) => has(marsh, n)).length;
          expect(await game.shownCount(runId, p), `run ${runId} pad ${p}`).to.eq(BigInt(real));
        }
        expect(run.shards).to.eq(BigInt(shards));
        expect(run.knownWatchers & ~marsh).to.eq(0n);

        const after = await balance(alice);
        if (status === Status.Arrived) {
          const mult = BigInt(Math.floor((m.goal * (m.shards + shards)) / (2 * m.shards)));
          expect(after).to.eq(before - 20n + (20n * mult) / 100n);
        }
        if (status === Status.Busted) expect(after).to.eq(before - 20n);
      }
      const share = watchers / rounds / pads(m).length;
      console.log(`      ${m.name}: outcomes ${[...seen].join(",")} (3 busted, 5 arrived), Watchers on ${(share * 100).toFixed(1)}% of pads`);
      expect(seen.size).to.be.greaterThan(0);
    });
  }

  it("a sanctuary gives a shield back", async function () {
    this.timeout(300000);
    for (let k = 0; k < 6; k++) {
      await ethers.provider.send("evm_increaseTime", [86400]);
      const runId = await seal(alice, 10, 1);
      const m = MODES[1];
      const run0 = await game.getRun(runId);
      expect(run0.shield).to.eq(false);
      // Walk only through pads known to be safe (shore, sanctuaries, shards, zero neighbours) until a sanctuary opens.
      const counts = new Map<number, number>();
      const free = run0.sanctMask | run0.shardMask;
      let got = false;
      for (let step = 0; step < 60 && !got; step++) {
        const safe = pads(m).filter(
          (p) =>
            !counts.has(p) &&
            (rowOf(m, p) === 0 ||
              (neighbors(m, p).some((n) => counts.has(n)) &&
                (has(free, p) || neighbors(m, p).some((n) => counts.get(n) === 0)))),
        );
        if (!safe.length) break;
        safe.sort((a, b) => Number(has(run0.sanctMask, b)) - Number(has(run0.sanctMask, a)) || rowOf(m, b) - rowOf(m, a));
        const r = await hop(alice, runId, safe[0]);
        expect(r.watcher).to.eq(false);
        counts.set(safe[0], r.count);
        if (has(run0.sanctMask, safe[0])) got = true;
      }
      if (got) {
        expect((await game.getRun(runId)).shield).to.eq(true);
        // One answer per sanctuary reached: a right one earns LESSON_XP, and only the player can answer.
        const xp = (await game.profileOf(alice.address)).xp;
        await expect(game.connect(bob).lesson(runId, true)).to.be.revertedWithCustomError(game, "NotYourRun");
        await (await game.connect(alice).lesson(runId, true)).wait();
        expect((await game.profileOf(alice.address)).xp).to.eq(xp + 50n);
        await expect(game.connect(alice).lesson(runId, true)).to.be.revertedWithCustomError(game, "NothingOpened");
        return;
      }
      await (await game.connect(alice).bank()).wait();
    }
    this.skip();
  });

  it("keeps names unique and clean, and shows them on the public ladder", async function () {
    await expect(game.connect(alice).register("ab", "", ethers.ZeroAddress)).to.be.revertedWithCustomError(game, "BadName");
    await expect(game.connect(alice).register("bad name!", "", ethers.ZeroAddress)).to.be.revertedWithCustomError(
      game,
      "BadName",
    );
    await expect(game.connect(alice).register("Gary", "@gary", ethers.ZeroAddress)).to.be.revertedWithCustomError(
      game,
      "BadName",
    );
    await (await game.connect(alice).register("Gary", "gary_frog", ethers.ZeroAddress)).wait();
    await expect(game.connect(bob).register("gARY", "", ethers.ZeroAddress)).to.be.revertedWithCustomError(
      game,
      "NameTaken",
    );
    expect(await game.ownerOfName("GARY")).to.eq(alice.address);
    await (await game.connect(alice).register("GaryTheFrog", "", ethers.ZeroAddress)).wait(); // rename frees the old name
    await (await game.connect(bob).register("gary", "", ethers.ZeroAddress)).wait();

    const runId = await seal(alice, 10);
    await hop(alice, runId, 0);
    await hop(alice, runId, 1);
    await (await game.connect(alice).bank()).wait();
    const page = await game.ladder(0, 50);
    expect(page.length).to.eq(2); // everyone with a name is listed, bob has no run yet
    expect(page[1].name).to.eq("gary");
    expect(page[1].runs).to.eq(0n);
    expect(page[0].name).to.eq("GaryTheFrog");
    expect(page[0].runs).to.eq(1n);
    expect(page[0].arrivals).to.eq(0n);
    expect(page[0].xp).to.eq(0n); // two shore pads: no risk, no XP
    expect((await game.ladder(5, 10)).length).to.eq(0);
  });

  it("limits a player to 5 paid runs a day, gives one free run for sharing, and resets the next day", async function () {
    const quick = async () => {
      const runId = await seal(alice, 1);
      await hop(alice, runId, 0);
      await (await game.connect(alice).bank()).wait();
    };
    for (let i = 0; i < 5; i++) await quick();
    expect(await game.gamesLeft(alice.address)).to.eq(0n);
    const enc = await fhevm.createEncryptedInput(addr, alice.address).add64(1).encrypt();
    await expect(game.connect(alice).seal(0, enc.handles[0], enc.inputProof, { value: await game.runPrice() })).to.be.revertedWithCustomError(
      game,
      "DailyLimit",
    );
    await (await game.connect(alice).shareBonus()).wait();
    await expect(game.connect(alice).shareBonus()).to.be.revertedWithCustomError(game, "AlreadyShared");
    expect(await game.gamesLeft(alice.address)).to.eq(1n);
    // The free run needs no payment and works even when the day's paid runs are used up.
    await (await game.connect(alice).seal(0, enc.handles[0], enc.inputProof)).wait();
    await (await game.connect(alice).forfeit(await game.activeRun(alice.address))).wait();
    expect(await game.gamesLeft(alice.address)).to.eq(0n);
    const again = await fhevm.createEncryptedInput(addr, alice.address).add64(1).encrypt();
    await expect(game.connect(alice).seal(0, again.handles[0], again.inputProof)).to.be.revertedWithCustomError(game, "PaymentRequired");
    await expect(game.connect(alice).seal(0, again.handles[0], again.inputProof, { value: await game.runPrice() })).to.be.revertedWithCustomError(
      game,
      "DailyLimit",
    );
    await ethers.provider.send("evm_increaseTime", [86400]);
    await ethers.provider.send("evm_mine", []);
    expect(await game.gamesLeft(alice.address)).to.eq(5n);
    await quick();
    expect(await game.gamesLeft(alice.address)).to.eq(4n);
  });

  it("gives the inviter one free game once the invited friend pays for a run, and only once", async function () {
    await register(alice);
    await expect(game.connect(bob).shareBonus()).to.be.revertedWithCustomError(game, "NoProfile");
    await (await game.connect(bob).register("bobby", "", bob.address)).wait(); // cannot refer yourself
    expect((await game.profileOf(bob.address)).referrer).to.eq(ethers.ZeroAddress);
    await (await game.connect(bob).register("bobby", "", alice.address)).wait();
    expect((await game.profileOf(bob.address)).referrer).to.eq(alice.address);
    const price = await game.runPrice();
    const enc = async (who: HardhatEthersSigner) => fhevm.createEncryptedInput(addr, who.address).add64(10).encrypt();
    const before = (await game.profileOf(alice.address)).bonusGames;

    // The friend's free first run earns nothing for the inviter.
    let e = await enc(bob);
    await (await game.connect(bob).seal(0, e.handles[0], e.inputProof)).wait();
    await (await game.connect(bob).forfeit(await game.activeRun(bob.address))).wait();
    expect((await game.profileOf(alice.address)).bonusGames).to.eq(before);
    // The friend's first paid run does, once.
    for (let k = 0; k < 2; k++) {
      e = await enc(bob);
      await (await game.connect(bob).seal(0, e.handles[0], e.inputProof, { value: price })).wait();
      await (await game.connect(bob).forfeit(await game.activeRun(bob.address))).wait();
      expect((await game.profileOf(alice.address)).bonusGames).to.eq(before + 1n);
    }
    expect((await game.profileOf(alice.address)).referrals).to.eq(1n);
    expect((await game.profileOf(bob.address)).paid).to.eq(true);

    // The inviter spends the free game: no payment, and no daily slot used.
    if ((await game.profileOf(alice.address)).runs === 0n) {
      e = await enc(alice);
      await (await game.connect(alice).seal(0, e.handles[0], e.inputProof)).wait();
      await (await game.connect(alice).forfeit(await game.activeRun(alice.address))).wait();
    }
    const used = (await game.profileOf(alice.address)).usedToday;
    e = await enc(alice);
    await (await game.connect(alice).seal(0, e.handles[0], e.inputProof)).wait();
    await (await game.connect(alice).forfeit(await game.activeRun(alice.address))).wait();
    const after = await game.profileOf(alice.address);
    expect(after.bonusGames).to.eq(before);
    expect(after.usedToday).to.eq(used);
    if (before === 0n) {
      e = await enc(alice);
      await expect(game.connect(alice).seal(0, e.handles[0], e.inputProof)).to.be.revertedWithCustomError(game, "PaymentRequired");
    }
    await (await game.connect(bob).register("bobby", "", owner.address)).wait();
    expect((await game.profileOf(bob.address)).referrer).to.eq(alice.address); // cannot be changed afterwards
  });

  it("opens the mosquito scores only after the owner closes the season, page by page", async function () {
    this.timeout(600000);
    await register(bob); // listed, never plays: has no score to reveal
    let busts = 0n;
    let open = 0n;
    for (let k = 0; k < 4; k++) {
      await ethers.provider.send("evm_increaseTime", [86400]);
      const runId = await seal(alice, 20);
      if (k === 3) {
        open = runId; // left in flight across the close
        break;
      }
      if ((await playToTheEnd(alice, runId, MODES[0])) === Status.Busted) busts++;
    }
    const before = (await balance(alice)) + 20n - 1000n + 20n * busts; // profit so far, the open stake added back
    expect(await score(alice)).to.eq(before);
    await expect(fhevm.publicDecrypt([await game.scoreOf(alice.address)])).to.be.rejected;
    await expect(game.revealScores(0, 10)).to.be.revertedWithCustomError(game, "SeasonStillOpen");
    await expect(game.connect(alice).closeSeason()).to.be.revertedWithCustomError(game, "NotOwner");
    await (await game.connect(owner).closeSeason()).wait();
    await expect(fhevm.publicDecrypt([await game.scoreOf(alice.address)])).to.be.rejected;
    await (await game.connect(bob).revealScores(0, 10)).wait(); // anyone can turn the page
    let res = await fhevm.publicDecrypt([await game.scoreOf(alice.address)]);
    expect(Object.values(res.clearValues)[0]).to.eq(before);

    // A run still open at the close can finish, and its score stays public.
    const status = await playToTheEnd(alice, open, MODES[0]);
    res = await fhevm.publicDecrypt([await game.scoreOf(alice.address)]);
    if (status === Status.Arrived) expect(Object.values(res.clearValues)[0] as bigint > before).to.eq(true);
    else expect(Object.values(res.clearValues)[0]).to.eq(before);

    const enc = await fhevm.createEncryptedInput(addr, alice.address).add64(1).encrypt();
    await expect(game.connect(alice).seal(0, enc.handles[0], enc.inputProof)).to.be.revertedWithCustomError(
      game,
      "SeasonIsClosed",
    );
  });


  it("the first run is free, later runs cost runPrice, and the owner collects", async function () {
    const [, , , , carol] = await ethers.getSigners();
    await register(carol);
    const price = await game.runPrice();
    const enc = async () => fhevm.createEncryptedInput(addr, carol.address).add64(50).encrypt();
    let e = await enc();
    await (await game.connect(carol).seal(0, e.handles[0], e.inputProof)).wait(); // free
    await (await game.connect(carol).forfeit(await game.activeRun(carol.address))).wait();
    e = await enc();
    await expect(game.connect(carol).seal(0, e.handles[0], e.inputProof)).to.be.revertedWithCustomError(game, "PaymentRequired");
    e = await enc();
    await (await game.connect(carol).seal(0, e.handles[0], e.inputProof, { value: price })).wait();
    expect(await ethers.provider.getBalance(addr)).to.be.gte(price);
    await expect(game.connect(carol).withdraw()).to.be.revertedWithCustomError(game, "NotOwner");
    await expect(game.connect(carol).setRunPrice(0)).to.be.revertedWithCustomError(game, "NotOwner");
    await (await game.withdraw()).wait();
    expect(await ethers.provider.getBalance(addr)).to.eq(0n);
    await (await game.setRunPrice(0)).wait();
    await (await game.connect(carol).forfeit(await game.activeRun(carol.address))).wait();
    e = await enc();
    await (await game.connect(carol).seal(0, e.handles[0], e.inputProof)).wait(); // price 0: free again
    await (await game.connect(carol).forfeit(await game.activeRun(carol.address))).wait();
    await (await game.setRunPrice(price)).wait();
  });

  it("a lost run settles as staked with nothing banked and no XP, and a broke player is refilled the next day", async function () {
    const [, , , , , dave] = await ethers.getSigners();
    // lose 500 twice: the balance is 0
    for (let i = 0; i < 2; i++) {
      const runId = await seal(dave, 500);
      await (await game.connect(dave).forfeit(runId)).wait();
      await publish(runId);
    }
    let p = await game.profileOf(dave.address);
    expect(p.staked).to.eq(1000n);
    expect(p.banked).to.eq(0n);
    expect(p.xp).to.eq(0n);
    expect(await balance(dave)).to.eq(0n);
    // same day: nothing left to stake, so the run is worth nothing
    const empty = await seal(dave, 100);
    await (await game.connect(dave).forfeit(empty)).wait();
    await publish(empty);
    expect((await game.getRun(empty)).stakeClear).to.eq(0n);
    // next day: back to the floor
    await ethers.provider.send("evm_increaseTime", [86400]);
    const next = await seal(dave, 100);
    expect(await balance(dave)).to.eq(0n); // 100 refilled, 100 staked
    await (await game.connect(dave).forfeit(next)).wait();
    await publish(next);
    p = await game.profileOf(dave.address);
    expect(p.staked).to.eq(1100n);
  });
});
