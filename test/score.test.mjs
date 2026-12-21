import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreContract } from "../src/score.mjs";
import { analyzeSource } from "../src/source.mjs";
import { scanSelectors } from "../src/chain.mjs";
import { buildContractReport } from "../src/report.mjs";
import { getNetwork } from "../src/config.mjs";

const CLEAN_TOKEN = `
// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
contract CleanToken {
    string public name = "Clean";
    uint256 public totalSupply = 1_000_000 ether;
    mapping(address => uint256) public balanceOf;
    function transfer(address to, uint256 amount) external returns (bool) {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}
`;

const SCAM_TOKEN = `
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
contract ScamToken {
    address public owner;
    mapping(address => bool) public blacklist;
    bool public tradingEnabled;
    uint256 public sellFee;
    function mint(address to, uint256 amount) external { }
    function setFee(uint256 f) external { sellFee = f; }
    function _beforeTokenTransfer(address from, address to, uint256 amount) internal {
        require(!blacklist[from], "blacklisted");
        require(tradingEnabled, "trading off");
    }
    function kill() external { selfdestruct(payable(owner)); }
}
`;

function fakeChain(overrides = {}) {
  return {
    address: "0x0000000000000000000000000000000000000001",
    network: "sepolia", blockNumber: 12_000_000, isContract: true,
    codeSize: 4000, codeHash: "0x" + "ab".repeat(32),
    proxy: { implementation: null, admin: null, beacon: null },
    erc20: { name: "Clean", symbol: "CLN", decimals: 18, totalSupply: "1000", totalSupplyFormatted: "1000" },
    owner: null, ownerCallReverted: true, selectors: [], creation: null, deployer: null,
    ...overrides,
  };
}

test("clean verified token scores in the low-risk band", () => {
  const analysis = analyzeSource([{ path: "CleanToken.sol", content: CLEAN_TOKEN }]);
  const scored = scoreContract({ chain: fakeChain(), source: { verified: true, files: [{}] }, analysis });
  assert.ok(scored.score >= 85, `got ${scored.score}: ${JSON.stringify(scored.deductions)}`);
});

test("scam-shaped token scores critical/high risk with named deductions", () => {
  const analysis = analyzeSource([{ path: "ScamToken.sol", content: SCAM_TOKEN }]);
  const chain = fakeChain({ owner: "0x000000000000000000000000000000000000dEaD", ownerCallReverted: false });
  const scored = scoreContract({ chain, source: { verified: true, files: [{}] }, analysis });
  assert.ok(scored.score < 50, `got ${scored.score}`);
  const reasons = scored.deductions.map(d => d.reason).join(" | ");
  assert.match(reasons, /mint/);
  assert.match(reasons, /blacklist/);
});

test("unverified source caps the score at 60", () => {
  const scored = scoreContract({ chain: fakeChain(), source: { verified: false, files: [] }, analysis: null });
  assert.ok(scored.score <= 60, `got ${scored.score}`);
});

test("proxy implementation slot deducts and cites the implementation", () => {
  const impl = "0x000000000000000000000000000000000000beef";
  const chain = fakeChain({ proxy: { implementation: impl, admin: null, beacon: null } });
  const analysis = analyzeSource([{ path: "CleanToken.sol", content: CLEAN_TOKEN }]);
  const scored = scoreContract({ chain, source: { verified: true, files: [{}] }, analysis });
  assert.ok(scored.deductions.some(d => d.evidence.includes(impl)));
});

test("selector scan finds embedded function selectors", () => {
  // bytecode fragment containing transfer (a9059cbb) and owner (8da5cb5b) selectors
  const code = "0x608060405263a9059cbb1461002a57638da5cb5b1461003a57";
  const found = scanSelectors(code);
  assert.ok(found.includes("transfer(address,uint256)"));
  assert.ok(found.includes("owner()"));
});

test("contract report fits the 8000-char delivery cap and cites evidence", () => {
  const analysis = analyzeSource([{ path: "ScamToken.sol", content: SCAM_TOKEN }]);
  const chain = fakeChain({ owner: "0x000000000000000000000000000000000000dEaD", ownerCallReverted: false });
  const scored = scoreContract({ chain, source: { verified: true, provider: "Sourcify", files: [{}] }, analysis });
  const report = buildContractReport({ net: getNetwork("sepolia"), chain, source: { verified: true, provider: "Sourcify", files: [{}] }, analysis, scored });
  assert.ok(report.length <= 8000, `report is ${report.length} chars`);
  assert.match(report, /Score: \d+\/100/);
  assert.match(report, /Evidence:/);
});
