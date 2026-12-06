// Read-only access to the contract for the site's endpoints.
const { ethers } = require('ethers');
const saved = require('../deployed.json');

const RPC = process.env.SEPOLIA_RPC || 'https://ethereum-sepolia-rpc.publicnode.com';
const CHAIN = Number(process.env.CHAIN_ID || 11155111);
const ADDRESS = process.env.HOODUP_ADDRESS || saved.address || '';
const ABI = [
  'function playerCount() view returns (uint256)',
  'function runCount() view returns (uint256)',
  'function seasonClosed() view returns (bool)',
  'function gamesLeft(address) view returns (uint32)',
  'function activeRun(address) view returns (uint256)',
  'function ladder(uint256 from, uint256 count) view returns (tuple(address player, string name, string handle, uint32 runs, uint32 arrivals, uint32 xp)[])',
  'function profileOf(address) view returns (tuple(string name, string handle, address referrer, uint32 runs, uint32 arrivals, uint32 xp, uint32 bonusGames, uint8 referrals, uint32 day, uint8 usedToday, bool shared))',
];
function provider() {
  const fr = new ethers.FetchRequest(RPC); fr.timeout = 8000; fr.setThrottleParams({ maxAttempts: 2 });
  return new ethers.JsonRpcProvider(fr, CHAIN, { staticNetwork: true });
}
const game = () => new ethers.Contract(ADDRESS, ABI, provider());
module.exports = { ethers, ADDRESS, provider, game };
