// Public health check: which contract the site uses and whether the faucet wallet can still pay for players.
// Addresses and a balance only. Nothing here is secret.
const { ethers } = require('ethers');
const { address } = require('../lib/chain');
const { BUILD } = require('../lib/deploy');
const { houseKey } = require('../lib/house');
const RPC = process.env.SEPOLIA_RPC || 'https://ethereum-sepolia-rpc.publicnode.com';

module.exports = async (req, res) => {
  res.setHeader('cache-control', 'public, max-age=30');
  const out = { contract: (await address().catch(() => null)) || null, build: BUILD, faucet: null, faucetEth: null, faucetLow: null, players: null, runs: null, ok: false };
  try {
    const fr = new ethers.FetchRequest(RPC); fr.timeout = 8000; fr.setThrottleParams({ maxAttempts: 2 });
    const provider = new ethers.JsonRpcProvider(fr, 11155111, { staticNetwork: true });
    const key = await houseKey().catch(() => null);
    if (key) {
      out.faucet = new ethers.Wallet(key).address;
      const bal = await provider.getBalance(out.faucet);
      out.faucetEth = Number(ethers.formatEther(bal)).toFixed(4);
      out.faucetLow = bal < ethers.parseEther('0.05');
    }
    if (out.contract) {
      const game = new ethers.Contract(out.contract, ['function playerCount() view returns (uint256)', 'function runCount() view returns (uint256)'], provider);
      const [players, runs] = await Promise.all([game.playerCount(), game.runCount()]);
      out.players = Number(players); out.runs = Number(runs);
    }
    out.ok = !!out.contract && !!out.faucet && out.faucetLow === false;
  } catch (e) { out.error = 'Could not reach Sepolia.'; }
  res.status(200).json(out);
};
