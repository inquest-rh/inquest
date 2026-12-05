// The fresh chain every check runs on: Robinhood Chain's id, a fixed start time, no forking, no network.
module.exports = {
  solidity: "0.8.24",
  paths: { sources: "./contracts", tests: "./hh-unused", cache: "./data/hh-cache", artifacts: "./data/hh-artifacts" },
  networks: {
    hardhat: {
      chainId: 4663,
      hardfork: "cancun",
      initialDate: "2026-01-01T00:00:00Z",
      blockGasLimit: 30_000_000,
      allowUnlimitedContractSize: false,
      allowBlocksWithSameTimestamp: true,
      loggingEnabled: false,
      accounts: { mnemonic: "test test test test test test test test test test test junk", count: 4, accountsBalance: "100000000000000000000000" }
    }
  }
};
