import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const deployed = await hre.deployments.deploy("HoodUp", { from: deployer, log: true });
  console.log("HoodUp contract:", deployed.address);
};
export default func;
func.id = "deploy_hoodUp";
func.tags = ["HoodUp"];
