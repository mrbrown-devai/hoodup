// Tells the page where the game lives: the contract this site deployed (or HOODUP_ADDRESS, or deployed.json).
// PUBLIC_RPC is optional and must be a keyless public endpoint: everything returned here is visible to every visitor.
const { address } = require('../lib/chain');
module.exports = async (req, res) => {
  res.setHeader('cache-control', 'public, max-age=20');
  res.status(200).json({ address: (await address().catch(() => null)) || null, rpc: process.env.PUBLIC_RPC || null, chainId: 11155111 });
};
