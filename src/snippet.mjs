// Solidity snippet review: deterministic pattern checks with line-level evidence.
// This is a first-pass reviewer, not a substitute for a full audit — the report says so.

const STATE_WRITE = /(\b\w+\s*(\[[^\]]*\])?\s*(\+|-|\*|\/)?=(?!=)|\+\+|--|\.push\s*\(|\.pop\s*\(|delete\s+\w+)/;
const VALUE_MOVE = /(\.call\s*\{[^}]*value|\.transfer\s*\(|\.send\s*\(|transferFrom\s*\(|\.transfer\s*\(|safeTransfer|mint\s*\(|burn\s*\(|selfdestruct\s*\()/;
const ACCESS_GUARD = /(onlyOwner|onlyAdmin|onlyRole|only[A-Z]\w*|require\s*\([^)]*msg\.sender|_checkOwner|_checkRole|hasRole\s*\()/;
const EXTERNAL_CALL = /(\.call\s*\{|\.call\s*\(|\.transfer\s*\(|\.send\s*\(|\.delegatecall\s*\(|transferFrom\s*\(|safeTransfer\w*\s*\()/;

function splitFunctions(code) {
  const fns = [];
  const re = /function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)([^{;]*)\{/g;
  let m;
  while ((m = re.exec(code))) {
    // find the matching closing brace (naive depth count; strings with braces are rare in snippets)
    let depth = 1;
    let i = re.lastIndex;
    while (i < code.length && depth > 0) {
      if (code[i] === "{") depth++;
      else if (code[i] === "}") depth--;
      i++;
    }
    const body = code.slice(re.lastIndex, i - 1);
    const header = m[3] || "";
    fns.push({
      name: m[1],
      header,
      body,
      startLine: code.slice(0, m.index).split("\n").length,
      bodyStartLine: code.slice(0, re.lastIndex).split("\n").length,
      visibility: (header.match(/\b(external|public|internal|private)\b/) || [])[1] || "internal",
      modifiers: [...header.matchAll(/\b(only[A-Za-z]+|nonReentrant|whenNotPaused|whenPaused)\b/g)].map(x => x[1]),
      viewOnly: /\b(view|pure)\b/.test(header),
    });
  }
  return fns;
}

function lineInBody(fn, indexInBody) {
  return fn.bodyStartLine + fn.body.slice(0, indexInBody).split("\n").length - 1;
}

export function analyzeSnippet(code) {
  const findings = [];
  const positives = [];
  const text = String(code || "");
  const fns = splitFunctions(text);

  const pragma = text.match(/pragma\s+solidity\s+([^;]+);/);
  if (pragma) {
    const p = pragma[1].trim();
    if (/[\^~]/.test(p)) {
      findings.push({ id: "floating-pragma", severity: "low", title: "floating pragma", line: 1, detail: `pragma solidity ${p} — pin an exact compiler version so the reviewed code is the deployed code.`, fix: "Use an exact version, e.g. pragma solidity 0.8.26;" });
    }
    const ver = p.match(/0\.(\d+)\.(\d+)/);
    if (ver && Number(ver[1]) < 8) {
      findings.push({ id: "old-compiler", severity: "medium", title: "pre-0.8 compiler", line: 1, detail: "Solidity before 0.8 has no built-in overflow checks; every arithmetic operation needs SafeMath or manual bounds.", fix: "Upgrade to 0.8.x or audit every arithmetic path." });
    }
  }

  for (const fn of fns) {
    const guarded = ACCESS_GUARD.test(fn.header) || ACCESS_GUARD.test(fn.body);
    const writes = STATE_WRITE.test(fn.body);
    const movesValue = VALUE_MOVE.test(fn.body);
    // Self-service pattern: every state write is scoped to msg.sender's own entry
    // (e.g. balances[msg.sender] = 0) and value only flows back to msg.sender.
    // Anyone may call it, but they can only touch their own funds — not an access-control hole.
    const writeTargets = [...fn.body.matchAll(/\b([A-Za-z_]\w*)\s*(\[[^\]]*\])?\s*(?:\+|-|\*|\/)?=(?!=)/g)]
      .filter(m => {
        if (/^(uint\d*|int\d*|address|bool|bytes\d*|string|var)$/.test(m[1])) return false;
        // skip local declarations (uint256 amount = ..., (bool ok, ) = ...)
        const stmtStart = Math.max(fn.body.lastIndexOf(";", m.index), fn.body.lastIndexOf("{", m.index), fn.body.lastIndexOf("}", m.index)) + 1;
        const prefix = fn.body.slice(stmtStart, m.index);
        return !/\b(uint\d*|int\d*|address|bool|bytes\d*|string)\b[^=;]*$/.test(prefix);
      });
    const selfService = writeTargets.length > 0 && writeTargets.every(m => (m[2] || "").includes("msg.sender"));
    if (selfService && !guarded) positives.push(`${fn.name}(): self-service pattern — writes are scoped to msg.sender's own entries.`);

    if (!fn.viewOnly && (fn.visibility === "external" || fn.visibility === "public") && writes && !guarded && !selfService) {
      // Unguarded writes to ownership/control variables are takeover-class, not just "high".
      const touchesControl = writeTargets.some(m => /owner|admin|governor|treasury|implementation|pauser|minter|controller/i.test(m[1]));
      findings.push({
        id: "missing-access-control",
        severity: movesValue || touchesControl ? "critical" : "high",
        title: `missing access control: ${fn.name}()`,
        line: fn.startLine,
        detail: `${fn.name}() is ${fn.visibility} and changes state${movesValue ? " / moves value" : ""}, but no owner/role check guards it. Any address can call it.`,
        fix: "Add an access check (onlyOwner / AccessControl role) or prove the function is safe for anyone to call.",
      });
    }

    // Reentrancy shape: external call first, state write after, no nonReentrant.
    const callIdx = fn.body.search(EXTERNAL_CALL);
    if (callIdx > -1 && !fn.modifiers.includes("nonReentrant")) {
      const after = fn.body.slice(callIdx);
      const writeAfter = after.search(STATE_WRITE);
      const callLine = lineInBody(fn, callIdx);
      if (writeAfter > -1 && /\.call\s*\{[^}]*value|transferFrom|safeTransfer/.test(fn.body.slice(callIdx, callIdx + 120))) {
        findings.push({
          id: "reentrancy-shape",
          severity: "high",
          title: `reentrancy shape: ${fn.name}()`,
          line: callLine,
          detail: `${fn.name}() makes an external call before finishing its state updates and has no nonReentrant guard. A malicious receiver can re-enter while balances/flags are stale.`,
          fix: "Apply checks-effects-interactions (write state before the call) and/or add a reentrancy guard.",
        });
      } else if (writeAfter === -1 && writes) {
        positives.push(`${fn.name}(): state is written before the external call (checks-effects-interactions).`);
      }
    }

    const txOrigin = fn.body.search(/tx\.origin/);
    if (txOrigin > -1) {
      findings.push({
        id: "tx-origin",
        severity: "high",
        title: `tx.origin authorization: ${fn.name}()`,
        line: lineInBody(fn, txOrigin),
        detail: "tx.origin is the original signer of the whole transaction; an intermediary contract can trick the owner into authorizing calls. It must never gate permissions.",
        fix: "Check msg.sender instead.",
      });
    }

    const dc = fn.body.search(/\.delegatecall\s*\(/);
    if (dc > -1) {
      findings.push({
        id: "delegatecall",
        severity: "high",
        title: `delegatecall: ${fn.name}()`,
        line: lineInBody(fn, dc),
        detail: "delegatecall executes foreign code against this contract's storage. With a user-controlled target this is full takeover.",
        fix: "Only delegatecall to immutable, audited implementations (proxy pattern); never to caller-supplied addresses.",
      });
    }

    const sd = fn.body.search(/selfdestruct\s*\(/);
    if (sd > -1) {
      findings.push({
        id: "selfdestruct",
        severity: "high",
        title: `selfdestruct reachable: ${fn.name}()`,
        line: lineInBody(fn, sd),
        detail: "selfdestruct destroys the contract and force-sends its balance; after Cancun it only fully deletes when called in the creation transaction, but the balance sweep still works.",
        fix: "Remove selfdestruct unless there is a governed, timelocked shutdown path.",
      });
    }

    // A .call is unchecked only when its statement neither captures the result
    // ((bool ok, ) = ... / ok = ...) nor wraps it in require/if/return.
    let unchecked = -1;
    for (const m of fn.body.matchAll(/\.call\s*\{/g)) {
      const stmtStart = Math.max(fn.body.lastIndexOf(";", m.index), fn.body.lastIndexOf("{", m.index), fn.body.lastIndexOf("}", m.index)) + 1;
      const prefix = fn.body.slice(stmtStart, m.index);
      if (!/(=|require\s*\(|if\s*\(|return\b)/.test(prefix)) { unchecked = m.index; break; }
    }
    if (unchecked > -1) {
      findings.push({
        id: "unchecked-call",
        severity: "medium",
        title: `unchecked low-level call: ${fn.name}()`,
        line: lineInBody(fn, unchecked),
        detail: "The success flag of this .call is ignored; a failed payment would be recorded as done.",
        fix: "Capture the boolean: (bool ok, ) = target.call{...}(...); require(ok);",
      });
    }

    const rnd = fn.body.search(/blockhash\s*\(|keccak256\s*\([^)]*block\.timestamp/);
    if (rnd > -1) {
      findings.push({
        id: "weak-randomness",
        severity: "medium",
        title: `weak randomness: ${fn.name}()`,
        line: lineInBody(fn, rnd),
        detail: "blockhash / block.timestamp are visible to (and partly chosen by) block producers; outcomes derived from them can be gamed.",
        fix: "Use a verifiable randomness source (commit-reveal or an oracle VRF) for anything that moves value.",
      });
    }

    const loop = fn.body.search(/for\s*\([^)]*\.length/);
    if (loop > -1) {
      findings.push({
        id: "unbounded-loop",
        severity: "medium",
        title: `unbounded loop: ${fn.name}()`,
        line: lineInBody(fn, loop),
        detail: "Looping over a storage array whose length users can grow will eventually exceed the block gas limit and brick the function.",
        fix: "Paginate the loop or bound the array size.",
      });
    }

    if (/set\w*(Owner|Admin|Wallet|Fee|Treasury)\w*\s*\(/i.test(fn.name) || /function\s+set\w+/.test(`function ${fn.name}`)) {
      if (!/address\(0\)|!=\s*0x0|require\s*\([^)]*!=\s*address\(0\)/.test(fn.body) && /address/.test(fn.header + fn.body.slice(0, 40))) {
        // only flag when an address parameter is stored without a zero check
        if (/=\s*\w+;/.test(fn.body)) {
          findings.push({
            id: "missing-zero-check",
            severity: "low",
            title: `missing zero-address check: ${fn.name}()`,
            line: fn.startLine,
            detail: "Storing address(0) by mistake can permanently brick ownership or payouts.",
            fix: "require(newAddress != address(0)) before storing.",
          });
        }
      }
    }
  }

  if (!fns.length && text.trim()) {
    findings.push({
      id: "no-functions",
      severity: "low",
      title: "no functions parsed",
      line: 1,
      detail: "The submitted text contains no parseable Solidity functions, so only pattern checks ran. Send the contract source or a complete function for a deeper review.",
      fix: "Submit full Solidity source (contract + functions).",
    });
  }

  const order = { critical: 0, high: 1, medium: 2, low: 3 };
  findings.sort((a, b) => order[a.severity] - order[b.severity] || a.line - b.line);
  return { findings, positives, functionCount: fns.length, functions: fns.map(f => ({ name: f.name, visibility: f.visibility, modifiers: f.modifiers, line: f.startLine })) };
}
