// The site deploys its own contract. The compiled contract ships with the site (lib/HoodUp.json); the first request
// after a new version goes live sends the deployment from the game wallet, and the address is kept in the private
// store. Nobody runs a script or holds a deployer key. A lock in the store makes sure it happens once.
const { ethers, provider, refresh } = require('./chain');
const { houseKey } = require('./house');
const store = require('./store');
const { abi, bytecode } = require('./HoodUp.json');

const BUILD = ethers.id(bytecode).slice(2, 18);        // names this exact contract code
const CONFIG = 'config/contract.json', LOCK = 'config/deploy-' + BUILD + '.json';

async function ensure() {
  const cfg = await store.read(CONFIG);
  if (cfg && cfg.build === BUILD && ethers.isAddress(cfg.address)) return { address: cfg.address, build: BUILD, state: 'live' };
  const p = provider();
  let job = await store.read(LOCK);
  if (job && !job.hash && Date.now() - job.at > 120000) { await store.remove(LOCK); job = null; }   // a send that never happened
  if (!job) {
    const key = await houseKey(); if (!key) return { state: 'no wallet', build: BUILD };
    try { await store.create(LOCK, { at: Date.now() }); } catch (e) { return { state: 'starting', build: BUILD }; }
    const wallet = new ethers.Wallet(key, p);
    const tx = await new ethers.ContractFactory(abi, bytecode, wallet).getDeployTransaction();
    const gas = await p.estimateGas({ ...tx, from: wallet.address });
    const sent = await wallet.sendTransaction({ ...tx, gasLimit: gas * 12n / 10n });
    job = { at: Date.now(), hash: sent.hash }; await store.write(LOCK, job);
  }
  if (!job.hash) return { state: 'starting', build: BUILD };
  const r = await p.getTransactionReceipt(job.hash);
  if (!r) return { state: 'deploying', tx: job.hash, build: BUILD };
  if (r.status !== 1 || !r.contractAddress) return { state: 'failed', tx: job.hash, build: BUILD };
  await store.write(CONFIG, { address: r.contractAddress, build: BUILD, tx: job.hash, block: r.blockNumber, at: new Date().toISOString() });
  refresh();
  return { address: r.contractAddress, build: BUILD, state: 'live', fresh: true };
}
module.exports = { ensure, BUILD };
