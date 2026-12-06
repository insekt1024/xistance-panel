Three unit regressions found by the full-suite rerun of 2026-12-04 were root-caused and fixed. Replication: `TURBO_DISABLE=true npx tsx scripts/test-ssrf-guard.ts` etc.; prevention asserted by the suites themselves now passing.

## 1. test-forward-reconcile.ts — ReferenceError: cannot access 'statuses' before initialization (exit 1)

- Symptom: suite crashed at line 398 with `ReferenceError: Cannot access 'statuses' before initialization`; no assertions ran, no summary printed, so the runner recorded a bare exit 1.
- Root cause: a stray `void statuses;` line sat immediately before the `const statuses = await planGroupsAndApply(...)` binding in the same block scope — a temporal-dead-zone reference. Artifact of an earlier mutation probe left in place.
- Fix: deleted the stray line; the binding was then genuinely unused (its section asserts via `written`), so the call is now `await planGroupsAndApply(...)`.
- Verified: `26 passed, 0 failed`; lint 0 problems.

## 2. test-ssrf-guard.ts — "port-forward still allows a routable target (example.com)" FAIL (exit 1)

- Symptom: `FAIL port-forward still allows a routable target (example.com): Forwarding to internal, private, or link-local addresses is not allowed`.
- Root cause: NOT a product defect. This host's resolver answers `example.com` with `198.18.0.121` (RFC 2544 benchmark range, DNS interception). `isPrivateIp` blocks that range by design — the guard is correct; the test depended on live DNS giving a public A record.
- Fix: resolve `example.com` inline before asserting. Outcomes: unresolvable → SKIP with the DNS reason; resolves only into ranges the guard must block → SKIP naming the observed IP (guard working); otherwise assert the FQDN passes. `1.1.1.1` (literal, DNS-free) still asserted as before. Repo convention is SKIP-not-FAIL for unavailable external targets.
- Verified: `116 passed, 0 failed, 1 skipped`, skip reason printed.

## 3. test-real-binary-evidence.ts — exact-partition FAIL on RATHOLE + HYSTERIA2 (exit 1)

- Symptom: `RATHOLE, HYSTERIA2 appear in NEITHER list -- a method must be either proved or recorded as unproved, never silently absent`.
- Root cause: `.agent/evidence/real-binary-evidence.json` partitioned only the previous method set. RATHOLE was added to the product earlier without updating the ledger (pre-existing gap); HYSTERIA2 is new in this cycle. Honest status for both: config/argv proven against the real schema, real binary never executed on a target OS.
- Fix: added explicit `methodsWithoutRealBinaryEvidence` entries for `RATHOLE` and `HYSTERIA2` with honest reasons (no overclaim); updated the ledger `note` from the stale "8/9" to "9/12, 3 recorded as not proved".
- Verified: `157 passed, 0 failed`; summary now reports `9/12 methods ... 3 recorded as not proved with a real binary`.

## Gates after fixes

- `version:check`: all 7 files match 1.4.0.
- `lint`: 0 problems.
- `typecheck`: rc=0.
- `docs:check`: `v1.4.0 pins match, all 4 doc suites green`.

## Still failing (environment/release-gated, no product defect)

- `test-release-manifest-freshness.ts` (staged archive digest vs current build), `test-release-version-commit-parity.ts` (BUILD_ID mismatch across `dist/arm64` from an earlier build) — both label themselves "readiness finding, not a product defect" and require a real release cut of every arch from one build; user authorization for that cut is pending.