// Deterministic scoring rubric. Every deduction names its evidence;
// the same inputs always produce the same score, so clients can reproduce it.

export const SEVERITY_WEIGHT = { critical: 30, high: 16, medium: 8, low: 3 };

export function band(score) {
  if (score >= 85) return "Low risk";
  if (score >= 70) return "Moderate-low risk";
  if (score >= 50) return "Moderate risk";
  if (score >= 30) return "High risk";
  return "Critical risk";
}

/**
 * Score a contract audit from chain facts + source findings.
 * Returns { score, band, deductions: [{points, reason, evidence}], caps: [...] }
 */
export function scoreContract({ chain, source, analysis }) {
  const deductions = [];
  const caps = [];
  const deduct = (points, reason, evidence) => deductions.push({ points, reason, evidence });

  if (!chain.isContract) {
    return { score: 0, band: "Not a contract", deductions: [{ points: 100, reason: "address holds no contract code", evidence: `eth_getCode at block ${chain.blockNumber} returned 0x` }], caps };
  }

  if (!source.verified) {
    deduct(25, "source code is not verified — bytecode-only audit", `no verified source on Sourcify/Blockscout at block ${chain.blockNumber}`);
    caps.push("score capped at 60 without verified source");
  }

  if (chain.proxy.implementation) {
    deduct(15, "upgradeable proxy (EIP-1967 implementation slot is set)", `implementation ${chain.proxy.implementation}`);
    if (chain.proxy.admin) {
      deduct(8, "proxy admin can replace the implementation", `admin ${chain.proxy.admin}`);
    }
  } else if (chain.proxy.beacon) {
    deduct(12, "beacon proxy — implementation can change for all proxies at once", `beacon ${chain.proxy.beacon}`);
  }

  const powers = new Set(analysis?.ownerPowers || []);
  if (powers.has("mint")) {
    deduct(analysis.hasSupplyCap ? 8 : 20, analysis.hasSupplyCap ? "mintable (supply cap present)" : "mintable with no supply cap found", "mint() in verified source");
  }
  if (powers.has("blacklist")) deduct(15, "owner can blacklist addresses", "blacklist logic in verified source");
  if (powers.has("trading-switch")) deduct(12, "owner can switch trading on/off", "trading flag in verified source");
  if (powers.has("pause")) deduct(8, "owner can pause transfers", "pause logic in verified source");
  if (powers.has("fee-setter")) deduct(8, "owner can change transfer fees", "fee setter in verified source");
  if (powers.has("limits-setter")) deduct(5, "owner can change max-tx / max-wallet limits", "limit setter in verified source");
  if (powers.has("withdraw")) deduct(6, "owner can withdraw / rescue funds", "withdraw/rescue function in verified source");

  // Source-level risk patterns (excluding owner powers already counted above).
  for (const f of analysis?.findings || []) {
    if (f.id.startsWith("owner-")) continue;
    const w = SEVERITY_WEIGHT[f.severity] || 3;
    deduct(Math.min(w, 18), f.title, f.evidence);
  }

  if (chain.owner) {
    if (powers.size > 0) {
      deduct(6, "ownership is active while owner powers exist (not renounced)", `owner() = ${chain.owner} at block ${chain.blockNumber}`);
    }
  }

  if (chain.creation?.ageBlocks !== undefined && chain.creation.ageBlocks < 1000) {
    deduct(8, "contract is very new (< 1000 blocks old)", `created at block ${chain.creation.block}, audited at ${chain.blockNumber}`);
  }
  if (chain.deployer && chain.deployer.txCount !== null && chain.deployer.txCount < 5) {
    deduct(6, "deployer wallet has almost no history (< 5 transactions)", `deployer ${chain.deployer.address}, tx count ${chain.deployer.txCount}`);
  }

  let score = 100 - deductions.reduce((s, d) => s + d.points, 0);
  if (!source.verified) score = Math.min(score, 60);
  score = Math.max(0, Math.min(100, score));
  return { score, band: band(score), deductions, caps };
}

/** Score a snippet review from its findings. */
export function scoreSnippet({ findings }) {
  const deductions = findings.map(f => ({
    points: SEVERITY_WEIGHT[f.severity] || 3,
    reason: f.title,
    evidence: `line ${f.line}`,
  }));
  let score = 100 - deductions.reduce((s, d) => s + d.points, 0);
  score = Math.max(0, Math.min(100, score));
  return { score, band: band(score), deductions, caps: [] };
}
