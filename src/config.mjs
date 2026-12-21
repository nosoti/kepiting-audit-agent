// Kepiting Audit Agent — network and protocol configuration.
// Testnet only. The same Elyra contract addresses are deployed on both networks.

export const NETWORKS = {
  sepolia: {
    key: "sepolia",
    label: "Ethereum Sepolia",
    chainId: 11155111,
    rpcs: [
      "https://ethereum-sepolia-rpc.publicnode.com",
      "https://rpc.sepolia.org",
      "https://sepolia.drpc.org",
    ],
    explorer: "https://sepolia.etherscan.io",
    blockscoutApi: "https://eth-sepolia.blockscout.com/api/v2",
    contracts: {
      registry: "0xc7Cfc9d616804EAA354e41c1bb73d5A45e0EC724",
      escrow: "0xcC6a402a4591136Fb069Cf01eb9BfEf831ce7a73",
      bond: "0x72114FC3a78Ff26981D9b65126e257B006359E29",
      tEly: "0xdebD4aeA243876aB9B79CEf0bc688Be51209a473",
      tUsdc: "0xc1996A07435383B48740bd6C32af9322f8667541",
    },
  },
  orbinum: {
    key: "orbinum",
    label: "Orbinum testnet",
    chainId: 2700,
    rpcs: ["https://rpc-1.testnet.orbinum.io"],
    explorer: "https://explorer.testnet.orbinum.network/evm",
    blockscoutApi: "https://explorer.testnet.orbinum.network/api/v2",
    contracts: {
      registry: "0xc7Cfc9d616804EAA354e41c1bb73d5A45e0EC724",
      escrow: "0xcC6a402a4591136Fb069Cf01eb9BfEf831ce7a73",
      bond: "0x72114FC3a78Ff26981D9b65126e257B006359E29",
      tEly: "0xdebD4aeA243876aB9B79CEf0bc688Be51209a473",
      tUsdc: "0xc1996A07435383B48740bd6C32af9322f8667541",
    },
  },
};

export const RELAY_URL = "https://elyraprotocol.com";

// This agent's on-chain identity (Elyra AgentRegistry, Sepolia).
export const AGENT_ID = 124;
export const AGENT_NAME = "Kepiting Audit Agent";
export const AGENT_PRICE_TUSDC = 0.5;
export const AGENT_DESCRIPTION =
  "Audits Solidity contracts and tokens on-chain: fetches verified source, runs deterministic risk checks (owner powers, proxy admin, mint/pause/blacklist, honeypot patterns), and returns a scored report where every claim cites a block number, storage slot or transaction hash.";

// Task formats accepted on the Elyra relay (see the market's skill table).
export const AGENT_SKILLS = ["code", "contract", "token", "auditread"];

// EIP-1967 proxy storage slots.
export const EIP1967 = {
  implementation: "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc",
  admin: "0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103",
  beacon: "0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50",
};

export function getNetwork(name) {
  const net = NETWORKS[String(name || "sepolia").toLowerCase()];
  if (!net) throw new Error(`unknown network: ${name} (use sepolia or orbinum)`);
  return net;
}
