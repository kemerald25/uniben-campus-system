import { network } from "hardhat";
import { keccak256, toBytes, type Address } from "viem";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

// Get __dirname equivalent in ES modules
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Deployment script for ResultRegistry contract
 * Deploys to Base Sepolia testnet or mainnet
 */
async function main() {
  console.log("🚀 Starting deployment...\n");

  const { viem } = await network.connect();
  const [deployer] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();

  console.log("📍 Network Information:");
  console.log("   Chain ID:", await publicClient.getChainId());
  console.log("   Deployer:", deployer.account.address);
  console.log("   Deployer:", deployer.account.address);

  // Check balance
  const balance = await publicClient.getBalance({
    address: deployer.account.address
  });
  console.log("   Account Balance:", Number(balance) / 1e18, "ETH\n");

  if (balance === 0n) {
    throw new Error("❌ Deployer account has no funds! Please fund your account first.");
  }

  // Admin address (deployer by default, can be changed)
  const adminAddress: Address = deployer.account.address;

  console.log("⚙️  Contract Configuration:");
  console.log("   Admin Address:", adminAddress);
  console.log("");

  // Deploy ResultRegistry
  console.log("📝 Deploying ResultRegistry contract...");

  const resultRegistry = await viem.deployContract("ResultRegistry", [adminAddress]);

  console.log("\n✅ ResultRegistry deployed successfully!");
  console.log("📋 Contract Address:", resultRegistry.address);

  // Wait for deployment confirmation
  console.log("\n⏳ Waiting for deployment confirmation...");
  await new Promise(resolve => setTimeout(resolve, 5000));

  // Verify roles
  console.log("\n🔍 Verifying roles setup...");

  try {
    const ADMIN_ROLE = await resultRegistry.read.ADMIN_ROLE();
    const REGISTRAR_ROLE = await resultRegistry.read.REGISTRAR_ROLE();
    const DEFAULT_ADMIN_ROLE = await resultRegistry.read.DEFAULT_ADMIN_ROLE();

    const hasAdminRole = await resultRegistry.read.hasRole([ADMIN_ROLE, adminAddress]);
    const hasRegistrarRole = await resultRegistry.read.hasRole([REGISTRAR_ROLE, adminAddress]);
    const hasDefaultAdmin = await resultRegistry.read.hasRole([DEFAULT_ADMIN_ROLE, adminAddress]);

    console.log("\n✅ Contract State:");
    console.log("   Admin Role:", hasAdminRole ? "✅" : "❌");
    console.log("   Registrar Role:", hasRegistrarRole ? "✅" : "❌");
    console.log("   Default Admin Role:", hasDefaultAdmin ? "✅" : "❌");
  } catch (error) {
    console.log("\n⚠️  Note: Contract verification will be available shortly after block confirmation");
    console.log("   You can verify the contract manually on BaseScan");
  }

  console.log("\n✨ Deployment completed successfully!\n");
  console.log("📋 Summary:");
  console.log("   Contract:", resultRegistry.address);
  console.log("   Network: Base Sepolia Testnet");
  console.log("   Explorer:", `https://sepolia.basescan.org/address/${resultRegistry.address}`);

  // Get current block number
  const blockNumber = await publicClient.getBlockNumber();

  // Create deployment summary object
  const deploymentSummary = {
    network: "base-sepolia",
    chainId: await publicClient.getChainId(),
    contractAddress: resultRegistry.address,
    deployer: deployer.account.address,
    adminAddress: adminAddress,
    timestamp: new Date().toISOString(),
    blockNumber: blockNumber.toString(),
    roles: {
      ADMIN_ROLE: await resultRegistry.read.ADMIN_ROLE().catch(() => null),
      REGISTRAR_ROLE: await resultRegistry.read.REGISTRAR_ROLE().catch(() => null),
      DEFAULT_ADMIN_ROLE: await resultRegistry.read.DEFAULT_ADMIN_ROLE().catch(() => null),
    },
    explorer: `https://sepolia.basescan.org/address/${resultRegistry.address}`,
    verifyCommand: `npx hardhat verify --network base-sepolia ${resultRegistry.address} ${adminAddress}`
  };

  // Save deployment summary to JSON file
  const deploymentsDir = path.join(__dirname, "../deployments");

  // Create deployments directory if it doesn't exist
  if (!fs.existsSync(deploymentsDir)) {
    fs.mkdirSync(deploymentsDir, { recursive: true });
  }

  // Save with timestamp
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filename = `base-sepolia-${timestamp}.json`;
  const filepath = path.join(deploymentsDir, filename);
  fs.writeFileSync(filepath, JSON.stringify(deploymentSummary, null, 2));

  // Also save as latest
  const latestFilepath = path.join(deploymentsDir, "base-sepolia-latest.json");
  fs.writeFileSync(latestFilepath, JSON.stringify(deploymentSummary, null, 2));

  console.log("\n📄 Deployment summary saved to:");
  console.log("   -", filepath);
  console.log("   -", latestFilepath);

  console.log("\n💡 Next Steps:");
  console.log("1. Verify contract on Basescan:");
  console.log(`   npx hardhat verify --network base-sepolia ${resultRegistry.address} ${adminAddress}`);
  console.log("\n2. Grant registrar role to backend service:");
  console.log(`   await contract.write.grantRegistrarRole(["0x..."])`);
  console.log("\n3. Test the contract:");
  console.log(`   npx hardhat test`);
  console.log("\n4. Integrate with frontend:");
  console.log(`   Contract ABI: artifacts/contracts/ResultRegistry.sol/ResultRegistry.json`);
  console.log(`   Contract Address: ${resultRegistry.address}`);

  // Optional: Store result for testing
  if (process.env.STORE_TEST_RESULT === "true") {
    console.log("\n🧪 Storing test result...");
    const resultHash = keccak256(toBytes("A-4.0-2024"));
    const hash = await resultRegistry.write.storeResultHash([
      "CSC/2020/001",
      "CSC301",
      "2024/2025-1",
      resultHash
    ]);
    await publicClient.waitForTransactionReceipt({ hash });
    console.log("✅ Test result stored!");
  }

  console.log("\n🎉 Deployment complete!\n");

  return resultRegistry;
}

// Execute deployment
main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("\n❌ Deployment failed:");
    console.error(error);
    process.exit(1);
  });