// Running the game without a terminal.
//   ensure: anyone may ask. It only makes sure the contract version that ships with this site is deployed, once.
//   status, collect, price, gift, close: the admin only (the account whose email is ADMIN_EMAIL, signed in for real).
// Owner actions are sent by the game wallet, which owns the contract it deployed.
const { ethers, provider, game, address } = require('../lib/chain');
const { ensure } = require('../lib/deploy');
const { houseKey } = require('../lib/house');
const S = require('../lib/session');

module.exports = async (req, res) => {
  const b = S.guard(req, res); if (!b) return;
  const fail = (c, e) => res.status(c).json({ error: e });
  try {
    if (b.action === 'ensure') return res.status(200).json(await ensure());
    const me = S.who(req), admin = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    if (!me || me.test || !admin || me.email !== admin) return fail(403, 'Admins only.');
    const key = await houseKey(); if (!key) return fail(503, 'The game wallet is not ready.');
    const wallet = new ethers.Wallet(key, provider()), g = (await game()).connect(wallet), at = await address();
    if (b.action === 'status') {
      const [owner, price, closed, held, bal, players, runs] = await Promise.all([g.owner(), g.runPrice(), g.seasonClosed(), wallet.provider.getBalance(at), wallet.provider.getBalance(wallet.address), g.playerCount(), g.runCount()]);
      return res.status(200).json({ contract: at, wallet: wallet.address, owns: owner === wallet.address, runPrice: ethers.formatEther(price), seasonClosed: closed, held: ethers.formatEther(held), walletEth: ethers.formatEther(bal), players: Number(players), runs: Number(runs) });
    }
    let tx = null;
    if (b.action === 'collect') tx = await g.withdraw();
    else if (b.action === 'price') { const v = String(b.price || ''); if (!/^\d{1,3}(\.\d{1,6})?$/.test(v)) return fail(400, 'Give a price in ETH, like 0.001.'); tx = await g.setRunPrice(ethers.parseEther(v)); }
    else if (b.action === 'gift') {   // test ETH from the game wallet to a frog, so the admin can test paid runs
      if (!ethers.isAddress(String(b.to || ''))) return fail(400, 'Give a frog address.');
      const amount = ethers.parseEther('0.01'), bal = await wallet.provider.getBalance(wallet.address);
      if (bal < amount * 5n) return fail(400, 'The game wallet is too low to give ETH away.');
      tx = await wallet.sendTransaction({ to: ethers.getAddress(String(b.to)), value: amount, gasLimit: 300000n });
    }
    else if (b.action === 'close') { if (b.confirm !== 'close the season') return fail(400, 'Type the confirmation.'); tx = await g.closeSeason(); }
    else return fail(400, 'Bad request.');
    return res.status(200).json({ ok: true, tx: tx.hash });
  } catch (e) {
    console.error('admin failed:', e && (e.code || e.shortMessage || e.name || 'error'));
    return fail(502, 'That did not go through: ' + String((e && (e.shortMessage || e.code)) || 'error').slice(0, 120));
  }
};
