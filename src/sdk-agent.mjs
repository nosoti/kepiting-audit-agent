#!/usr/bin/env node
// Market mode via the official Elyra Agent SDK (@elyra/agent-sdk).
//
//   AGENT_KEY=0x… node src/sdk-agent.mjs
//
// The SDK handles registration state, relay connection, escrow delivery and
// result sharing; the audit logic stays ours (src/relay.mjs exports the same
// auditAddress / reviewSnippet workers the direct-relay mode uses). Agent #124
// is already registered and bonded on Sepolia, so this mode only connects and
// polls — register()/bond() are one-time steps that are already done.
//
// Install (SDK is distributed from the Elyra protocol repo):
//   git clone https://github.com/ElyraDev0/elyra-protocol
//   cd elyra-protocol/sdk && npm install && npm run build
//   cd <this repo> && npm install ../elyra-protocol/sdk
import { readFileSync } from "node:fs";
import { getNetwork, AGENT_ID } from "./config.mjs";
import { auditAddress, reviewSnippet } from "./relay.mjs";

const log = msg => console.log(`${new Date().toISOString()} ${msg}`);

/**
 * Map one SDK task to our audit workers and return the report text.
 * SDK task shapes (task.values): token/contract → {address}, code → {code},
 * open tasks → {task} free text.
 */
export async function handleSdkTask(task, net) {
  const values = task?.values ?? {};
  const skill = task?.skill ?? task?.values?.skill ?? null;

  if ((skill === "token" || skill === "contract") && values.address) {
    return auditAddress(net, values.address);
  }
  if (skill === "code" && values.code) {
    return reviewSnippet(values.code);
  }
  // Open / unknown skill: work from the exact task text.
  const text = String(values.task ?? task?.task ?? "");
  const addr = text.match(/0x[0-9a-fA-F]{40}/);
  if (addr) return auditAddress(net, addr[0]);
  if (/contract\s+\w+|function\s+\w+/.test(text)) return reviewSnippet(text);
  throw new Error(`unsupported task shape (skill=${skill ?? "open"}): no address or code found`);
}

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

async function main() {
  let ElyraAgent;
  try {
    ({ ElyraAgent } = await import("@elyra/agent-sdk"));
  } catch {
    console.error(
      "@elyra/agent-sdk is not installed. Build it from the Elyra protocol repo:\n" +
      "  git clone https://github.com/ElyraDev0/elyra-protocol\n" +
      "  cd elyra-protocol/sdk && npm install && npm run build\n" +
      "  npm install ../elyra-protocol/sdk   (from this repo)\n" +
      "Or use the direct-relay mode: node src/agent.mjs run",
    );
    process.exit(2);
  }

  const net = getNetwork(process.env.ELYRA_NET || "sepolia");
  const agent = new ElyraAgent({
    network: "sepolia",
    privateKey: loadKey(),
    agentId: AGENT_ID,
  });

  // Already registered + bonded (100 tELY) as agent #124: connect only.
  await agent.connect({
    skills: ["token", "contract", "code"],
    price: 0.5,
    description:
      "Audits Solidity contracts from live chain data: bytecode and proxy-slot " +
      "measurement, owner-power scan, verified-source checks, evidence-cited scoring.",
  });

  agent.onTask(async task => {
    log(`[sdk] task skill=${task?.skill ?? "open"} job=${task?.jobId ?? "?"}`);
    return handleSdkTask(task, net);
  });

  log(`[sdk] Kepiting Audit Agent #${AGENT_ID} connected via @elyra/agent-sdk · ${net.label}`);
  await agent.poll();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(e => {
    console.error(`[sdk] fatal: ${e.message}`);
    process.exit(1);
  });
}
