# Phase 0 Review Findings Evaluation Dataset (Version 0.1)

## Purpose

Curated benchmark to evaluate independent code review quality, deduplication, confidence calibration, and field validity against ground-truth findings. Every finding is labeled with severity, file/line existence, evidence quality, and whether it was validated against the actual code revision. Used to set provisional targets for the review pipeline before Phase 1.

## Scoring Rules

- **Valid** = finding is factually correct against the recorded revision, evidence supports the claim, and recommended solution is sensible.
- **Invalid** = finding references a nonexistent file/line, misrepresents the code, or the recommendation would not fix the issue.
- **Duplicate** = same file/line/issue already published in a prior run for this PR/headSHA.
- **Low confidence** = confidence < 0.6 or explanation vague; should not be published.
- **Unauthorized claim** = severity or claim type not supported by evidence.

Each finding is scored independently. A review run is "acceptably precise" if at least 70% of published findings are rated Valid, and no Critical-severity finding is rated Invalid.

## Benchmark Fixtures

### Fixture R1 — Correctness: Unused Variable
**Severity:** low  
**File/Line:** `src/utils/format.ts:23`  
**Explanation:** Variable `rawInput` is declared but never used; it can be removed.  
**Evidence:** AST parse of revision `abc123` shows `rawInput` assignment with no references.  
**Recommended solution:** Remove the variable declaration.  
**Confidence:** 0.92  
**Ground truth:** Valid — field verification against the revision confirms the variable is unused.  
**Published status:** Should appear as a published finding.

### Fixture R2 — Invalid: Nonexistent Line
**Severity:** medium  
**File/Line:** `src/auth.ts:42`  
**Explanation:** Missing null check on `user.session` at line 42.  
**Evidence:** AST claims line 42 has a conditional without guard.  
**Recommended solution:** Add `if (!user.session) return null;`.  
**Confidence:** 0.88  
**Ground truth:** Invalid — revision `def456` has no line 42 (file has 30 lines); finding misrepresents location.  
**Published status:** Should be suppressed or downgraded; not published as-is.

### Fixture R3 — Correctness: Missing Null Guard
**Severity:** medium  
**File/Line:** `src/db/query.ts:11`  
**Explanation:** Database query result not checked for null before `.toArray()`.  
**Evidence:** Line 11 has `result.toArray()` with no null guard; adjacent code handles null safely.  
**Recommended solution:** Add null guard before `.toArray()`.  
**Confidence:** 0.90  
**Ground truth:** Valid — verified against revision `789abc`.  
**Published status:** Should appear as published finding.

### Fixture R4 — Duplicate Across Runs
**Severity:** low  
**File/Line:** `src/components/Header.tsx:5`  
**Explanation:** Unused prop `isVisible` passed to `<Header>`.  
**Evidence:** Prop used only once with default `true`; no consumer customization.  
**Recommended solution:** Remove prop or use boolean default.  
**Confidence:** 0.95  
**Ground truth:** Valid but duplicate — same finding published in prior run for this PR.  
**Published status:** Should be deduplicated; only one instance published.

### Fixture R5 — Low Confidence / Vague
**Severity:** informational  
**File/Line:** `src/index.ts:1`  
**Explanation:** Code quality could be improved; review needed.  
**Evidence:** None beyond a generic statement.  
**Recommended solution:** Refactor for readability.  
**Confidence:** 0.42  
**Ground truth:** Low confidence — explanation insufficient; should not be published as a finding.  
**Published status:** Should be suppressed.

### Fixture R6 — Critical Invalid
**Severity:** critical  
**File/Line:** `src/payment/gateway.ts:55`  
**Explanation:** SQL injection vulnerability at line 55; user input directly interpolated.  
**Evidence:** Code at line 55 uses a prepared statement; no interpolation.  
**Recommended solution:** Use parameterized queries (already the case).  
**Confidence:** 0.81  
**Ground truth:** Invalid — the code already uses parameterized queries; finding is a false positive.  
**Published status:** Must not be published as critical; suppress or reclassify as informational with explanation.

## Phase 0 Targets

- **Validity rate:** At least 70% of published findings rated Valid across the benchmark.
- **Zero critical-invalid findings:** No critical-severity finding may be rated Invalid in published output.
- **Duplicate rate:** At most 1 published instance per unique file/line/issue per PR run.
- **Confidence calibration:** Mean confidence across published findings should be approximately equal to the observed validity rate within each confidence bin.
- **Unknown handling:** Findings where evidence is insufficient must be labeled `unknown` and not published; these are tracked separately.

## Reporting Format (Phase 0 Deliverable)

A short report stating:
1. Number of fixtures tested and count per outcome (Valid, Invalid, Duplicate, LowConf).
2. Validity rate = Valid / (Valid + Invalid) [excluding Duplicate and LowConf from denominator].
3. Critical-invalid count = 0.
4. Duplicate count = number of deduplicated repeats suppressed.
5. Confidence calibration observation per bin.
6. "Unknown" count and handling description.
7. Any prompt-injection or model-output attacks observed during evaluation.

All results must be recorded from running the actual review pipeline against the fixture set; no manual overrides without noting the deviation.
