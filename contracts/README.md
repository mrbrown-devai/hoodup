# Hood Up contracts

Hood Up is a marsh crossing with minesweeper logic where the mines (Watchers) are encrypted onchain with the Zama Protocol (FHEVM). This folder holds the smart contract, its tests and the Sepolia scripts.

Status: proof of concept. Independent community project, not affiliated with Zama. Mosquitos are free in-game points with no monetary value.

## What the contract does

| Step | Function | What happens |
| --- | --- | --- |
| Get points | `claim()` | 1000 free mosquitos, once per address. The balance is encrypted. |
| Seal | `seal(mode, encStake, proof)` | The player picks a marsh. The stake arrives encrypted. The Watchers of that marsh are drawn with onchain encrypted randomness and fixed before the first hop. |
| Hop | `hop(pad)` | The contract computes on ciphertext whether the pad holds a Watcher and how many Watchers touch it. Only that result is marked for public decryption. |
| Resolve | `resolve(runId, cleartexts, proof)` | Anyone delivers the decrypted result. The KMS signatures are checked onchain, so a forged result reverts. |
| Cash out | `bank()` or `plugIn()` | Pays stake x multiplier into the encrypted balance. The run ends and the marsh becomes publicly decryptable. |
| Give up | `forfeit(runId)` | The player can abandon a run (the stake is lost). Anyone can clear a hop whose result never arrived after 10 minutes, so no run stays stuck. |
| Verify | `publishMarsh(...)`, `verifyRun(runId)` | The revealed marsh is stored onchain and every number shown during the run is recomputed. |
| Season | `closeSeason()`, `revealScores(from, to)` | Scores stay encrypted until the owner closes the season. Anyone can then open them, page by page. |

Three marshes, one contract. A marsh is a honeycomb of pads stored as a bitmask inside a `euint128`.

| Marsh | Pads | Watcher odds per pad | Shield at start | Key shards | FROG Mark 1 pays | Bank cap |
| --- | --- | --- | --- | --- | --- | --- |
| Tadpole | 7 x 8 | 1 in 8 | yes | 1 | x2, x4 with the shard | x1.8 |
| Hood | 9 x 10 | 3 in 16 | no | 2 | x4 to x8 | x3.6 |
| Cypherpunk | 9 x 12 | 1 in 4 | no | 3 | x8 to x16 | x7.2 |

The odds come from combining random words bit by bit: AND halves the chance of a Watcher, OR raises it. The shore row, the three goal pads, the ZFROG sanctuaries and the key shard pads never hold a Watcher. Sanctuaries and shards are public and placed per run. Opening a sanctuary gives a shield. Each key shard raises what FROG Mark 1 pays.

Banking pays for risk only: the bank multiplier grows with opened pads that could have held a Watcher. The shore row, goal pads, sanctuaries and shards add nothing. The season score counts profit (payout minus stake), not turnover. A Watcher pad never reveals the count around it, so a shield is not a free scan.

Before a first run a player registers a ladder name and, optionally, an X handle (`register`). The public ladder (`ladder`) shows names, runs, crossings and Pond XP. Pond XP only counts public facts: risky pads opened in runs the player walked away from, and marshes crossed. Mosquito scores stay encrypted until the season closes.

A player gets 5 runs a day. `shareBonus` adds 2 for the day (honour system). A player who was invited rewards the inviter with 3 banked runs the first time they reach FROG Mark 1, up to 10 friends per inviter.

`seal` only accepts plain accounts (no contract callers), so the public layout cannot be previewed and rejected in the same transaction.

Players need no wallet in the web game: the browser holds a player key and the game's wallet sends it gas money. See `../SECURITY.md` for the audit, what was fixed and what is still open.

## Run it

```bash
npm install
npx hardhat test                      # 18 tests on the local FHEVM mock
```

If the native Solidity compiler cannot be downloaded, prefix commands with `SOLCJS=1`.

## Sepolia

Put a throwaway key that only holds test ETH in `.burner.json` (git-ignored), as `{ "privateKey": "0x..." }`, or set `DEPLOYER_KEY`.

```bash
npx hardhat run scripts/sepolia/deploy.ts --network sepolia     # saves the address in ../web/deployed.json
HOODUP=<address> MODE=0 npx hardhat run scripts/sepolia/play.ts --network sepolia   # MODE 0 Tadpole, 1 Hood, 2 Cypherpunk
```

`play.ts` plays one full round with real encryption and decryption, prints the timing of every step, publishes the marsh and calls `verifyRun`.

`SEPOLIA_RPC` overrides the default public RPC.
