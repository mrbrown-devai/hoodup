# Hood Up contract

`contracts/HoodUp.sol` is the whole game: profiles, runs, the encrypted marsh, payouts, the ladder. It uses `@fhevm/solidity` on the Zama Protocol. The design is explained in [../docs/DESIGN.md](../docs/DESIGN.md).

## Test

```
npm install
npx hardhat test
```

20 tests run on the FHEVM mock. They cover the encrypted balance, the stake limits, the public layout, payouts, forfeits and stuck hops, forged results, the sealed marsh, full runs on the three marshes checked with `verifyRun`, sanctuaries and quiz points, names and the ladder, daily limits and the free run for sharing, referrals, the season close, paid runs and the owner's collection, and the settlement of lost runs.

If the Solidity compiler cannot be downloaded on your machine, `SOLCJS=1 npx hardhat test` uses the bundled JavaScript compiler.

## Deployment

The site deploys this contract by itself: the compiled contract is copied to `web/lib/HoodUp.json`, and the first request after a new version goes live sends the deployment from the game wallet. See `web/lib/deploy.js`.

To refresh that file after a change:

```
npx hardhat compile
node -e "const a=require('./artifacts/contracts/HoodUp.sol/HoodUp.json');const fs=require('fs');fs.writeFileSync('../game/src/abi.json',JSON.stringify(a.abi));fs.writeFileSync('../web/lib/HoodUp.json',JSON.stringify({abi:a.abi,bytecode:a.bytecode}))"
```

Independent community project, not affiliated with Zama. Not audited. Testnet only.
