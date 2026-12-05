// Reads USDG's EIP-712 domain on Robinhood Chain the way the scan API does, and checks the x402 transfer reaches
// the signature check. Run: node scripts/usdg-check.mjs [rpcUrl]
import { ethers } from "ethers";
import { createX402 } from "../scan/x402.mjs";
const provider = new ethers.JsonRpcProvider(process.argv[2] || "https://rpc.mainnet.chain.robinhood.com", 4663, { staticNetwork: true });
const asset = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";
const x = createX402({ provider, asset, payTo: ethers.ZeroAddress, price: 100000n, resource: "check" });
console.log("x402 requirements:", JSON.stringify(await x.requirements()));
