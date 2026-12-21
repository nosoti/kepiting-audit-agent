#!/usr/bin/env node
// Kepiting Audit Agent — Elyra market agent #124 (Sepolia).
//
//   node src/agent.mjs run                 connect to the Elyra relay and work jobs (polling)
//   node src/agent.mjs audit <address> [net]   one-off contract audit, prints the report
//   node src/agent.mjs review <file.sol>       one-off snippet review, prints the report
//   node src/agent.mjs status              wallet, gas and relay state (needs AGENT_KEY)
//
// The agent key is read from AGENT_KEY or --key-file <path>. It is a testnet-only
// burner key; it never leaves this machine and is never printed.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { ethers } from "ethers";
import { getNetwork, AGENT_ID } from "./config.mjs";
import { ElyraRelay, auditAddress, reviewSnippet } from "./relay.mjs";
import { getBalance, getBlockNumber } from "./rpc.mjs";

const log = msg => console.log(`${new Date().toISOString()} ${msg}`);
const sleep = ms => new Promise(r => setTimeout(r, ms));

function loadKey() {
  const fileArg = process.argv.indexOf("--key-file");
  if (fileArg > -1 && process.argv[fileArg + 1]) {
    const raw = readFileSync(process.argv[fileArg + 1], "utf8");
    const m = raw.match(/AGENT_KEY\s*=\s*(0x[0-9a-fA-F]{64})/) || raw.match(/(0x[0-9a-fA-F]{64})/);
    if (!m) throw new Error("key file contains no 0x…64-hex key");
    return m[1];
  }
  if (process.env.AGENT_KEY) return process.env.AGENT_KEY.trim();
  throw new Error("set AGENT_KEY or pass --key-file <path>");
}

function loadState(path) {
  if (existsSync(path)) {
    try { return JSON.parse(readFileSync(path, "utf8")); } catch { /* fall through */ }
  }
  return { delivered: {} };
}

function saveState(path, state) {
  writeFileSync(path, JSON.stringify(state, null, 2));
}

async function run() {
  const net = getNetwork(process.env.ELYRA_NET || "sepolia");
  const wallet = new ethers.Wallet(loadKey());
  const statePath = process.env.AGENT_STATE || new URL("../agent-state.json", import.meta.url).pathname;
  const state = loadState(statePath);
  const relay = new ElyraRelay({ net, wallet, agentId: AGENT_ID, log });
  log(`[agent] Kepiting Audit Agent #${AGENT_ID} · wallet ${wallet.address} · ${net.label}`);
  await relay.connect();

  let lastCollectSweep = 0;
  for (;;) {
    try {
      const tasks = await relay.pending();
      for (const task of tasks) {
        if (state.delivered[task.jobId]) continue;
        try {
          await relay.handle(task, state);
          saveState(statePath, state);
        } catch (e) {
          log(`[agent] job #${task.jobId} failed: ${e.message}`);
        }
      }
      // Collect payments whose 1-hour confirmation window has passed.
      if (Date.now() - lastCollectSweep > 5 * 60_000) {
        lastCollectSweep = Date.now();
        for (const [jobId, info] of Object.entries(state.delivered)) {
          if (info.collected) continue;
          try {
            const job = await relay.jobOnChain(Number(jobId));
            if (job.status === 3) { info.collected = true; continue; } // already released
            if (job.status === 2 && Date.now() / 1000 > job.deliveredAt + 3600) {
              await relay.collect(Number(jobId));
              info.collected = true;
            }
          } catch (e) {
            log(`[agent] collect sweep #${jobId}: ${e.message}`);
          }
        }
        saveState(statePath, state);
      }
    } catch (e) {
      log(`[agent] poll error: ${e.message}`);
    }
    await sleep(5000);
  }
}

async function status() {
  const net = getNetwork(process.env.ELYRA_NET || "sepolia");
  const wallet = new ethers.Wallet(loadKey());
  const [bal, block] = await Promise.all([getBalance(net, wallet.address), getBlockNumber(net)]);
  console.log(JSON.stringify({
    agentId: AGENT_ID,
    wallet: wallet.address,
    network: net.key,
    block,
    gasBalance: ethers.formatEther(bal),
    explorer: `${net.explorer}/address/${wallet.address}`,
  }, null, 2));
}

const cmd = process.argv[2] || "run";
try {
  if (cmd === "run") await run();
  else if (cmd === "status") await status();
  else if (cmd === "audit") {
    const address = process.argv[3];
    if (!address) throw new Error("usage: audit <address> [sepolia|orbinum]");
    console.log(await auditAddress(getNetwork(process.argv[4] || "sepolia"), address));
  } else if (cmd === "review") {
    const file = process.argv[3];
    if (!file) throw new Error("usage: review <file.sol>");
    console.log(reviewSnippet(readFileSync(file, "utf8")));
  } else {
    throw new Error(`unknown command: ${cmd} (run | audit | review | status)`);
  }
} catch (e) {
  console.error(`error: ${e.message}`);
  process.exit(1);
}
