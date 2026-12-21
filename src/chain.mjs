// On-chain introspection: what the contract IS, measured from the chain itself.
// Every fact returned here carries its evidence (block number, slot, tx hash).
import { ethers } from "ethers";
import { EIP1967 } from "./config.mjs";
import { getBlockNumber, getCode, getStorageAt, getBalance, getTxCount, tryCall, getJson } from "./rpc.mjs";

const ZERO = "0x0000000000000000000000000000000000000000";

export function slotToAddress(slotValue) {
  if (!slotValue || slotValue === "0x") return null;
  const addr = "0x" + slotValue.slice(-40).toLowerCase();
  return addr === ZERO ? null : ethers.getAddress(addr);
}

function decodeString(hex) {
  if (!hex) return null;
  try {
    const [s] = ethers.AbiCoder.defaultAbiCoder().decode(["string"], hex);
    return s;
  } catch {
    // bytes32-encoded name/symbol (older tokens)
    try {
      const raw = ethers.getBytes(hex);
      const text = new TextDecoder().decode(raw.slice(0, 32)).replace(/\0+$/, "").trim();
      return text || null;
    } catch {
      return null;
    }
  }
}

const callData = sig => ethers.id(sig).slice(0, 10);

/** Function selectors worth knowing about, computed from their signatures. */
export const SELECTOR_SIGNATURES = [
  "owner()", "transfer(address,uint256)", "transferFrom(address,address,uint256)", "approve(address,uint256)",
  "mint(address,uint256)", "mint(uint256)", "burn(uint256)", "burnFrom(address,uint256)",
  "pause()", "unpause()", "paused()", "blacklist(address)", "setBlacklist(address,bool)",
  "setFee(uint256)", "setTax(uint256)", "setMaxTx(uint256)", "setMaxWallet(uint256)",
  "withdraw()", "rescueTokens(address)", "upgradeTo(address)", "upgradeToAndCall(address,bytes)",
  "renounceOwnership()", "transferOwnership(address)", "totalSupply()", "balanceOf(address)",
];

export function scanSelectors(bytecode) {
  const code = (bytecode || "0x").toLowerCase();
  const found = [];
  for (const sig of SELECTOR_SIGNATURES) {
    const sel = callData(sig).slice(2);
    if (code.includes(sel)) found.push(sig);
  }
  return found;
}

/** Probe a contract address: code, proxy slots, ERC-20 metadata, owner, creation facts. */
export async function probeContract(net, address) {
  const addr = ethers.getAddress(address);
  const blockNumber = await getBlockNumber(net);
  const code = await getCode(net, addr);
  const isContract = !!code && code !== "0x";
  const out = {
    address: addr,
    network: net.key,
    blockNumber,
    isContract,
    codeSize: isContract ? (code.length - 2) / 2 : 0,
    codeHash: isContract ? ethers.keccak256(code) : null,
    proxy: { implementation: null, admin: null, beacon: null },
    erc20: null,
    owner: null,
    ownerCallReverted: false,
    selectors: [],
    creation: null,
    deployer: null,
  };
  if (!isContract) return out;

  const [impl, admin, beacon] = await Promise.all([
    getStorageAt(net, addr, EIP1967.implementation).catch(() => null),
    getStorageAt(net, addr, EIP1967.admin).catch(() => null),
    getStorageAt(net, addr, EIP1967.beacon).catch(() => null),
  ]);
  out.proxy = {
    implementation: slotToAddress(impl),
    admin: slotToAddress(admin),
    beacon: slotToAddress(beacon),
  };

  out.selectors = scanSelectors(code);

  const [nameHex, symbolHex, decimalsHex, supplyHex, ownerHex] = await Promise.all([
    tryCall(net, addr, callData("name()")),
    tryCall(net, addr, callData("symbol()")),
    tryCall(net, addr, callData("decimals()")),
    tryCall(net, addr, callData("totalSupply()")),
    tryCall(net, addr, callData("owner()")),
  ]);
  if (supplyHex) {
    let supply = null;
    try { supply = ethers.AbiCoder.defaultAbiCoder().decode(["uint256"], supplyHex)[0]; } catch { /* ignore */ }
    let decimals = null;
    try { decimals = Number(ethers.AbiCoder.defaultAbiCoder().decode(["uint8"], decimalsHex)[0]); } catch { /* ignore */ }
    out.erc20 = {
      name: decodeString(nameHex),
      symbol: decodeString(symbolHex),
      decimals,
      totalSupply: supply !== null ? supply.toString() : null,
      totalSupplyFormatted:
        supply !== null && decimals !== null ? ethers.formatUnits(supply, decimals) : null,
    };
  }
  if (ownerHex) {
    out.owner = slotToAddress(ownerHex);
  } else {
    out.ownerCallReverted = true;
  }

  // Creation facts from the explorer API (best effort; absence is reported, not hidden).
  const info = await getJson(`${net.blockscoutApi}/addresses/${addr}`);
  if (info && (info.creation_transaction_hash || info.creator_address_hash)) {
    out.creation = {
      txHash: info.creation_transaction_hash || null,
      creator: info.creator_address_hash || null,
    };
    if (out.creation.txHash) {
      const txInfo = await getJson(`${net.blockscoutApi}/transactions/${out.creation.txHash}`);
      if (txInfo && txInfo.block_number) out.creation.block = txInfo.block_number;
    }
    if (out.creation.block) out.creation.ageBlocks = blockNumber - out.creation.block;
    if (out.creation.creator) {
      const [bal, nonce] = await Promise.all([
        getBalance(net, out.creation.creator).catch(() => null),
        getTxCount(net, out.creation.creator).catch(() => null),
      ]);
      out.deployer = {
        address: out.creation.creator,
        balanceWei: bal !== null ? bal.toString() : null,
        txCount: nonce,
      };
    }
  }
  return out;
}
