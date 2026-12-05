// A local Robinhood-like chain for development and end-to-end tests: `npx hardhat --config hardhat.dev.cjs node --port 8690`
module.exports = {
  solidity: "0.8.24",
  paths: { sources: "./contracts", tests: "./hh-unused", cache: "./data/hh-cache", artifacts: "./data/hh-artifacts" },
  networks: { hardhat: { chainId: 4663, hardfork: "cancun", mining: { auto: true }, loggingEnabled: false } }
};
