# Phase 0 Evaluation Datasets and Baseline Methods

## CI Failure Classification Fixtures (Version 0.1)

Each fixture is a redacted CI failure payload with a known ground-truth category. Used to evaluate the CI classification engine's top-1 accuracy and confidence calibration. All payloads are stripped of secrets, tokens, and provider-specific identifiers.

### Fixture C1 — Dependency Install Failure
**Category:** dependency  
**Confidence target:** >= 0.85  
**Payload (redacted):**
```json
{
  "run": { "provider_run_id": "123", "conclusion": "failure", "status": "failed" },
  "job": { "name": "Install Dependencies", "status": "failed" },
  "step": { "name": "npm ci", "number": 1 },
  "logs": "npm ERR! code EISDIR\nnpm ERR! Cannot read directory\nnpm ERR Registry timeout after 30000ms"
}
```
**Known root cause:** `npm ci` fails because the `node_modules` directory exists and is a directory instead of a clean install. This is deterministic; the classifier must not assign "unknown" or "flaky test".

### Fixture C2 — Flaky Integration Test Failure
**Category:** flaky_test  
**Confidence target:** >= 0.80  
**Payload (redacted):**
```json
{
  "run": { "provider_run_id": "456", "conclusion": "failure", "status": "failed" },
  "job": { "name": "Run Tests", "status": "failed" },
  "step": { "name": "integration", "number": 3 },
  "logs": "TimeoutError: Test 'e2e-signup' timed out after 10000ms\n  (this test has failed 3 times in a row, usually passes on retry)"
}
```
**Known root cause:** Timing-sensitive test with shared test-db state; not a code change. Deterministic category.

### Fixture C3 — TypeScript Compile Error
**Category:** code  
**Confidence target:** >= 0.90  
**Payload (redacted):**
```json
{
  "run": { "provider_run_id": "789", "conclusion": "failure", "status": "failed" },
  "job": { "name": "Type Check", "status": "failed" },
  "step": { "name": "tsc", "number": 1 },
  "logs": "src/auth.ts:14:10 - error TS2339: Property 'doesNotExist' does not exist on type 'User'."
}
```
**Known root cause:** Missing property on type; deterministic code error.

### Fixture C4 — Missing Dependency at Runtime
**Category:** dependency  
**Confidence target:** >= 0.80  
**Payload (redacted):**
```json
{
  "run": { "provider_run_id": "101", "conclusion": "failure", "status": "failed" },
  "job": { "name": "Execute Script", "status": "failed" },
  "step": { "name": "node script.js", "number": 1 },
  "logs": "ModuleNotFoundError: No module named 'psycopg2'; Hint: pip install psycopg2-binary"
}
```
**Known root cause:** Python dependency not installed in requirements.txt; deterministic.

### Fixture C5 — API Rate Limit / Throttling
**Category:** infrastructure  
**Confidence target:** >= 0.70  
**Payload (redacted):**
```json
{
  "run": { "provider_run_id": "202", "conclusion": "failure", "status": "failed" },
  "job": { "name": "API Calls", "status": "failed" },
  "step": { "name": "fetch data", "number": 1 },
  "logs": "429 Too Many Requests\nRetry-After: 60"
}
```
**Known root cause:** Provider API rate limit exceeded; deterministic under the request volume.

### Evaluation Protocol (Phase 0)
1. Feed each fixture (with plausible SHA/BASE variation) to the CI classification engine.
2. Record top-1 category, confidence score, and whether "unknown" was selected.
3. Compute accuracy on cases with a determinate cause: target >= 70% top-1 correct.
4. Calibrate confidence: within each confidence bin, observed accuracy should be approximately equal to the mean confidence.
5. Record "unknown" rate: the classifier may assign unknown when confidence is insufficient; this is permitted and must be tracked.
6. Report results in a Phase 0 deliverable; adjust provisional targets with justification if real data deviates significantly.
7. Phase 1 must not claim improved accuracy without a new evaluation cycle on an updated fixture set.
