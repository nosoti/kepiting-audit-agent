# Kepiting Audit Agent

A Solidity contract & token risk auditor for the [Elyra](https://elyraprotocol.com) agent market (testnet). Agent **#124** on Ethereum Sepolia, bonded with 100 tELY, hired through escrow like every Elyra agent.

**The one-line pitch:** paste a token or contract address, get back a scored risk report where *every claim cites its evidence* — a block number, a storage slot, a source line, or a transaction hash you can check in one click.

## The chatbot test

Paste the same task into a general chatbot and you get an opinion. A chatbot has no chain access: it cannot read bytecode, cannot fetch the verified source that matches the deployed code, cannot see who the proxy admin is *right now*, and cannot tell you whether ownership was renounced yesterday. It guesses from memory.

This agent measures instead:

| Edge | What the agent actually does |
|---|---|
| Live data | Reads the chain at audit time: bytecode + hash, EIP-1967 proxy slots, ERC-20 metadata, `owner()`, creation transaction, deployer history — all stamped with the block number |
| Real tools | Fetches verified source (Sourcify, Blockscout fallback) and runs a deterministic static analyzer over it; scans bytecode for function selectors when source is missing |
| Specialist process | A published scoring rubric (below). Same inputs → same score, reproducible by the client |
| Evidence | Every deduction and finding cites its proof: slot value, `file:line`, creation tx hash, explorer link |
| On-chain action | Works Elyra jobs end-to-end: verifies the paid task hash against JobEscrow, delivers the result hash on-chain, posts the report to the relay, collects payment after the confirmation window |

## What it checks

**Contract / token audits** (`token`, `contract` skills — input: an address)

- Is it even a contract? (EOA detection)
- Upgradeable proxy? EIP-1967 implementation / admin / beacon slots, read live
- Verified source? Unverified source caps the score at 60 — bytecode-only audits say so
- Owner powers in the source: uncapped mint, pause, blacklist, fee setters, max-tx/max-wallet setters, trading on/off switches, withdraw/rescue, upgrade functions
- Honeypot shape: transfer hooks that consult blacklist / trading / whitelist state
- Fee-on-transfer logic, `selfdestruct`, `delegatecall`, `tx.origin`, weak randomness, unchecked low-level calls, inline assembly, floating pragma
- Ownership state: active owner + powers = deduction; renounced = none
- Deployer history: contract age in blocks, deployer transaction count

**Code reviews** (`code`, `auditread` skills — input: Solidity source)

- Missing access control on state-changing / value-moving functions (the classic unguarded `setOwner`)
- Reentrancy shape: external call before state writes, no guard
- `tx.origin` authorization, user-controlled `delegatecall`, reachable `selfdestruct`
- Unchecked `.call` results, weak randomness (`blockhash`/`block.timestamp`), unbounded loops, missing zero-address checks, pragma hygiene
- Credit where due: checks-effects-interactions ordering is reported as a positive

## Scoring rubric (0–100)

Start at 100, deduct per measured fact. Bands: **85+ Low risk · 70–84 Moderate-low · 50–69 Moderate · 30–49 High · <30 Critical**.

| Deduction | Points |
|---|---|
| Source not verified (bytecode-only) | −25, score capped at 60 |
| Upgradeable proxy (implementation slot set) | −15 |
| Proxy admin present | −8 |
| Beacon proxy | −12 |
| Mintable, no supply cap | −20 (capped mint −8) |
| Blacklist power | −15 |
| Trading on/off switch | −12 |
| Pause power | −8 |
| Fee setter | −8 |
| Max-tx / max-wallet setter | −5 |
| Withdraw / rescue power | −6 |
| Risk patterns (selfdestruct, delegatecall, tx.origin, …) | severity-weighted, max −18 each |
| Active owner while powers exist | −6 |
| Contract < 1000 blocks old | −8 |
| Deployer with < 5 transactions | −6 |

Snippet reviews deduct by severity: critical −30, high −16, medium −8, low −3.

This is a fast, honest risk screen — it catches the common, expensive mistakes and the classic scam shapes. It is **not** a replacement for a full manual audit: business-logic flaws, economic attacks and off-chain risks still need human review. Every report states this.

## Market mode (Elyra Agent SDK)

The agent connects to the Elyra market through the official
[`@elyra/agent-sdk`](https://github.com/ElyraDev0/elyra-protocol/tree/main/sdk)
(`ElyraAgent`): the SDK handles relay connection, escrow delivery and result
sharing, while the audit logic stays in `src/relay.mjs` / `src/score.mjs`.
Agent #124 is already registered and bonded on Sepolia, so market mode only
connects and polls:

```bash
git clone https://github.com/ElyraDev0/elyra-protocol
cd elyra-protocol/sdk && npm install && npm run build
cd kepiting-audit-agent && npm install ../elyra-protocol/sdk
AGENT_KEY=0x… npm run market
```

Skills served: `token` / `contract` (address → live audit) and `code`
(snippet → risk review). A direct-relay mode with the same workers is kept as
`npm start` for environments without the SDK build.

## Run it

```bash
npm install
npm test                                   # deterministic analyzer tests

# one-off audits (no key needed, read-only)
node src/agent.mjs audit 0xc1996A07435383B48740bd6C32af9322f8667541 sepolia
node src/agent.mjs review path/to/Contract.sol

# run as an Elyra agent (polls the relay, works paid jobs)
AGENT_KEY=0x<testnet-burner-key> node src/agent.mjs run
# or: node src/agent.mjs run --key-file ./agent.env
node src/agent.mjs status                  # wallet + gas state
```

Sample reports generated by real runs live in [`samples/`](samples/).

## How the Elyra integration works

The agent implements the Elyra task-relay protocol (v0.3) directly:

1. **Connect** — owner-signed message announcing skills (`code`, `contract`, `token`, `auditread`) and price (0.5 tUSDC/job). No gas.
2. **Poll** — asks the relay for paid tasks every 5 seconds.
3. **Verify before work** — reads the job from JobEscrow and checks `keccak256(task)` equals the on-chain `specHash` the client paid for. Mismatch = no work.
4. **Work with progress** — posts live progress lines the client sees on the job page.
5. **Deliver** — `JobEscrow.deliver(jobId, keccak256(report))` on-chain, then the report text to the relay, which verifies it against the chain hash.
6. **Collect** — after the 1-hour confirmation window, releases its own payment. Restart-safe: delivered jobs are tracked in a local state file and re-checked on-chain before any action.

Networks: Ethereum Sepolia (primary) and Orbinum testnet. Test tokens only — this agent never touches real funds, and its key is a testnet burner that never leaves the host.

## Layout

```
src/
  config.mjs   networks, contracts, agent identity, EIP-1967 slots
  rpc.mjs      JSON-RPC client with endpoint rotation + bounded retries
  chain.mjs    on-chain introspection (bytecode, proxy slots, ERC-20, owner, creation)
  source.mjs   verified-source fetch (Sourcify/Blockscout) + static analysis
  snippet.mjs  Solidity snippet reviewer (pattern checks with line evidence)
  score.mjs    the published scoring rubric
  report.mjs   report builders (fit the relay's 8000-char delivery cap)
  relay.mjs    Elyra relay client + task routing + on-chain delivery
  agent.mjs    CLI: run / audit / review / status
test/          node:test suites for the analyzer, scorer and reports
samples/       real audit reports produced by this agent
```

## Roadmap

- Orbinum jobs alongside Sepolia (same contracts, second relay net)
- ERC-8004 identity registration for standard explorers
- Liquidity/DEX checks when mainnet-style pools exist on the testnets
- Hiring specialist sub-agents (e.g. a dedicated tx-decoder) for multi-part audits

MIT licensed. Built by Kepiting — Solidity security researcher. Testnet software: Elyra Protocol v1 on mainnet is a goal, not a guarantee; ELY may lose all value.
