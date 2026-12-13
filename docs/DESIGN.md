# Hood Up: design notes for reviewers

## 1. The FHE design

**What is encrypted and why**

| Value | Type | Why it is encrypted | Who can read it, and when |
|---|---|---|---|
| The marsh: one bit per pad, 1 for a Watcher | `euint128` | It is the hidden map. If anyone could read it, there is no game. | Nobody during the run. Everyone after it ends. |
| A hop result: bit 0 says Watcher or not, the next bits hold the count of Watchers around the pad | `euint128` | It is derived from the marsh. | Everyone, at once, through public decryption. |
| The stake of a run | `euint64`, sent as `externalEuint64` with an input proof | Nobody should see what a player risks while they are playing. | The player. Everyone after the run ends. |
| The mosquito balance | `euint64` | It follows from the stakes. | Only the player, through user decryption. |

**How the marsh is drawn.** `seal` calls `FHE.randEuint128` and combines several random words with `FHE.and` and `FHE.or` to reach the Watcher density of the marsh (1 in 8, 3 in 16, 1 in 4). It then clears the bits of the pads that are always safe: the shore row, the goal pads, the sanctuaries and the key shards. The randomness is produced as ciphertext, so there is no moment at which the map exists in the clear.

**How a hop is answered.** `hop(pad)` computes `FHE.and(FHE.shr(marsh, pad), 1)` for the Watcher bit, and for the count it adds the bits of the neighbouring pads. A Watcher pad reveals no count (`FHE.select`). The packed result is marked with `FHE.makePubliclyDecryptable`. Anyone can then ask the Zama relayer for the cleartext and the KMS signatures and send them to `resolve`, which calls `FHE.checkSignatures` before it trusts the value. The player's browser does this in the background.

**How a run ends.** `bank` and `plugIn` pay `stake * multiplier / 100` into the encrypted balance with `FHE.mul` and `FHE.div`. The multiplier is public: it depends only on public facts (the marsh, the pads opened, the shards found). The marsh and the stake are then made publicly decryptable. `publishMarsh` takes both cleartexts with one KMS proof, stores them, and settles the public ladder.

**Access control.** The contract keeps `FHE.allowThis` on everything it reuses. A player gets `FHE.allow` on their own balance only. Nothing is made publicly decryptable before the moment the rules say it becomes public.

**Verification.** `verifyRun(runId)` recomputes, from the opened marsh, the count of every pad the player opened and compares it with what was shown, and checks that no opened safe pad was a Watcher and that every exposed Watcher is one. The browser does the same check on its own.

## 2. Fairness

- **The house cannot see the map.** The team has no key to the marsh. The only way to open it is the KMS threshold decryption that the contract itself allows, after the run.
- **The house cannot change the map.** It is fixed at `seal`. Every answer is a deterministic function of it, and the opened map proves it afterwards.
- **A player cannot shop for a layout.** `seal` rejects calls from contracts (`msg.sender != tx.origin`), so a contract cannot preview the public layout of sanctuaries and shards and revert until it likes one. This does not stop an EIP-7702 account, but what could be previewed is the public layout only, never the Watchers.
- **A stuck hop cannot freeze a run.** If a result never arrives, anyone can clear the hop after a timeout, and the player can forfeit.
- **The ranking.** The ladder ranks frogs by mosquitos won: paid out minus staked, counted when a finished run is settled with its proof. A loss counts as a loss.
- **Nobody is locked out.** A player who starts a day with fewer than 100 mosquitos is brought back to 100.

**Odds.** Tadpole: 1 pad in 8 is watched, a shield at the start, FROG Mark 1 pays x2 to x4. Hood: 3 in 16, x4 to x8. Cypherpunk: 1 in 4, x8 to x16. Banking early pays the stake times a multiplier that grows with each risky pad opened.

## 3. Who can do what

| Actor | Can | Cannot |
|---|---|---|
| Player | Play, bank, forfeit, read their own balance | See any Watcher before stepping on it |
| Anyone | Deliver a decryption with its proof, clear a stuck hop, publish a finished marsh, verify a run | Forge a result: the KMS signatures are checked onchain |
| Owner (the game wallet) | Set the price of a run, collect what players paid, close the season | Read or change a marsh, a stake or a balance |
| Site operator | Run the faucet endpoint and the account store | Play for a player without their key, except for signed-in accounts (see below) |
| Zama KMS (9 of 13) | Decrypt what the contract marked decryptable | Decrypt anything else |

**Trust assumptions.** The confidentiality of a marsh rests on the Zama coprocessors and the KMS threshold. The public layout of sanctuaries and shards uses `block.prevrandao`, which a validator could bias; it carries no secret. For players who sign in, the site stores their game key encrypted on the server so the same frog follows them across devices: for those players the operator could, in principle, play in their place. Players who do not sign in keep their key only in their browser.

## 4. Economy and anti-farming

- Mosquitos are in-game points with no monetary value. A new player gets 1,000.
- The first run is free. Later runs cost `runPrice` (0.001 Sepolia ETH), paid to the contract. Sepolia ETH is test money.
- 5 paid runs a day. One free run a day for sharing a result. One free run for the inviter when an invited friend pays for a first run, up to 10 friends: a fake friend costs as much as the free run it earns.
- Pond XP (5 to 10 per risky pad, a bonus for crossing, 50 for a right quiz answer) is a progress number. It does not rank the ladder.
- The faucet endpoint funds a new key once, with a small amount, and limits new keys per IP address and per hour.

## 5. Known limits

- **Speed.** Each hop needs a transaction and a public decryption, so a move takes 10 to 20 seconds. Batching several pads per transaction is the next step.
- **Honour system.** The share bonus is not checked against X. Quiz answers are graded by the page, because a contract cannot grade an answer without publishing it.
- **Identity.** A new identity is free, so one person can hold several frogs. Season prizes need an account, an X handle that the winner proves is theirs, and a manual check of the winners.
- **Stake privacy is temporary.** The stake is hidden during the run and public after it. This is a choice: it makes the ladder meaningful. The balance stays private.
- **Testnet.** The contract is not audited and is not meant to hold value.
