// Keeps the game's gas money in a wallet of its own, apart from the wallet that deployed (and owns) the contract.
//   node faucet.js new          create the faucet wallet (once). The key stays in .faucet.json on this computer.
//   node faucet.js status       show both balances
//   node faucet.js fund 0.15    send 0.15 Sepolia ETH from the deployer wallet to the faucet
//   node faucet.js topup        refill the faucet to 0.15 when it is under 0.05 (what the scheduled job runs)
// The faucet address comes from .faucet.json (local) or faucet.json (public address only, in the repo).
// The deployer key comes from DEPLOYER_KEY or ../contracts/.burner.json. No key is ever printed.
const fs = require('fs'), path = require('path');
const { ethers } = require('ethers');
const FILE = path.join(__dirname, '.faucet.json'), PUBLIC = path.join(__dirname, 'faucet.json');
const BURNER = path.join(__dirname, '..', 'contracts', '.burner.json');
const RPC = process.env.SEPOLIA_RPC || 'https://ethereum-sepolia-rpc.publicnode.com';
const provider = new ethers.JsonRpcProvider(RPC, Number(process.env.CHAIN_ID || 11155111), { staticNetwork: true });
const ok = k => /^0x[0-9a-fA-F]{64}$/.test(k || '');
const read = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return {}; } };
const eth = v => Number(ethers.formatEther(v)).toFixed(4) + ' ETH';
const TARGET = ethers.parseEther(process.env.FAUCET_TARGET || '0.15'), LOW = ethers.parseEther(process.env.FAUCET_LOW || '0.05');

async function main() {
  const [cmd, amount] = process.argv.slice(2);
  if (cmd === 'new') {
    if (ok(read(FILE).privateKey)) { console.log('Faucet wallet already exists: ' + new ethers.Wallet(read(FILE).privateKey).address); return; }
    const w = ethers.Wallet.createRandom();
    fs.writeFileSync(FILE, JSON.stringify({ address: w.address, privateKey: w.privateKey }, null, 2) + '\n', { mode: 0o600 });
    fs.writeFileSync(PUBLIC, JSON.stringify({ address: w.address }, null, 2) + '\n');
    console.log('Faucet wallet created: ' + w.address + '\nIts key is in .faucet.json (this folder, not shared, not in git). Its address is in faucet.json.\nNext: node faucet.js fund 0.15');
    return;
  }
  const local = read(FILE).privateKey;
  const faucet = ok(local) ? new ethers.Wallet(local).address : read(PUBLIC).address;
  if (!faucet || !ethers.isAddress(faucet)) { console.log('No faucet wallet yet. Run: node faucet.js new'); process.exitCode = 1; return; }
  const dk = ok((process.env.DEPLOYER_KEY || '').trim()) ? process.env.DEPLOYER_KEY.trim() : read(BURNER).privateKey;
  const deployer = ok(dk) ? new ethers.Wallet(dk, provider) : null;
  const show = async () => { console.log('faucet    ' + faucet + '  ' + eth(await provider.getBalance(faucet))); if (deployer) console.log('deployer  ' + deployer.address + '  ' + eth(await provider.getBalance(deployer.address))); };
  // The gas is estimated, not fixed: Sepolia's cost for a plain transfer is no longer always 21000.
  const send = async value => { const tx = await deployer.sendTransaction({ to: faucet, value }); console.log('sending ' + eth(value) + ' … ' + tx.hash); await tx.wait(); };
  if (cmd === 'fund' || cmd === 'topup') {
    if (!deployer) { console.log('No deployer key: set DEPLOYER_KEY or add ../contracts/.burner.json'); process.exitCode = 1; return; }
    if (cmd === 'fund') {
      const value = ethers.parseEther(String(amount || ''));
      if (value <= 0n || value > ethers.parseEther('1')) throw new Error('Give an amount between 0 and 1, for example: node faucet.js fund 0.15');
      await send(value);
    } else {
      const bal = await provider.getBalance(faucet);
      if (bal >= LOW) console.log('Faucet holds ' + eth(bal) + ': no top-up needed.');
      else if ((await provider.getBalance(deployer.address)) < TARGET - bal + ethers.parseEther('0.02')) { console.log('The deployer wallet is too low to refill the faucet. It needs Sepolia ETH.'); process.exitCode = 1; }
      else await send(TARGET - bal);
    }
    return show();
  }
  if (cmd === 'status' || !cmd) return show();
  console.log('Commands: new | status | fund <amount> | topup');
}
main().catch(e => { console.error(e.shortMessage || e.message); process.exitCode = 1; });
