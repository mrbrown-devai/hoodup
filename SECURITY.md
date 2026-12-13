# Security notes

Hood Up runs on Sepolia and holds nothing of value. These notes say what was reviewed, what was fixed, and what is still open.

## Reviewed

The contract, the faucet endpoint and the game client were reviewed in three passes before launch. The account system (sign-in, profiles, stored game keys) was reviewed separately when it was added.

## How the main risks are handled

- **Forged game results.** Every decrypted value enters the contract with KMS signatures, checked by `FHE.checkSignatures`. A test covers a forged result.
- **Reading the map early.** The marsh is never decryptable before the run ends. A test checks that decryption is refused during a run.
- **Layout shopping.** `seal` rejects contract callers. See the 7702 note in docs/DESIGN.md.
- **Draining the game wallet.** `/api/fuel` sends gas only to a key that has never been used (a small fixed amount, limited per IP address and per hour) or to a player finishing a run. It never pays for a player who has already had their free run. The gas of each transfer is estimated and capped.
- **Keys.** The game wallet key is generated on the server, stored encrypted in a private store, and never shown. Player keys stay in the browser; for signed-in players a copy is stored encrypted so the frog follows the account.
- **Sessions.** Signed, HttpOnly, SameSite cookies. State-changing endpoints accept same-origin JSON only.
- **Other players' text.** Names and handles are always written as text, never as HTML.
- **Owner actions from the site.** Only the account whose email is `ADMIN_EMAIL`, signed in with Google, can collect payments or change the price.

## Still open

- Email-code sign-in is not switched on for the public. Before it is, the code attempt counter must be made atomic.
- Signing out does not revoke a session cookie that was copied elsewhere; cookies expire after 30 days.
- The key that encrypts stored player keys is derived from the store's own token unless `SESSION_SECRET` is set.
- There is no Content-Security-Policy header yet.
- Deleting an account is done on request, not by a button.
- One person can hold several frogs. Prize winners are checked by hand.

## Reporting

Message @FrogMark1 on X.
