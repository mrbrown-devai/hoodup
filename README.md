# Hood Up

A marsh crossing with minesweeper logic where the mines are encrypted onchain. Built on the Zama Protocol (FHEVM), live on Sepolia testnet, with the ZFROG characters.

You pick a marsh and seal a stake of mosquitos (free in-game points). The contract draws hidden Watchers with onchain encrypted randomness. Each pad you hop on shows how many Watchers touch it, computed on ciphertext. Bank your multiplier, or cross to FROG Mark 1 for the full payout. When the run ends the marsh is decrypted and every number is rechecked onchain.

No wallet is needed to play: the browser holds a player key and the game pays the gas.

Independent community project, not affiliated with Zama. Mosquitos have no monetary value.

## What is in here

| Folder | What |
| --- | --- |
| `contracts/` | `HoodUp.sol`, its tests (FHEVM mock) and the Sepolia scripts. Start with `contracts/README.md`. |
| `game/` | The 3D game (Three.js) and its onchain layer (`src/chain.js`). `python3 build.py` writes `web/public/index.html`. |
| `web/` | What is hosted: the built page, Zama's relayer SDK served from our own origin, and three small endpoints (`api/`). |
| `SECURITY.md` | The security review: what was found, what was fixed, what is still open. |
| `ops/` | Trigger files for the automated jobs below. |

## Why it needs FHE

| | Encrypted | Public |
| --- | --- | --- |
| Watcher positions | yes, until the run ends | |
| Stake, balance | yes, only the player can read them | |
| Season score | yes, until the season closes | |
| Marsh shape, special pads, rules, multipliers | | yes |
| The number on each opened pad | | yes, one at a time |

If the Watcher mask were public, anyone would read it and walk the safe path: there would be no game.

Chance comes from the chain: the Watchers are drawn by the contract with `FHE.randEuint128` at the seal, before the first hop, and nobody (the team included) can see or choose them. After the run, `publishMarsh` stores the decrypted marsh with its KMS proof and `verifyRun` recomputes every number.

## It runs itself

| Job | When | What it does |
| --- | --- | --- |
| Website | every push to `main` | Vercel rebuilds and serves `web/`. |
| Contract tests | every push touching `contracts/` | Full suite on the FHEVM mock. |
| Faucet refill | every 6 hours | Tops the faucet wallet up to 0.15 test ETH when it is under 0.05. |
| Sepolia round | once a day | Plays and verifies one full round on the live contract, as a health check. |
| Contract deploy | on request | Deploys a new contract, saves its address in `web/deployed.json`, the site follows. |

`/api/status` on the site shows the contract in use, the faucet balance and the number of players and runs.

Two secrets, set once: `DEPLOYER_KEY` in the GitHub repository (Actions secret) and `HOUSE_KEY` in Vercel (the faucet wallet). Both are throwaway testnet keys.

## Run it yourself

```bash
cd contracts && npm install && npx hardhat test        # 18 tests
cd ../game && npm install && python3 build.py          # needs Pillow
cd ../web && npm install && node dev.js                # http://localhost:5173
```
