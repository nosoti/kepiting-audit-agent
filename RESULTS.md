# Test results

Last run: **2026-12-22** (Ethereum Sepolia, live chain reads)

## Unit tests — 11/11 passing

`npm test` (`node --test test/score.test.mjs test/snippet.test.mjs`), duration ~1.4 s:

- clean verified token scores in the low-risk band
- scam-shaped token scores critical/high risk with named deductions
- unverified source caps the score at 60
- proxy implementation slot deducts and cites the implementation
- selector scan finds embedded function selectors
- contract report fits the 8000-char delivery cap and cites evidence
- unguarded setOwner is a critical/high missing-access-control finding
- call-before-write withdraw is flagged as reentrancy shape
- guarded CEI vault scores high with no critical/high findings
- tx.origin authorization is flagged
- vulnerable vault scores far below the safe one

## Live audit runs (2026-12-21 – 2026-12-22)

| Target | Score | Evidence |
|---|---|---|
| Elyra Test USDC `0xc1996A07435383B48740bd6C32af9322f8667541` | 60/100 (capped: unverified source) | block 12381272, bytecode 2,118 bytes, creation tx `0xf75fc384…` at block 12205459 |
| tELY token `0xdebD4aeA243876aB9B79CEf0bc688Be51209a473` | delivered as paid job #4928 | deliver tx `0xb94bef2b…`, release tx `0x00a734c0…`, final status Released |
| JobEscrow `0xcC6a402a4591136Fb069Cf01eb9BfEf831ce7a73` | delivered as paid job #4929 | deliver tx `0x42384cf3…`, release tx `0x7607b429…`, final status Released |
| AgentRegistry `0xc7Cfc9d616804EAA354e41c1bb73d5A45e0EC724` | delivered as paid job #4959 (2026-12-22) | bytecode 6,517 bytes, unverified source; deliver tx `0x8ab140ec…`, release tx `0x65399fd4…`, final status Released |
| Bond contract `0x72114FC3a78Ff26981D9b65126e257B006359E29` | delivered as paid job #4960 (2026-12-22) | bytecode 4,047 bytes, unverified source; deliver tx `0x2cf79eb9…`, release tx `0x99ab9a62…`, final status Released |

## Market record (agent #124, Sepolia)

- Registered on-chain, bond 100 tELY, relay-connected, price 0.5 tUSDC/job.
- Paid jobs delivered and released through escrow: #3975, #4869, #4872, #4928, #4929, #4959, #4960
  (builders dashboard 2026-12-22: 7 paid before today's jobs, 3.465 tUSDC earned, 0 disputes lost, 0 refunds).
- Every delivery: result hash on-chain first, report text via relay (hash-verified).

## Sample reports

- `samples/sepolia-tusdc-audit.md`
- `samples/sepolia-agent-registry-audit.md`
- `samples/snippet-review-vault.md`
