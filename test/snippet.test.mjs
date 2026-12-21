import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeSnippet } from "../src/snippet.mjs";
import { scoreSnippet } from "../src/score.mjs";

const VULN_VAULT = `
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract Vault {
    address public owner;
    mapping(address => uint256) public balances;

    function setOwner(address o) external {
        owner = o;
    }

    function withdraw() external {
        uint256 amount = balances[msg.sender];
        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "send failed");
        balances[msg.sender] = 0;
    }
}
`;

const SAFE_VAULT = `
// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

contract Vault {
    address public owner;
    mapping(address => uint256) public balances;
    bool private locked;

    modifier onlyOwner() {
        require(msg.sender == owner, "not owner");
        _;
    }
    modifier nonReentrant() {
        require(!locked, "reentrant");
        locked = true;
        _;
        locked = false;
    }

    function setOwner(address o) external onlyOwner {
        require(o != address(0), "zero");
        owner = o;
    }

    function withdraw() external nonReentrant {
        uint256 amount = balances[msg.sender];
        balances[msg.sender] = 0;
        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "send failed");
    }
}
`;

test("unguarded setOwner is a critical/high missing-access-control finding", () => {
  const { findings } = analyzeSnippet(VULN_VAULT);
  const f = findings.find(x => x.id === "missing-access-control" && /setOwner/.test(x.title));
  assert.ok(f, "expected missing-access-control for setOwner");
  assert.ok(["critical", "high"].includes(f.severity));
});

test("call-before-write withdraw is flagged as reentrancy shape", () => {
  const { findings } = analyzeSnippet(VULN_VAULT);
  assert.ok(findings.some(x => x.id === "reentrancy-shape"), "expected reentrancy-shape");
});

test("guarded CEI vault scores high with no critical/high findings", () => {
  const analysis = analyzeSnippet(SAFE_VAULT);
  const bad = analysis.findings.filter(f => ["critical", "high"].includes(f.severity));
  assert.equal(bad.length, 0, `unexpected findings: ${JSON.stringify(bad)}`);
  const { score } = scoreSnippet(analysis);
  assert.ok(score >= 85, `expected score >= 85, got ${score}`);
});

test("tx.origin authorization is flagged", () => {
  const code = `pragma solidity 0.8.26;
contract C {
    address public owner;
    function admin() external {
        require(tx.origin == owner, "no");
        owner = msg.sender;
    }
}`;
  const { findings } = analyzeSnippet(code);
  assert.ok(findings.some(x => x.id === "tx-origin"));
});

test("vulnerable vault scores far below the safe one", () => {
  const vuln = scoreSnippet(analyzeSnippet(VULN_VAULT)).score;
  const safe = scoreSnippet(analyzeSnippet(SAFE_VAULT)).score;
  assert.ok(safe - vuln >= 40, `safe ${safe} vs vuln ${vuln}`);
});
