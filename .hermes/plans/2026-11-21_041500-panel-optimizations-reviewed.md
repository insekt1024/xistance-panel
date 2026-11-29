# Reviewed plan: bounded boot rehydration (panel optimizations)

## Goal (one sentence)
Make panel boot not serialize tunnel deploys behind one unreachable/slow node, by rehydrating boot tunnels through the same bounded pool the dashboard already uses; lock in the already-shipped read-path optimizations via CI gates. Targets the request as asked — no goal beyond it.

## Target state

Consumers and their current workflow:
1. Operator restarting the panel on a VPS — `instrumentation.register()` rehydrates tunnels by deploying them one at a time in a sequential `for` loop; one unreachable node costs each tunnel behind it up to the full SSH/connect timeout (~30s per node) before the next deploy starts.
2. Dashboard/tunnels page operator — already pools engine calls via `mapPool`; no change needed.

Target state: boot deploys tunnels through a bounded fan-out (`BOOT_CONCURRENCY = 5`), so an unreachable node stalls at most one slot instead of the whole boot. Every other read path already optimized (query cache + single-flight, `mapPool` on pages, rate limits, bounded engine caches, SQLite indexes, sampler caps, secret-excluding selects); this plan locks it in with tests + CI.

Differences current → target:
1. `apps/web/instrumentation.ts`: sequential `for` deploy loop at boot → `rehydrateTunnels()` via `mapPool`. Why: removes the serial stall on unreachable nodes.
2. Same file: new exported `rehydrateTunnels(db, engine, tunnels)` function. Why: testable seam for concurrent-deploy behavior without a real engine.
3. New `scripts/test-boot-rehydrate.ts` regression test. Why: proves concurrency; outside judge = tsx run with deterministic fake engine/db.

## Raw material (not a digest)
- The sequential deploy loop: `apps/web/instrumentation.ts` lines ~27-43 (`for (const t of tunnels) { const spec = await buildDeploySpec(...); await getEngine().deploy(spec); ... }`).
- The pattern to reuse: `mapPool(items, limit, fn)` in `apps/web/src/lib/pool.ts` (already used by dashboard/tunnels pages and the traffic sampler).
- Engine bounds already in place: `IS_RUNNING_TIMEOUT_MS = 5_000`, `DISPOSE_TIMEOUT_MS = 15_000` (`packages/tunnel-core/src/engine.ts`).

Methods/tools a leading practitioner would use: read source → extract pure function → reuse existing pool → TDD test with fake engine/db → run tsc/eslint/tsx/Next build as outside judges.

## Options considered

| Option | Verdict | Reason |
| Sequential deploy (current) | Rejected (status quo) | One dead node serializes every tunnel behind it at boot. |
| A: `rehydrateTunnels` via `mapPool`, cap 5 | Chosen | Reuses battle-tested pool, zero new deps, testable seam, behavior unchanged on healthy setups. Blast radius capped at 5 concurrent SSH sessions to one unreachable node. |
| B: Sequential + per-deploy timeout only | Rejected | Timeout caps a single deploy but does not remove serialization; boot still stalls per dead node. |
| C: Unbounded `Promise.all` deploys | Rejected | Thundering herd of SSH sessions on boot; worse than serial on large installs. |

## Risk register

| Risk | Likelihood | Impact | Mitigation |
| Parallel SSH sessions to one unreachable node (≤5) | Medium | Low | Each deploy bounded by `IS_RUNNING_TIMEOUT_MS=5s` probe + `DISPOSE_TIMEOUT_MS=15s` teardown; pool cap 5. |
| Boot marks tunnel running though deploy failed | Low | Medium | Existing per-tunnel try/catch marks `state=stopped` on failure; preserved in extracted function. |
| Test timing assertion flaky | Low | Low | Tolerant start-spread wall-clock check (< 60ms) vs deterministic fake engine. |

## Success criteria (acceptance criteria)

| Criterion | Task | Verification scenario (outside judge) |
| Boot deploys tunnels concurrently, not serially | T-2 (test), T-1 (impl) | `TURBO_DISABLE=true npx tsx scripts/test-boot-rehydrate.ts` prints `ok: boot deploys run concurrently`, exit 0 — fake engine records concurrent start times, spread < 60ms. |
| Typecheck clean | T-1 | `npm run typecheck` exit 0 — outside judge = tsc. |
| Lint clean | T-1 | `npm run lint` exit 0 — outside judge = eslint. |
| Existing optimization tests still pass | T-3 | `TURBO_DISABLE=true npx tsx scripts/test-optimizations.ts` → `49 passed, 0 failed`, exit 0 — outside judge = tsx harness. |
| Production build succeeds | T-3 | `TURBO_DISABLE=true npm run build` exit 0 — outside judge = Next.js standalone build. |

## Lanes (node-prompt shape)

T-1 (M) — implement bounded boot rehydration
- DELIVERABLE: `apps/web/instrumentation.ts` exports `BOOT_CONCURRENCY = 5` and `rehydrateTunnels(db, engine, tunnels)`; `register()` calls it in place of the sequential `for` loop.
- SCOPE: only `instrumentation.ts` boot path. No route, engine, DB, or UI changes.
- VERIFY: `npm run typecheck` exit 0; `npm run lint` exit 0; `TURBO_DISABLE=true npx tsx scripts/test-boot-rehydrate.ts` exit 0.
- STOP WHEN: typecheck, lint, and the concurrency test all pass.
- depends_on: T-2 (implementation must exist for the test to go green; test is written first as red per TDD).

T-2 (S) — write + run concurrency regression test (TDD red first)
- DELIVERABLE: `scripts/test-boot-rehydrate.ts` — fake engine records deploy start times, fake db, asserts all 3 deploys start within 60ms (not serially).
- SCOPE: unit-level; no real network, DB, or engine.
- VERIFY: `TURBO_DISABLE=true npx tsx scripts/test-boot-rehydrate.ts` prints ok, exit 0 (red before T-1, green after).
- STOP WHEN: test passes against T-1 implementation.
- depends_on: none (written first); passes only after T-1.

T-3 (M) — full CI verification pipeline
- DELIVERABLE: run `version:check` → `lint` → `typecheck` → `test-optimizations.ts` → `build`. No code changes.
- SCOPE: repo-wide gates.
- VERIFY: each command exit 0; `test-optimizations.ts` reports `49 passed, 0 failed`.
- STOP WHEN: all five pass.
- depends_on: T-1, T-2.

Execution order: write T-2 test (red) → T-1 implement (green) → T-3 pipeline.

## Target-state coverage check

Target-state differences: 3 (sequential→pooled boot loop; new exported function; new regression test). Success criteria rows: 5.

Mapping (every difference has ≥1 row; counts differ because concurrency/lint/typecheck/build each independently gate diffs 1–3):
- Diff 1 (sequential→pooled boot loop) → T-1, verified by tsx concurrency test (criterion 1), typecheck (criterion 2), lint (criterion 3).
- Diff 2 (new exported function) → T-1, verified by typecheck confirming the export exists (criterion 2).
- Diff 3 (new regression test) → T-2, verified by tsx test run (criterion 1).
- Criteria 4 (existing 49 optimization tests) and 5 (standalone build) are regression guards, not tied to a single difference — they protect all diffs simultaneously.

Coverage complete: every difference has an owning task and a verification scenario; counts differ by design (multiple criteria per difference, plus two regression-guard rows). No user-excluded non-goals. No evidence gaps — all repo facts observed from direct source reads (no web evidence needed; behavior is local).

## Open points / not decided
- `BOOT_CONCURRENCY` is a fixed constant (5), not env-overridable. Deferred per YAGNI: add `XT_BOOT_CONCURRENCY` only if an operator reports boot pressure.

## Handoff readiness
Plan artifact is file-backed at this path. Implementation must not start from plan acceptance alone — requires the user's explicit go-ahead. Recommended follow-on path after acceptance: `ulw-work` single delivery cycle (three ordered lanes T-1→T-2→T-3 with shared write scope on `instrumentation.ts` plus an isolated test script), since the lanes are ordered and small.
