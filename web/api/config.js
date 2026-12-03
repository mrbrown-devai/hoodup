// Tells the page where the game lives: the address saved by the last contract deploy (web/deployed.json), unless
// HOODUP_ADDRESS overrides it. PUBLIC_RPC is optional and must be a keyless public endpoint: everything returned
// here is visible to every visitor.
const saved = require('../deployed.json');
module.exports = (req, res) => {
  res.setHeader('cache-control', 'public, max-age=60');
  res.status(200).json({ address: process.env.HOODUP_ADDRESS || saved.address || null, rpc: process.env.PUBLIC_RPC || null, chainId: 11155111 });
};
