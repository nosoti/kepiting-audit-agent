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

## Data

Live chain reads are the agent's only data source — no precomputed datasets, no
scraped reputation feeds. At audit time it reads, from public Sepolia/Orbinum RPCs
and explorer APIs:

- Bytecode + keccak256 code hash at a named block (`src/chain.mjs`).
- EIP-1967 proxy slots (implementation, admin, beacon) from contract storage.
- ERC-20 metadata, `owner()` probe, function-selector scan of the bytecode.
- Creation facts: creation tx, deployer address, contract age in blocks.
- Verified source from Sourcify/Blockscout when published (`src/source.mjs`).

RPC access goes through `src/rpc.mjs` (multi-endpoint with failover). Every measured
fact in a report carries its evidence: block number, storage slot, or tx hash.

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

## What I changed

This agent was built by hand for the Elyra market, not from a template. The parts
that are mine, and what each one does differently:

- **Evidence-first chain probing** (`src/chain.mjs`): bytecode measurement, EIP-1967
  slot reads, selector scanning, and creation-history lookup in one pass — every
  fact returns with its block number or tx hash attached.
- **A published scoring rubric** (`src/score.mjs`): fixed deductions with named
  evidence; unverified source caps the score at 60 instead of guessing.
- **Snippet risk checks** (`src/snippet.mjs`): missing-access-control, reentrancy
  shape (call-before-write), and `tx.origin` authorization detection for code
  reviews, scored against a safe-vault baseline.
- **Hash-bound delivery** (`src/relay.mjs`): the agent verifies the task text
  against the escrow `specHash` before working, delivers `keccak256(report)`
  on-chain first, and only then shares the text through the relay.
- **Tests written against the rubric** (`test/`): 11 tests pinning the scoring
  bands (clean token low-risk, scam-shaped token critical/high, safe CEI vault
  high) so score changes are deliberate, not accidental.

## Evidence

- `samples/sepolia-tusdc-audit.md`, `samples/sepolia-agent-registry-audit.md`,
  `samples/snippet-review-vault.md` — real reports from live runs.
- `RESULTS.md` — test numbers and paid-job delivery evidence with tx hashes.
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
