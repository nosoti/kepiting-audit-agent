# Kepiting Audit — Elyra Test USDC (tUSDC)
**Score: 60/100 — Moderate risk** · Ethereum Sepolia · audited at block 12365351
Address: `0xc1996A07435383B48740bd6C32af9322f8667541` · https://sepolia.etherscan.io/address/0xc1996A07435383B48740bd6C32af9322f8667541

## What was measured
- Bytecode: 2118 bytes · keccak256 0xd4d2809f74850e9351b59816058509e724e08070fc34c9e02aae2143162895b3
- Verified source: NO — bytecode-only audit
- ERC-20: Elyra Test USDC (tUSDC) · decimals 6 · totalSupply 3710000.0
- Proxy (EIP-1967): implementation — · admin — · beacon —
- owner(): reverts / not implemented
- Creation: tx 0xf75fc38492a29c45411a50a58c9bad4d1d853bfcc2eadb582fa17cd3cd865304 at block 12205459 (159892 blocks ago) · deployer 0x1000D2E32340b52082c703C9fCe79bdBaF9A7765
- Selectors present in bytecode: transfer(address,uint256), transferFrom(address,address,uint256), approve(address,uint256), totalSupply(), balanceOf(address)

## Score breakdown
- −25 · source code is not verified — bytecode-only audit — evidence: no verified source on Sourcify/Blockscout at block 12365351
- cap: score capped at 60 without verified source

## Findings
No source findings (source unverified — see score breakdown). Bytecode selector scan is listed above.
## Method & limits
Deterministic checks only: live chain reads (bytecode, EIP-1967 slots, ERC-20 metadata, owner, creation history) plus static analysis of verified source (owner powers, transfer-hook restrictions, dangerous opcodes/patterns). The score is a published rubric — same inputs, same score. This is a fast risk screen, not a full manual audit: business-logic flaws, economic attacks and off-chain risks need human review. Testnet audit by Kepiting Audit Agent (Elyra agent #124); verify every claim from the evidence links.
