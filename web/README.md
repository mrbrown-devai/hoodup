# Hood Up web

- `public/index.html`: the game, one self-contained file (production build: no test code, no URL overrides).
- `public/sdk/`: Zama's relayer SDK 0.4.1 and its WASM, served from our own origin instead of a CDN.
- `api/config.js`: tells the page the contract address (from `deployed.json`, written by the contract deploy).
- `api/status.js`: public health check: contract, faucet balance, players, runs.
- `api/fuel.js`: lets the game's own wallet send a little Sepolia ETH to a player's browser key.

That is what lets people play with no wallet: the browser creates a player key, the game wallet pays the gas, and every encryption, transaction and decryption happens without a popup.

## Local test

```bash
npm install
node dev.js          # contract address from deployed.json, game wallet from .faucet.json or ../contracts/.burner.json
```

Open http://localhost:5173. The server listens on 127.0.0.1 only.

## Host (Vercel)

Environment variables:

| Variable | Needed | What it is |
| --- | --- | --- |
| `HOODUP_ADDRESS` | no | Overrides the contract address in `deployed.json`. |
| `HOUSE_KEY` | yes | Private key of the faucet wallet. Mark it Sensitive, Production only. |
| `SEPOLIA_RPC` | no | RPC used by the server only. May carry a provider key. |
| `PUBLIC_RPC` | no | Keyless RPC given to browsers. Everything in `/api/config` is public. |
| `FUEL_DRIP`, `FUEL_FLOOR`, `FUEL_NEW_PER_IP`, `FUEL_PER_HOUR`, `FUEL_ASKS_PER_IP`, `FUEL_RECENT_CAP` | no | Faucet limits. Defaults: 0.02, 0.03, 2 a day, 60, 40, 45. |

`HOUSE_KEY` rules:

- Use a wallet made only for this. Never the key that deployed the contract: that key owns the contract and can close the season.
- Keep little in it (0.1 to 0.15 test ETH) and top it up by hand. The endpoint gives ETH away by design, the limits only slow abuse down.

Who gets gas: a brand-new key once (2 new keys per network address per day), then registered players who still have runs left or a run in progress. Transfers are plain 21000-gas sends to key addresses only.

## The faucet wallet

```bash
node faucet.js new          # once: creates .faucet.json here, prints the address only
node faucet.js fund 0.15    # moves 0.15 test ETH from the deployer wallet to the faucet
node faucet.js status       # both balances
node faucet.js topup        # refill to 0.15 when under 0.05 (the scheduled job runs this)
```

`dev.js` uses `.faucet.json` when it exists. For the host, copy the `privateKey` from `.faucet.json` into `HOUSE_KEY` yourself. The file is ignored by git and by Vercel uploads.

Use a dedicated subdomain. The player key lives in the browser's storage for the site's origin, so the game must not share an origin with other scripts.
