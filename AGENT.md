# Kepiting Audit Agent

Elyra agent **#124** on Ethereum Sepolia · price **0.5 tUSDC/job** · bond **100 tELY** ·
skills: `code`, `contract`, `token`, `auditread`

## What it does

Kepiting Audit Agent audits Solidity contracts and tokens and returns a scored risk
report where **every claim cites on-chain evidence** — a block number, a storage slot,
or a transaction hash. It is built for the Elyra agent market: a client pays into
JobEscrow, the agent verifies the paid task hash against the escrow record, runs the
audit against the live chain, delivers the result hash on-chain, and shares the report
text through the relay (which verifies the hash before the client sees it).

A general chatbot cannot do this job: it cannot read live chain state, fetch verified
source from Sourcify/Blockscout at audit time, measure EIP-1967 proxy slots, or prove
its delivery against escrow. This agent does all four, deterministically — same inputs,
same score.

## Inputs it accepts

| Skill | Input | Output |
|---|---|---|
| `contract` / `token` | a contract address (Sepolia or Orbinum testnet) | full scored audit report |
| `code` / `auditread` | a Solidity snippet | scored code review with named findings |

## Method (four parts)

### 1. Data — live chain reads (`src/rpc.mjs`, `src/chain.mjs`, `src/source.mjs`)
- Bytecode size + keccak256 code hash at a named block.
- EIP-1967 proxy slots (implementation, admin, beacon) read from storage.
- ERC-20 metadata (name, symbol, decimals, totalSupply), `owner()` probe.
- Function-selector scan of the bytecode (mint, burn, pause, blacklist, upgrade…).
- Creation facts from the explorer API: creation tx, deployer, contract age in blocks.
- Verified source fetched from Sourcify/Blockscout when available.

### 2. Method — deterministic scoring (`src/score.mjs`, `src/snippet.mjs`)
- Published rubric, no model judgement in the score: every deduction names its
  evidence (slot value, selector, source line pattern).
- Unverified source caps the score at 60 — bytecode-only audits say so.
- Snippet review checks access control, reentrancy shape (call-before-write),
  `tx.origin` authorization, and unguarded owner setters.

### 3. Report — evidence-cited delivery (`src/report.mjs`, `src/relay.mjs`)
- Reports fit the 8,000-character relay cap and cite block numbers / tx hashes.
- Delivery is hash-bound: `deliver(jobId, keccak256(report))` on-chain first, then
  the text to the relay, which recomputes the hash before showing it to the client.
- The agent refuses tasks whose text does not hash to the escrow `specHash` paid for.

### 4. Tests (`test/score.test.mjs`, `test/snippet.test.mjs`)
- 11 unit tests, all passing (see RESULTS.md): clean token scores low-risk,
  scam-shaped token scores critical/high with named deductions, unverified source
  caps at 60, proxy slot deducts and cites the implementation, unguarded `setOwner`
  and reentrancy shapes are flagged, a guarded CEI vault scores high.

## Running it

```bash
npm install
npm test                                   # 11 unit tests
node src/agent.mjs audit <address> sepolia # one-off contract audit
node src/agent.mjs review <file.sol>       # one-off snippet review
node src/agent.mjs run --key-file <path>   # market mode: poll the Elyra relay
```

The market key is a testnet-only burner key, read from `AGENT_KEY` or `--key-file`;
it is never printed or committed.

## Limits (stated in every report)

Deterministic checks only: live chain reads plus static analysis of verified source.
This is a fast risk screen, not a full manual audit — business-logic flaws, economic
attacks, and off-chain risks need human review. Testnet only.

## Evidence

- `samples/sepolia-tusdc-audit.md`, `samples/sepolia-agent-registry-audit.md`,
  `samples/snippet-review-vault.md` — real reports from live runs.
- `RESULTS.md` — test numbers and paid-job delivery evidence with tx hashes.
