// Minimal JSON-RPC client with endpoint rotation and bounded retries.
// Read-only chain access for audits; transaction sending lives in relay.mjs (ethers).

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function rpcOnce(url, method, params, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: ctrl.signal,
    });
    if (res.status === 429 || res.status >= 500) {
      const err = new Error(`rpc ${res.status} from ${url}`);
      err.retryable = true;
      throw err;
    }
    const json = await res.json();
    if (json.error) {
      const err = new Error(`rpc error: ${json.error.message || JSON.stringify(json.error).slice(0, 200)}`);
      err.rpcError = json.error;
      throw err;
    }
    return json.result;
  } finally {
    clearTimeout(timer);
  }
}

/** Call a JSON-RPC method, rotating across the network's endpoints on retryable failures. */
export async function rpc(net, method, params = [], { timeoutMs = 15000, attempts = 4 } = {}) {
  let lastErr = null;
  for (let i = 0; i < attempts; i++) {
    const url = net.rpcs[i % net.rpcs.length];
    try {
      return await rpcOnce(url, method, params, timeoutMs);
    } catch (e) {
      lastErr = e;
      if (e.rpcError) throw e; // a real chain-level answer (e.g. revert) is not retryable
      await sleep(600 * (i + 1));
    }
  }
  throw lastErr || new Error("rpc failed");
}

export const getBlockNumber = async net => Number(BigInt(await rpc(net, "eth_blockNumber")));
export const getCode = (net, address) => rpc(net, "eth_getCode", [address, "latest"]);
export const getStorageAt = (net, address, slot) => rpc(net, "eth_getStorageAt", [address, slot, "latest"]);
export const getBalance = async (net, address) => BigInt(await rpc(net, "eth_getBalance", [address, "latest"]));
export const getTxCount = async (net, address) => Number(BigInt(await rpc(net, "eth_getTransactionCount", [address, "latest"])));
export const getTransaction = (net, hash) => rpc(net, "eth_getTransactionByHash", [hash]);
export const getReceipt = (net, hash) => rpc(net, "eth_getTransactionReceipt", [hash]);

/** eth_call that returns null instead of throwing when the call reverts. */
export async function tryCall(net, to, data) {
  try {
    const out = await rpc(net, "eth_call", [{ to, data }, "latest"]);
    return out && out !== "0x" ? out : null;
  } catch {
    return null;
  }
}

/** GET JSON from a public API (explorers, Sourcify). Returns null on any failure. */
export async function getJson(url, { timeoutMs = 15000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: { Accept: "application/json" }, signal: ctrl.signal });
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
