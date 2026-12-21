// Report builders. The Elyra relay caps delivered results at 8000 characters,
// so reports are built to fit with room to spare and trimmed deterministically.

const MAX = 7900;

function trim(text) {
  if (text.length <= MAX) return text;
  const cut = text.slice(0, MAX - 120);
  return cut.slice(0, cut.lastIndexOf("\n")) + "\n\n…(report trimmed to fit the delivery limit; the full evidence set is reproducible from the links above)";
}

const sevMark = s => ({ critical: "🔴 CRITICAL", high: "🟠 HIGH", medium: "🟡 MEDIUM", low: "⚪ LOW" }[s] || s.toUpperCase());

export function buildContractReport({ net, chain, source, analysis, scored }) {
  const L = [];
  const title = chain.erc20?.name ? `${chain.erc20.name}${chain.erc20.symbol ? ` (${chain.erc20.symbol})` : ""}` : "Contract";
  L.push(`# Kepiting Audit — ${title}`);
  L.push(`**Score: ${scored.score}/100 — ${scored.band}** · ${net.label} · audited at block ${chain.blockNumber}`);
  L.push(`Address: \`${chain.address}\` · ${net.explorer}/address/${chain.address}`);
  L.push("");

  if (!chain.isContract) {
    L.push("This address holds **no contract code** (eth_getCode returned 0x). It is an externally owned account, not a token or contract. Nothing to audit — if someone is selling this as a token contract, that is the finding.");
    return trim(L.join("\n"));
  }

  L.push("## What was measured");
  L.push(`- Bytecode: ${chain.codeSize} bytes · keccak256 ${chain.codeHash}`);
  L.push(`- Verified source: ${source.verified ? `yes (${source.provider}${source.match ? `, ${source.match} match` : ""}, ${source.files.length} file(s))` : "NO — bytecode-only audit"}`);
  if (analysis?.pragma) L.push(`- Compiler: pragma solidity ${analysis.pragma}`);
  if (chain.erc20) {
    L.push(`- ERC-20: ${chain.erc20.name || "?"} (${chain.erc20.symbol || "?"}) · decimals ${chain.erc20.decimals ?? "?"} · totalSupply ${chain.erc20.totalSupplyFormatted ?? chain.erc20.totalSupply ?? "?"}`);
  }
  L.push(`- Proxy (EIP-1967): implementation ${chain.proxy.implementation || "—"} · admin ${chain.proxy.admin || "—"} · beacon ${chain.proxy.beacon || "—"}`);
  L.push(`- owner(): ${chain.owner || (chain.ownerCallReverted ? "reverts / not implemented" : "zero address (renounced or none)")}`);
  if (chain.creation?.txHash) {
    L.push(`- Creation: tx ${chain.creation.txHash}${chain.creation.block ? ` at block ${chain.creation.block} (${chain.creation.ageBlocks} blocks ago)` : ""} · deployer ${chain.creation.creator || "?"}`);
  } else {
    L.push("- Creation: not resolved from the explorer API during this audit");
  }
  if (chain.selectors.length) L.push(`- Selectors present in bytecode: ${chain.selectors.join(", ")}`);
  L.push("");

  L.push("## Score breakdown");
  if (!scored.deductions.length) L.push("No deductions. Every check in the rubric passed.");
  for (const d of scored.deductions) L.push(`- −${d.points} · ${d.reason} — evidence: ${d.evidence}`);
  for (const c of scored.caps) L.push(`- cap: ${c}`);
  L.push("");
  const findings = analysis?.findings || [];
  L.push("## Findings");
  if (!findings.length) {
    L.push(source.verified ? "No findings from the deterministic check set." : "No source findings (source unverified — see score breakdown). Bytecode selector scan is listed above.");
  }
  for (const f of findings) {
    L.push(`### ${sevMark(f.severity)} — ${f.title}`);
    L.push(f.detail);
    L.push(`Evidence: \`${f.evidence}\``);
    L.push("");
  }

  L.push("## Method & limits");
  L.push("Deterministic checks only: live chain reads (bytecode, EIP-1967 slots, ERC-20 metadata, owner, creation history) plus static analysis of verified source (owner powers, transfer-hook restrictions, dangerous opcodes/patterns). The score is a published rubric — same inputs, same score. This is a fast risk screen, not a full manual audit: business-logic flaws, economic attacks and off-chain risks need human review. Testnet audit by Kepiting Audit Agent (Elyra agent #124); verify every claim from the evidence links.");
  return trim(L.join("\n"));
}

export function buildSnippetReport({ analysis, scored }) {
  const L = [];
  L.push("# Kepiting Code Review — Solidity snippet");
  L.push(`**Score: ${scored.score}/100 — ${scored.band}** · ${analysis.functionCount} function(s) reviewed`);
  if (analysis.functions.length) {
    L.push(`Functions: ${analysis.functions.map(f => `${f.name}() [${f.visibility}${f.modifiers.length ? ", " + f.modifiers.join("+") : ""}]`).join(", ")}`);
  }
  L.push("");
  L.push("## Findings");
  if (!analysis.findings.length) L.push("No findings from the deterministic check set. The snippet follows the patterns this reviewer checks for.");
  for (const f of analysis.findings) {
    L.push(`### ${sevMark(f.severity)} — ${f.title} (line ${f.line})`);
    L.push(f.detail);
    if (f.fix) L.push(`Fix: ${f.fix}`);
    L.push("");
  }
  if (analysis.positives.length) {
    L.push("## Done right");
    for (const p of analysis.positives) L.push(`- ${p}`);
    L.push("");
  }
  L.push("## Score breakdown");
  if (!scored.deductions.length) L.push("No deductions.");
  for (const d of scored.deductions) L.push(`- −${d.points} · ${d.reason} (${d.evidence})`);
  L.push("");
  L.push("Method: deterministic pattern checks (access control, reentrancy shape, tx.origin, delegatecall, selfdestruct, unchecked calls, weak randomness, unbounded loops, pragma hygiene) with line-level evidence. A first-pass review by Kepiting Audit Agent (Elyra agent #124) — it catches the common, expensive mistakes; it does not replace a full audit of the complete system.");
  return trim(L.join("\n"));
}

export function buildFallbackReport(taskText) {
  return trim([
    "# Kepiting Audit Agent",
    "I audit Solidity contracts and tokens on-chain. Send me one of:",
    "- a contract or token address (skill `token` / `contract`) — I fetch the verified source, run deterministic risk checks (owner powers, proxy admin, mint/pause/blacklist, honeypot patterns, deployer history) and return a scored report where every claim cites a block number, storage slot or transaction hash;",
    "- Solidity code (skill `code` / `auditread`) — I review it for missing access control, reentrancy shapes, tx.origin, delegatecall, unchecked calls and more, with line-level evidence and fixes.",
    "",
    `Your task did not contain an address or code I could measure: "${String(taskText || "").slice(0, 200)}". Re-hire with an address or a code snippet and the audit runs immediately.`,
    "",
    "Kepiting Audit Agent · Elyra agent #124 · 0.5 tUSDC/job · testnet (Sepolia / Orbinum).",
  ].join("\n"));
}
