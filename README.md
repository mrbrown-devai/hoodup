# Hood Up

A confidential game on the Zama Protocol. You cross a marsh where the Watchers are hidden. Their positions are encrypted onchain, so nobody can read the map: not the player, not other players, not the team that runs the game.

Built for the Zama Developer Program, Mainnet Season 5, "Confidential Gaming". Runs on Ethereum Sepolia.

- **Play:** https://hoodup-mrbrown-devais-projects.vercel.app
- **Contract and health:** https://hoodup-mrbrown-devais-projects.vercel.app/api/status (the address the site uses, the game wallet and its balance)
- **Contract at the time of writing:** [`0x0DD95bec9244e2516889D1CEB337F54DceeeFc29`](https://sepolia.etherscan.io/address/0x0DD95bec9244e2516889D1CEB337F54DceeeFc29) on Sepolia
- **Design, fairness and trust:** [docs/DESIGN.md](docs/DESIGN.md)
- **Security notes:** [SECURITY.md](SECURITY.md)

Hood Up is a ZFROG Gaming project. It is an independent community project and is not affiliated with Zama.

## Judge it in five minutes

1. Open the site and press "Play for free". No wallet, no account. The game makes a key in your browser and the game wallet sends it gas.
2. Pick a ladder name, pick the Tadpole marsh, stake 10 mosquitos and press "Seal with Zama FHE and enter". Your stake is encrypted in the browser with the Zama relayer SDK, and the contract draws the Watchers with encrypted randomness.
3. Click a pad on the shore. Each hop is one transaction. The contract computes, on ciphertext, whether the pad holds a Watcher and how many Watchers touch it. Only that small result is decrypted by the Zama KMS, and the contract checks the KMS signatures before it accepts it. Expect 10 to 20 seconds per hop.
4. Read the numbers like minesweeper. Press "Bank" to leave with your stake times the multiplier, or reach FROG Mark 1 on the far shore for the full payout.
5. At the end, the result screen shows three green checks: the marsh was decrypted with a KMS proof, your browser rechecked every number you were shown against it, and the contract's `verifyRun` returned true. Each transaction of the run is linked to Etherscan.
6. Open the ladder: your result is there, read from the contract.

The first run is free. Later runs cost 0.001 Sepolia ETH, paid by the key in your browser. To pay, send Sepolia ETH to the frog address shown under the seal button (there is a faucet link next to it).

## Why this game needs FHE

Minesweeper cannot exist on a transparent chain: the mine map would be public, or it would sit on a server you have to trust. Here the map is a ciphertext that nobody holds a key to. The contract answers one question at a time on encrypted data and reveals only that answer. When the run ends, the whole marsh is opened with a proof and every number the player saw is rechecked, in the browser and onchain. The game cannot lie about a pad after the fact, and no one could have peeked before.

| Encrypted | When it opens |
|---|---|
| Where the Watchers are (one `euint128` bit mask per run) | When the run ends, for everyone, with a KMS proof |
| The result of each hop (Watcher or not, and the count) | Right away, for everyone, with a KMS proof |
| The stake of a run (`euint64`, encrypted in the browser) | When the run ends, for everyone, with a KMS proof |
| The player's mosquito balance (`euint64`) | Only for the player, by user decryption |

## How it is built

```
contracts/   HoodUp.sol (Solidity, @fhevm/solidity) and its tests
game/        the game client (Three.js), built into one HTML file
web/         the site: static pages, the built game, and small serverless functions
docs/        design notes for reviewers
```

```
 browser                         Vercel functions                Sepolia
 -------                         ----------------                -------
 player key (local)  --gas?-->   /api/fuel  ----- ETH ------->   player key
 relayer SDK: encrypt stake                                      HoodUp.sol
 seal / hop / bank  ----------------------------------------->     FHE ops on ciphertext
 relayer SDK: public decryption  <------ Zama relayer / KMS ---->  results made decryptable
 resolve(result, KMS proof) ---------------------------------->    FHE.checkSignatures
 /api/ladder, /api/profile  <--- reads ------------------------    public state
```

- **No wallet for the player.** A key is created in the browser. The game wallet pays the gas of a new player's first run. After that the player tops the key up with Sepolia ETH.
- **No operator scripts.** The site deploys the contract version it ships with, once, from the game wallet, and keeps the address. The game wallet makes its own key on the server and nobody types it.
- **Accounts are optional.** Signing in with Google keeps your frog across devices and makes you eligible for season prizes. Playing does not need it.

## Run it yourself

Contract tests (20 tests on the FHEVM mock):

```
cd contracts
npm install
npx hardhat test
```

Game and site, locally:

```
cd game && npm install && python3 build.py      # writes web/public/play/index.html
cd ../web && npm install && node dev.js         # http://localhost:5173
```

`web/README.md` lists the environment variables of the hosted site.

## What is in the contract

- `register`, `seal` (payable), `hop`, `resolve`, `bank`, `plugIn`, `forfeit`: one run from start to finish.
- `publishMarsh`: opens the marsh and the stake of a finished run with a KMS proof and settles the public ladder (mosquitos staked and paid, Pond XP).
- `verifyRun`: rechecks every number shown during a run against the opened marsh.
- `shareBonus`, referral rewards, `lesson`: the free runs and points around the game.
- `setRunPrice`, `withdraw`, `closeSeason`: owner actions.

## Known limits

Listed in full in [docs/DESIGN.md](docs/DESIGN.md). The short version: each hop waits for a decryption, so a move takes seconds; sharing and quiz points are on the honour system; X handles are not verified; identities are free, so season prizes are checked by hand.
