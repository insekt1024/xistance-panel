# PRD-1.6 — TUIC completion + optimization pass + green gates

Status: Active (planning 2026-12-05) · Owner: maintainer + Hermes loop · Target: 1.4.0 worktree (uncommitted, per release-parity gate)
Supersedes nothing. Closes: TASK-91 (TUIC wiring), TASK-90 (mobile overflow), TASK-89 (optimization pass), TASK-88 (full gate run green).
Source facts: PRD-1.5 §15–§17 (TUIC 1.0.0 schema + verified sidecar pins, canonical `tuic-protocol/tuic` 1.0.0 decided — Itsusinn fork REJECTED: dev tag, unpinned risk).

## 1. Objective

Complete the TUIC method wiring that a prior cycle left half-landed (types, `config/tuic.ts`, engine dispatch, binary descriptor, wizard METHODS tuple, import-dialog are already in the tree), then land the bounded optimization pass and take the full gate chain green.

## 2. In-flight state (preserved, not reset)

Uncommitted work carried from 2026-12-04 cycles: HYSTERIA2 + RATHOLE + TUIC core layers. Nothing in this cycle removes or rewrites that work. Baseline at cycle start: `version:check` 7/7; `typecheck` FAILS with 2 TS6133 errors in `tunnel-wizard.tsx` (`TUIC_UUID`/`TUIC_PASSWORD` declared, never read) — the wizard form layer is the gap.

## 3. Scope

- L1 Wizard: TUIC form fields (steps 2–4), `buildConfig` case, `validate` case, review preview; consumes the existing regexes (fixes the TS6133s).
- L2 i18n: TUIC keys in `en.json` AND `fa.json`, same edit, mirror HYSTERIA2 key set shape.
- L3 Tests: `scripts/test-tuic.ts` (new, mirrors `test-hysteria2.ts`), TUIC rows in `test-method-matrix.ts` (SUITE_FOR + row + list), registration in `run-all-tests.ts`, TUIC secret fields in `test-secret-redaction.ts`.
- L4 Evidence ledger: TUIC entry in `methodsWithoutRealBinaryEvidence` of `real-binary-evidence.json` with honest reason (config asserted against real Zod schema; binary never executed on a target OS). Suite currently FAILS without it.
- L5 Installer: `install.sh` TUIC_VERSION default + per-arch pin + SHA-256 check block mirroring the HYSTERIA2 path, fail-closed `XT_ALLOW_UNVERIFIED_BIN` behavior unchanged. Digests come ONLY from PRD-1.5 §15 (fetched sidecars) — never invented.
- L6 Examples/docs: `tunnels/examples/tuic-server.json` + `tuic-client.json` (strict JSON); README.md + README_FA.md method table rows; method counts in AGENTS.md files.
- L7 TASK-90: mobile 375px overflow on `/tunnels/new` — verify `scrollWidth <= clientWidth` measurement on a fresh standalone build; the `hidden text-sm sm:inline` step-label fix from 1.5 is already in the tree and needs re-measurement (prior attempt blocked by EBUSY rebuild).
- L8 TASK-89: optimization pass — findings from the gate run only, each fix carries one mutation-proven check. No speculative refactors.
- L9 TASK-88: full gate chain green: `npm run version:check && npm run lint && npm run typecheck && TURBO_DISABLE=true npx tsx scripts/run-all-tests.ts && TURBO_DISABLE=true npm run build`, excluding the two release-cut suites (readiness findings awaiting user release authority — stays BLOCKED by design).

## 4. Loop record (OMH ulw-loop)

- Classification: **project** (multi-layer feature completion + verification cycles).
- Finish line: the L9 command chain exits 0 and TASK-88/89/90/91 carry evidence-backed `passes` (the two release-parity suites remain excluded with the blocker recorded).
- Fence (may not be weakened): existing `scripts/test-*` suites' assertions, `scripts/lib/`, eslint config, `scripts/version.mjs`, CI workflows. Adding `scripts/test-tuic.ts` is allowed; editing an existing suite to pass is not.
- Judge: a delegated reviewer (not the builder) reruns the gates, the fence steps, and reads the diff.
- Permission profile: edits inside `xistance-panel/` worktree only; NO commit/push/release (user hard gate); no secrets in any file; preserve all uncommitted work; release-cut suites stay BLOCKED.
- Retry cap: 3 judged failures per task, then re-plan once from the ledger alone.
- Next-method research (after TASK-91): candidates from PRD-1.4 §4 / PRD-1.5 §7 (wstunnel, chisel, easytier, naiveproxy) — research facts inline, record in a follow-up PRD; nothing wired until a PRD exists.

## 5. Verification plan (per layer, mirrors method-implementation skill)

`version:check → lint → typecheck → test-tuic.ts → test-secret-redaction.ts → test-method-matrix.ts → test-real-binary-evidence.ts → build`. Mutation check per changed invariant (config content, redaction, matrix row, evidence partition): break, confirm failure, restore, confirm pass.

## 6. Known risks

- Installer digest drift: PRD-1.5 §15 values are already fetched sidecars; re-fetch to confirm before pinning (never eyeball HTML).
- Wizard is a ~2000-line file: edit strictly at the HYSTERIA2-mirror anchors (39/176/399/620/1749 + step renderers), no drive-by refactors.