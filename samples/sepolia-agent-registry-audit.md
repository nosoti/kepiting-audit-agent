# Kepiting Audit — Contract
**Score: 60/100 — Moderate risk** · Ethereum Sepolia · audited at block 12365352
Address: `0xc7Cfc9d616804EAA354e41c1bb73d5A45e0EC724` · https://sepolia.etherscan.io/address/0xc7Cfc9d616804EAA354e41c1bb73d5A45e0EC724

## What was measured
- Bytecode: 6517 bytes · keccak256 0xd8176281cbbbe53a2507bfea7d12468a41440b8e4d257f8aedb2cb6d76188c7c
- Verified source: NO — bytecode-only audit
- Proxy (EIP-1967): implementation — · admin — · beacon —
- owner(): reverts / not implemented
- Creation: tx 0xcb6da73ddb738937e37e713421828cced7cc0b2285281ace73d89778ac517b6e at block 12205461 (159891 blocks ago) · deployer 0x1000D2E32340b52082c703C9fCe79bdBaF9A7765

## Score breakdown
- −25 · source code is not verified — bytecode-only audit — evidence: no verified source on Sourcify/Blockscout at block 12365352
- cap: score capped at 60 without verified source

## Findings
No source findings (source unverified — see score breakdown). Bytecode selector scan is listed above.
## Method & limits
Deterministic checks only: live chain reads (bytecode, EIP-1967 slots, ERC-20 metadata, owner, creation history) plus static analysis of verified source (owner powers, transfer-hook restrictions, dangerous opcodes/patterns). The score is a published rubric — same inputs, same score. This is a fast risk screen, not a full manual audit: business-logic flaws, economic attacks and off-chain risks need human review. Testnet audit by Kepiting Audit Agent (Elyra agent #124); verify every claim from the evidence links.
