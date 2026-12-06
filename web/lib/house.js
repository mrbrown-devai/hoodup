// The game wallet (the "house"): it pays the gas for players. Testnet ETH only.
// Nobody types or sees its key. The first time the site needs it, the server makes a fresh key, encrypts it and
// keeps it in the private store; after that every instance reads the same one. HOUSE_KEY, if set, wins.
const { ethers } = require('ethers');
const S = require('./session');
const store = require('./store');

const PATH = 'secrets/house.json';
let cached = null;
async function houseKey() {
  if (process.env.HOUSE_KEY) return process.env.HOUSE_KEY.trim();
  if (cached) return cached;
  if (!store.available() || !S.ready()) return null;
  let doc = await store.read(PATH);
  if (!doc) {
    const fresh = ethers.Wallet.createRandom();
    // create-if-absent: if two instances race, one write wins and both then read the winner
    try { await store.create(PATH, { address: fresh.address, key: S.seal(fresh.privateKey), createdAt: new Date().toISOString() }); } catch (e) { }
    doc = await store.read(PATH);
  }
  if (!doc || !doc.key) return null;
  cached = S.open(doc.key);
  return cached;
}
module.exports = { houseKey };
