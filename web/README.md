# The site

Static pages in `public/`, the built game in `public/play/`, and serverless functions in `api/`.

| Endpoint | What it does |
|---|---|
| `/api/config` | The contract address the pages should use |
| `/api/status` | Contract, game wallet and its balance, players and runs |
| `/api/fuel` | Sends gas to a new player key |
| `/api/ladder` | The public ladder, read from the contract |
| `/api/auth` | Sign in with Google or an email code |
| `/api/profile` | A signed-in player's stats, run history and contact details |
| `/api/admin` | Deploys the bundled contract once; owner actions for the admin |

## Environment variables

| Name | Needed | What it is |
|---|---|---|
| `BLOB_READ_WRITE_TOKEN` | yes | Set by Vercel when the private Blob store is connected. Holds accounts, the game wallet key and the contract address. |
| `GOOGLE_CLIENT_ID` | for Google sign-in | Public OAuth client ID. |
| `ADMIN_EMAIL` | for admin actions | The Google account that may collect payments and set the price. |
| `RESEND_API_KEY`, `MAIL_FROM` | for email sign-in | Mail sender for sign-in codes. |
| `SESSION_SECRET` | recommended | Signs sessions and encrypts stored keys. Derived from the Blob token if unset. |
| `SEPOLIA_RPC`, `PUBLIC_RPC` | optional | Other RPC endpoints. `PUBLIC_RPC` is sent to browsers and must be keyless. |
| `HOODUP_ADDRESS`, `HOUSE_KEY` | optional | Override the contract address and the game wallet key. |
| `FUEL_DRIP`, `FUEL_FREE_RUNS`, `FUEL_NEW_PER_IP` | optional | Faucet tuning. |

## Local

```
npm install
node dev.js        # http://localhost:5173, files under .data/ stand in for the Blob store
```
