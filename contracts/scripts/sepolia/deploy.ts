import * as fs from "fs";
import * as path from "path";
import { ethers, network } from "hardhat";

async function main() {
  const [deployer] = await ethers.getSigners();
  const balance = await ethers.provider.getBalance(deployer.address);
  console.log(`network ${network.name} deployer ${deployer.address} balance ${ethers.formatEther(balance)} ETH`);
  const game = await (await ethers.getContractFactory("HoodUp")).deploy();
  await game.waitForDeployment();
  const address = await game.getAddress();
  console.log(`HoodUp deployed at ${address}`);
  // Remembered in web/deployed.json: the website reads the contract address from that file.
  fs.writeFileSync(path.join(__dirname, "..", "..", "..", "web", "deployed.json"), JSON.stringify({ network: network.name, address, deployer: deployer.address, at: new Date().toISOString() }, null, 2) + "\n");
  console.log("Saved to web/deployed.json");
  console.log(`Start the game locally:\n  cd ../web && node dev.js`);
  console.log(`Play a full round from the terminal:\n  HOODUP=${address} npx hardhat run scripts/sepolia/play.ts --network ${network.name}`);
  console.log(`Verify the source:\n  npx hardhat verify --network ${network.name} ${address}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
