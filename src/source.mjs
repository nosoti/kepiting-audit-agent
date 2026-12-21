// Verified-source retrieval and static analysis.
// Sources: Sourcify v2 first, Blockscout as fallback. If neither has the source,
// the audit runs in bytecode-only mode and says so in the report.
import { getJson } from "./rpc.mjs";

export async function fetchVerifiedSource(net, address) {
  const sourcify = await getJson(
    `https://sourcify.dev/server/v2/contract/${net.chainId}/${address}?fields=sources,abi,compilation,match`
  );
  if (sourcify && sourcify.sources) {
    const files = Object.entries(sourcify.sources)
      .map(([path, v]) => ({ path, content: typeof v === "string" ? v : v?.content || "" }))
      .filter(f => f.content);
    if (files.length) {
      return { verified: true, provider: "Sourcify", match: sourcify.match || null, files, abi: sourcify.abi || null };
    }
  }
  const bs = await getJson(`${net.blockscoutApi}/smart-contracts/${address}`);
  if (bs && bs.source_code) {
    const files = [{ path: bs.file_path || "Contract.sol", content: bs.source_code }];
    if (Array.isArray(bs.additional_sources)) {
      for (const s of bs.additional_sources) files.push({ path: s.file_path, content: s.source_code });
    }
    return { verified: true, provider: "Blockscout", match: null, files, abi: bs.abi || null };
  }
  return { verified: false, provider: null, match: null, files: [], abi: null };
}

const OWNER_POWER_PATTERNS = [
  { id: "mint", re: /\bmint\s*\(/, label: "mint", severity: "high" },
  { id: "pause", re: /\bpause\s*\(|\b_pause\s*\(|whenNotPaused/, label: "pause transfers", severity: "medium" },
  { id: "blacklist", re: /blacklist|blocklist|isBlacklisted|_blacklisted/i, label: "blacklist addresses", severity: "high" },
  { id: "fee-setter", re: /set(Fee|Tax|BuyFee|SellFee|MarketingFee)\w*\s*\(/i, label: "change transfer fees/tax", severity: "medium" },
  { id: "limits-setter", re: /set(MaxTx|MaxWallet|MaxTransaction)\w*\s*\(/i, label: "change max-tx / max-wallet limits", severity: "medium" },
  { id: "withdraw", re: /\bwithdraw\w*\s*\(|rescue\w*\s*\(|sweep\w*\s*\(/i, label: "withdraw / rescue funds", severity: "medium" },
  { id: "trading-switch", re: /tradingEnabled|enableTrading|setTrading|tradingOpen/i, label: "switch trading on/off", severity: "high" },
  { id: "upgrade", re: /upgradeTo(AndCall)?\s*\(|_authorizeUpgrade/, label: "upgrade the implementation", severity: "high" },
];

const RISK_PATTERNS = [
  { id: "selfdestruct", re: /selfdestruct\s*\(/, severity: "critical", title: "selfdestruct present", detail: "The contract can destroy itself and force-send its balance. Holders depend on the owner never calling it." },
  { id: "delegatecall", re: /\.delegatecall\s*\(/, severity: "high", title: "delegatecall present", detail: "delegatecall runs foreign code in this contract's storage context. Safe only behind a fixed, audited target (proxies); dangerous with user-controlled targets." },
  { id: "tx-origin", re: /tx\.origin/, severity: "high", title: "tx.origin used", detail: "tx.origin-based authorization can be phished through an intermediary contract. msg.sender checks are the safe pattern." },
  { id: "weak-randomness", re: /blockhash\s*\(|block\.timestamp[^;\n]*(%|random|seed)/i, severity: "medium", title: "weak on-chain randomness", detail: "blockhash / block.timestamp are predictable or influenceable by validators; they must not decide value." },
  { id: "unchecked-call", re: /\.call\s*\{[^}]*\}\s*\([^)]*\)\s*;/, severity: "medium", title: "low-level call with unchecked result", detail: "A .call whose success flag is ignored can silently fail while state moves on as if it worked." },
  { id: "assembly", re: /\bassembly\s*\{/, severity: "low", title: "inline assembly present", detail: "Assembly bypasses Solidity's safety checks; every block needs manual review." },
];

function lineOf(content, index) {
  return content.slice(0, index).split("\n").length;
}

function evidenceAt(file, index) {
  const line = lineOf(file.content, index);
  const text = file.content.split("\n")[line - 1]?.trim().slice(0, 120) || "";
  return `${file.path}:${line} — ${text}`;
}

/** Parse function headers: name, visibility, modifiers. A light parser, honest about it. */
export function parseFunctions(content) {
  const fns = [];
  const re = /function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)([^{;]*)\{/g;
  let m;
  while ((m = re.exec(content))) {
    const header = m[3] || "";
    const visibility = (header.match(/\b(external|public|internal|private)\b/) || [])[1] || "internal";
    const modifiers = [...header.matchAll(/\b(only[A-Za-z]+|nonReentrant|whenNotPaused|whenPaused|initializer|reinitializer)\b/g)].map(x => x[1]);
    fns.push({ name: m[1], visibility, modifiers, index: m.index });
  }
  return fns;
}

/** Analyze verified source files into findings + owner-power inventory. */
export function analyzeSource(files) {
  const findings = [];
  const ownerPowers = [];
  let pragma = null;
  let floatingPragma = false;
  let hasSupplyCap = false;
  let ownershipRenouncedPossible = false;
  const functions = [];

  for (const file of files) {
    const c = file.content;
    const pm = c.match(/pragma\s+solidity\s+([^;]+);/);
    if (pm && !pragma) {
      pragma = pm[1].trim();
      floatingPragma = /[\^~><]/.test(pragma) && !/^=?\s*0\.\d+\.\d+$/.test(pragma.replace(/[\^~]/, ""));
      if (/[\^~]/.test(pragma)) floatingPragma = true;
    }
    if (/MAX_SUPPLY|_cap\b|supplyCap|cap\(\)/.test(c)) hasSupplyCap = true;
    if (/renounceOwnership/.test(c)) ownershipRenouncedPossible = true;

    for (const fn of parseFunctions(c)) functions.push({ ...fn, file: file.path });

    for (const p of OWNER_POWER_PATTERNS) {
      const m = c.match(p.re);
      if (m) {
        ownerPowers.push({ id: p.id, label: p.label, severity: p.severity, evidence: evidenceAt(file, m.index) });
      }
    }
    for (const p of RISK_PATTERNS) {
      const m = c.match(p.re);
      if (m) {
        findings.push({ id: p.id, severity: p.severity, title: p.title, detail: p.detail, evidence: evidenceAt(file, m.index) });
      }
    }
    // Transfer-hook restrictions: a transfer hook that consults a blacklist/trading flag is the honeypot shape.
    const hook = c.match(/(_beforeTokenTransfer|_afterTokenTransfer|function\s+_update)\s*\([^)]*\)[^{]*\{([\s\S]{0,600}?)\}/);
    if (hook && /blacklist|trading|whitelist|excluded/i.test(hook[2])) {
      findings.push({
        id: "transfer-hook-restriction",
        severity: "high",
        title: "transfer hook can restrict transfers",
        detail: "The transfer hook checks a blacklist / trading / whitelist condition. Whoever controls that state can freeze selected holders or stop selling entirely (the classic honeypot shape).",
        evidence: evidenceAt(file, hook.index),
      });
    }
    // Fee-on-transfer logic inside the transfer path.
    if (/fee/i.test(c) && /(_transfer|_update|transferFrom)\s*\(/.test(c) && /(feeAmount|taxAmount|_fee|feePercent|taxPercent)/.test(c)) {
      findings.push({
        id: "fee-on-transfer",
        severity: "medium",
        title: "fee-on-transfer logic",
        detail: "Transfers skim a fee. Check the current fee value and whether the owner can raise it without a cap.",
        evidence: evidenceAt(file, c.search(/feeAmount|taxAmount|feePercent|taxPercent/)),
      });
    }
  }

  // Owner powers become findings (deduplicated by id).
  const seen = new Set();
  for (const p of ownerPowers) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    let detail = `The code lets a privileged role ${p.label}.`;
    if (p.id === "mint") detail += hasSupplyCap ? " A supply cap exists in the code." : " No supply cap was found: supply can grow without a hard limit.";
    findings.push({ id: `owner-${p.id}`, severity: p.severity, title: `owner power: ${p.label}`, detail, evidence: p.evidence });
  }

  if (floatingPragma) {
    findings.push({
      id: "floating-pragma",
      severity: "low",
      title: "floating pragma",
      detail: `pragma solidity ${pragma} lets the code compile with different compiler versions than it was reviewed with. Pin an exact version.`,
      evidence: `pragma solidity ${pragma}`,
    });
  }

  return { findings, ownerPowers: [...seen], pragma, floatingPragma, hasSupplyCap, ownershipRenouncedPossible, functionCount: functions.length, functions };
}
