# Hood Up security review

Date: 2 December 2026. Scope: `contracts/HoodUp.sol`, the web host (`api/fuel.js`, `api/config.js`, `dev.js`), the browser code that talks to the chain, and the npm dependencies of both folders.

Method: three independent reviewers (contract, server and dependencies, browser), each working read-only. Their findings were then checked and fixed. The contract fixes are covered by the test suite (18 tests on the FHEVM mock). The server fixes were tested against a local node. The browser fixes were tested against a stand-in chain. Nothing in this review ran against Sepolia.

Status: testnet game. Mosquitos are free points with no monetary value.

## Fixed

### Contract

| # | Severity | Issue | Fix |
| --- | --- | --- | --- |
| C1 | High | Risk-free payout: the always-safe shore row counted toward the bank multiplier (up to 4.6x with zero risk), and the season score added the whole payout, so the ladder measured the number of runs. | Only pads that could have held a Watcher raise the bank multiplier. The score counts profit. |
| C2 | High | `authorize()` needed no consent from the session address, so anyone could capture a new player key for good. | Session keys removed. The web game never used them. |
| C3 | High | `closeSeason()` looped over every player in one transaction. Enough accounts made the reveal impossible. | `closeSeason()` only sets a flag. `revealScores(from, to)` is paged and open to anyone. |
| C4 | Medium | Referral reward on any first run, even a zero-stake bust, with no cap: unlimited runs on one identity. | Reward only when the invited player first reaches FROG Mark 1, at most 10 friends per inviter. |
| C5 | Medium | A hop whose decryption never arrived locked the player forever. | `forfeit()`: the player at any time, anyone after 10 minutes on a pending hop. |
| C6 | Low | A run finished after the season close wrote a score nobody could read. | Scores written after the close are made public at once. |
| C7 | Low | A contract caller could preview the public layout and revert until it liked it. | `seal` rejects contract callers. |
| C8 | Low | Pond XP could be farmed at zero risk and zero stake. | XP only for risky pads, only in runs not busted. Minimum stake of 10. |
| C10 | Info | A shield hit revealed the count around the Watcher pad. | The count is zeroed on ciphertext when the pad is a Watcher. |

### Server

| # | Severity | Issue | Fix |
| --- | --- | --- | --- |
| S1 | High | The gas endpoint was an open faucet: any address, limited only per IP in memory. A handful of IPs could empty the wallet in under a minute. | Gas only for a brand-new key (3 per network address per day) or a registered player with runs left. Hourly cap, and a cap counted onchain that holds across instances. |
| S2 | Medium | Any website could make its visitors' browsers call the endpoint. | Same-origin and JSON-only checks. |
| S3 | Medium | The gas limit of a top-up was estimated, so a hostile recipient contract could make the house pay for millions of gas. | Fixed 21000 gas, key addresses only. |
| S4 | Medium | Parallel requests collided on the nonce or double-sent to one address. | One send at a time, one top-up in flight per address, limit slots reserved before sending. |
| S5 | Medium | RPC trouble hung the function, and the RPC was called before any limit. | 8 second timeout, 2 attempts, per-IP request limit before any RPC call. |
| S6 | Medium | `/api/config` exposed `SEPOLIA_RPC`, which may carry a provider key. | Browsers get `PUBLIC_RPC` only. |
| S7 | Low | Errors echoed internals, nothing was logged, a typo in a setting disabled a limit, the local server listened on every interface, Hardhat fell back to the public test mnemonic on Sepolia. | All fixed. |

### Browser

| # | Severity | Issue | Fix |
| --- | --- | --- | --- |
| B1 | Medium | URL parameters could point the live site at a fake chain, another contract or another RPC, and show a fake verified win. | Production builds contain no stand-in chain and read no overrides. The address comes from the host only. Fees are capped. |
| B2 | Medium | The Zama SDK and WASM loaded from a CDN with no integrity check, next to the player key. | Self-hosted on our origin. |
| B3 | Medium | Sends could collide on the nonce, and a failed background proof soft-locked the run. | Sends are serialised. A missing proof is delivered again before the next move. Confirmations time out. One tab at a time. |
| B4 | Medium | The verify box could show green ticks for checks that had not happened. | Each line states only what was checked. The recheck now covers numbers, exposed Watchers and safe pads, uses the chain's record, and compares it with what the screen showed. |
| B5 | Medium | The player key was lost silently when storage failed, with no backup. | The game refuses to start if the key cannot be kept. Backup and restore are in the Ladder screen. |
| B6 | Medium | The ladder read only the first 500 players. | Reads every page. |
| B7 | Low | An HTML sink in the verify box, a global debug handle exposing the wallet, an unencoded invite link. | DOM nodes only, no debug handle in production, encoded link. |

### Dependencies

| Folder | Before | After | Note |
| --- | --- | --- | --- |
| web | 2 high | 0 | One advisory in `ws`, pulled in by `ethers`. Not reachable: no WebSocket is ever opened. Pinned to the patched release anyway. |
| contracts | 56 (2 critical, 18 high) | 36 (0 critical, 0 high) | Developer tooling only. Nothing here runs on a server or in a browser. The rest are low and moderate advisories in Hardhat's own dependencies. |

Never run `npm audit fix --force` in either folder: it downgrades `ethers` or jumps to Hardhat 3 and breaks the project.

## Still open

- **Sybil identities.** Players have no wallet, so a new identity is free: 5 new runs, 1,000 new mosquitos. The daily limit and referrals bind honest players only. Before any reward tied to the ladder, winners must prove an X account or link a wallet. Not built.
- **The faucet can still be bled slowly.** Fresh IPs each get 3 new keys a day. The caps bound the rate, not the total. Keep little in the faucet wallet.
- **Name squatting and unverified X handles.** Anyone can take a name first or type any handle.
- **The share bonus is on the honour system.**
- **No Content-Security-Policy yet.** It needs testing against the live SDK (WASM, workers) before it can be switched on.
- **Player key in browser storage.** Any script on the same origin can read it, so the game needs its own subdomain.
- **Layout randomness.** The public layout uses `block.prevrandao`, which a block proposer can bias by one bit. The Watchers use Zama's encrypted randomness and are not affected.
- **Not verified here:** real gas use and fees on Sepolia, the relayer's confirmation policy before it serves a decryption, and how the production coprocessor keeps random draws secret. These rest on the Zama Protocol.
