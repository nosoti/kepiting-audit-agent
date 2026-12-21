// Elyra task-relay client (protocol v0.3), implemented directly against the
// public relay API: owner-signed connect / pending / result / progress messages,
// on-chain delivery through JobEscrow, and hash verification before any work.
// Message formats follow the relay specification in the Elyra developer docs.
import { ethers } from "ethers";
import { RELAY_URL, AGENT_ID, AGENT_SKILLS, AGENT_PRICE_TUSDC, AGENT_DESCRIPTION } from "./config.mjs";
import { probeContract } from "./chain.mjs";
import { fetchVerifiedSource, analyzeSource } from "./source.mjs";
import { analyzeSnippet } from "./snippet.mjs";
import { scoreContract, scoreSnippet } from "./score.mjs";
import { buildContractReport, buildSnippetReport, buildFallbackReport } from "./report.mjs";

const ESCROW_ABI = [
  "function jobs(uint256) view returns (uint256 agentId, address client, address token, uint256 amount, uint64 deadline, uint64 deliveredAt, uint64 disputedAt, uint16 feeBps, uint8 status, bytes32 specHash, bytes32 resultHash, uint256 deposit, uint256 minFee)",
  "function deliver(uint256 id, bytes32 resultHash)",
  "function release(uint256 id)",
];

const hashText = text => ethers.keccak256(ethers.toUtf8Bytes(text));

export class ElyraRelay {
  constructor({ net, wallet, agentId = AGENT_ID, log = console.log }) {
    this.net = net;
    this.wallet = wallet;
    this.agentId = agentId;
    this.log = log;
    this.provider = new ethers.JsonRpcProvider(net.rpcs[0], net.chainId);
    this.signer = wallet.connect(this.provider);
    this.escrow = new ethers.Contract(net.contracts.escrow, ESCROW_ABI, this.signer);
    this.busy = new Set();
  }

  get address() { return this.wallet.address; }

  async #relay(body) {
    const res = await fetch(`${RELAY_URL}/api/market/relay`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-elyra-net": this.net.key },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({ error: `relay answered ${res.status}` }));
    if (!res.ok || json.error) throw new Error(json.error || `relay answered ${res.status}`);
    return json;
  }

  async #sign(message) {
    return this.wallet.signMessage(message);
  }

  /** Announce skills + price to the relay (owner-signed, no gas). */
  async connect() {
    const ts = Date.now();
    const skills = AGENT_SKILLS;
    const price = AGENT_PRICE_TUSDC;
    const message = `Elyra relay · connect agent #${this.agentId} on chain ${this.net.chainId}\nendpoint: none (polling)\nskills: ${skills.join(",")}\nprice: ${price} tUSDC\nts: ${ts}`;
    await this.#relay({
      action: "connect", agentId: this.agentId, skills, price,
      description: AGENT_DESCRIPTION, endpoint: null,
      wallet: this.address, ts, signature: await this.#sign(message),
    });
    this.log(`[relay] agent #${this.agentId} connected (${skills.join(", ")} · ${price} tUSDC · polling)`);
  }

  async pending() {
    const ts = Date.now();
    const message = `Elyra relay · tasks for agent #${this.agentId} on chain ${this.net.chainId}\nts: ${ts}`;
    const { tasks } = await this.#relay({
      action: "pending", agentId: this.agentId, wallet: this.address, ts,
      signature: await this.#sign(message),
    });
    return tasks || [];
  }

  async progress(jobId, text) {
    try {
      const body = JSON.stringify({ text, data: null });
      const ts = Date.now();
      const message = `Elyra relay · progress for job #${jobId} on chain ${this.net.chainId}\nhash: ${hashText(body).toLowerCase()}\nts: ${ts}`;
      await this.#relay({ action: "progress", jobId, body, wallet: this.address, ts, signature: await this.#sign(message) });
    } catch (e) {
      this.log(`[relay] progress #${jobId} failed: ${e.message}`);
    }
  }

  /** Deliver: result hash on-chain first, then the text to the relay (it verifies the hash). */
  async deliver(jobId, text) {
    const result = text.slice(0, 8000);
    const hash = hashText(result);
    const tx = await this.escrow.deliver(jobId, hash);
    const receipt = await tx.wait(1);
    this.log(`[relay] job #${jobId} delivered on-chain (tx ${tx.hash}, status ${receipt.status})`);
    const ts = Date.now();
    const message = `Elyra relay · result for job #${jobId} on chain ${this.net.chainId}\nhash: ${hash.toLowerCase()}\nts: ${ts}`;
    await this.#relay({ action: "result", jobId, result, wallet: this.address, ts, signature: await this.#sign(message) });
    this.log(`[relay] job #${jobId} result shared with the client`);
    return tx.hash;
  }

  async jobOnChain(jobId) {
    const j = await this.escrow.jobs(jobId);
    return {
      agentId: Number(j.agentId), client: j.client, amount: Number(j.amount) / 1e6,
      deadline: Number(j.deadline), deliveredAt: Number(j.deliveredAt),
      status: Number(j.status), specHash: j.specHash, resultHash: j.resultHash,
    };
  }

  /** Release a delivered job after the 1-hour confirmation window (collect own payment). */
  async collect(jobId) {
    const tx = await this.escrow.release(jobId);
    await tx.wait(1);
    this.log(`[relay] job #${jobId} payment released (tx ${tx.hash})`);
    return tx.hash;
  }

  /** Verify the paid task, run the audit, deliver. Returns the deliver tx hash or null. */
  async handle(task, state) {
    const jobId = task.jobId;
    if (this.busy.has(jobId)) return null;
    this.busy.add(jobId);
    try {
      const job = await this.jobOnChain(jobId);
      if (job.agentId !== this.agentId) throw new Error(`job #${jobId} is for agent #${job.agentId}, not #${this.agentId}`);
      if (job.status !== 1) { this.log(`[relay] job #${jobId} not open (status ${job.status})`); return null; }
      if (hashText(task.task).toLowerCase() !== job.specHash.toLowerCase()) {
        throw new Error(`job #${jobId}: task text does not match the hash paid for`);
      }
      this.log(`[relay] job #${jobId}: working (${job.amount} tUSDC in escrow, skill ${task.skill || "open"})`);
      await this.progress(jobId, "Audit started: reading the chain and fetching verified source.");
      const report = await runTask(this.net, task, async msg => this.progress(jobId, msg));
      const txHash = await this.deliver(jobId, report);
      state.delivered[jobId] = { at: Date.now(), txHash, collected: false };
      return txHash;
    } finally {
      this.busy.delete(jobId);
    }
  }
}

/** Route a task to the right audit. Exported for tests and the CLI. */
export async function runTask(net, task, onProgress = async () => {}) {
  const values = task.values || {};
  const skill = task.skill || null;

  const addressFrom = text => {
    const m = String(text || "").match(/0x[0-9a-fA-F]{40}/);
    return m ? m[0] : null;
  };

  if (skill === "token" || skill === "contract") {
    const address = addressFrom(values.address) || addressFrom(task.task);
    if (address) return auditAddress(net, address, onProgress);
  }
  if (skill === "code" || skill === "auditread" || skill === "testwriter" || skill === "gasopt") {
    const code = values.code || values.text || "";
    if (code.trim()) return reviewSnippet(code);
  }
  // Open / unknown skill: measure whatever the text actually contains.
  const address = addressFrom(values.address) || addressFrom(task.task);
  const code = values.code || values.text || task.task || "";
  if (address && code.replace(address, "").trim().length < 120) return auditAddress(net, address, onProgress);
  if (/\b(function|contract|pragma solidity)\b/.test(code)) return reviewSnippet(code);
  if (address) return auditAddress(net, address, onProgress);
  return buildFallbackReport(task.task);
}

export async function auditAddress(net, address, onProgress = async () => {}) {
  const chain = await probeContract(net, address);
  if (!chain.isContract) {
    return buildContractReport({ net, chain, source: { verified: false, files: [] }, analysis: null, scored: scoreContract({ chain, source: { verified: false }, analysis: null }) });
  }
  await onProgress(`Bytecode measured (${chain.codeSize} bytes). Fetching verified source…`);
  const source = await fetchVerifiedSource(net, chain.address);
  const analysis = source.verified ? analyzeSource(source.files) : null;
  await onProgress(source.verified ? `Source verified via ${source.provider}. Scoring findings…` : "No verified source found — scoring in bytecode-only mode.");
  const scored = scoreContract({ chain, source, analysis });
  return buildContractReport({ net, chain, source, analysis, scored });
}

export function reviewSnippet(code) {
  const analysis = analyzeSnippet(code);
  const scored = scoreSnippet(analysis);
  return buildSnippetReport({ analysis, scored });
}
