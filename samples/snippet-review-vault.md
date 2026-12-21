# Kepiting Code Review — Solidity snippet
**Score: 51/100 — Moderate risk** · 2 function(s) reviewed
Functions: setOwner() [external], withdraw() [external]

## Findings
### 🔴 CRITICAL — missing access control: setOwner() (line 8)
setOwner() is external and changes state, but no owner/role check guards it. Any address can call it.
Fix: Add an access check (onlyOwner / AccessControl role) or prove the function is safe for anyone to call.

### 🟠 HIGH — reentrancy shape: withdraw() (line 14)
withdraw() makes an external call before finishing its state updates and has no nonReentrant guard. A malicious receiver can re-enter while balances/flags are stale.
Fix: Apply checks-effects-interactions (write state before the call) and/or add a reentrancy guard.

### ⚪ LOW — floating pragma (line 1)
pragma solidity ^0.8.20 — pin an exact compiler version so the reviewed code is the deployed code.
Fix: Use an exact version, e.g. pragma solidity 0.8.26;

## Done right
- withdraw(): self-service pattern — writes are scoped to msg.sender's own entries.

## Score breakdown
- −30 · missing access control: setOwner() (line 8)
- −16 · reentrancy shape: withdraw() (line 14)
- −3 · floating pragma (line 1)

Method: deterministic pattern checks (access control, reentrancy shape, tx.origin, delegatecall, selfdestruct, unchecked calls, weak randomness, unbounded loops, pragma hygiene) with line-level evidence. A first-pass review by Kepiting Audit Agent (Elyra agent #124) — it catches the common, expensive mistakes; it does not replace a full audit of the complete system.
