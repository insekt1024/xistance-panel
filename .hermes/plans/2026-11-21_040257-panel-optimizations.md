# Plan: panel optimizations (boot + hot reads)

Goal: Make server boot not serialize tunnel deploys on unreachable nodes, and lock in the already-shipped read-path optimizations so they stay green. No new dependencies, no speculative features, no UI changes.

## Current context / assumptions

- Repo root for all commands: `xistance-panel/` (never the wrapper root).
- Node >= 20.9, Next.js 16 App Router, `@xistance/*` workspace packages, SQLite default.
- Build only with `TURBO_DISABLE=true` (Turbopack chokes on `tunnels/bin/gost`).
- Baseline optimizations already shipped and covered by `scripts/test-optimizations.ts` (49 tests): query cache + single-flight (`apps/web/src/lib/query-cache.ts`), `mapPool` bounded concurrency (`apps/web/src/lib/pool.ts`), rate limits (`apps/web/src/lib/rate-limit.ts`), bounded engine caches (`packages/tunnel-core/src/bounded.ts`, `packages/tunnel-core/src/engine.ts`), SQLite indexes (`packages/db/prisma/schema.prisma`), sampler caps (`apps/web/src/lib/sampler.ts`), secret-excluding selects in list endpoints.
- No test framework besides tsx scripts; verification = `typecheck` → `lint` → `test-optimizations.ts` → `build`.
- One real remaining gap: boot rehydration in `apps/web/instrumentation.ts` deploys tunnels sequentially in a `for` loop, so one unreachable node stalls every tunnel behind it (one full SSH timeout each).

## Architecture / proposed approach

Extract a bounded `rehydrateTunnels(prisma, engine, tunnels)` that fans deploys out through `mapPool` with `BOOT_CONCURRENCY = 5`, keeping the existing per-tunnel error handling (mark stopped on failure, continue). `register()` fetches the tunnels once then calls it. Everything else stays as-is (YAGNI): metrics/traffic already cached, dashboard/tunnels pages already pool their engine calls, sampler already capped.

## Step-by-step tasks

### Task 1: Add `BOOT_CONCURRENCY` + `rehydrateTunnels` to instrumentation.ts

File: `apps/web/instrumentation.ts`

Add a static import and the bounded rehydration function:

```ts
import { mapPool } from "./src/lib/pool";

/** Bound fan-out for boot rehydration: one unreachable node must not
 * serialize the startup of every other tunnel. Matches the dashboard's fan-out
 * cap so boot and page refreshes contend on the same small pool. */
export const BOOT_CONCURRENCY = 5;

type DbNodeRow = {
  id: string; name: string; type: string; host: string; sshUser: string;
  sshPort: number; authMethod: string; sshKeyEncrypted: string | null;
  sshPasswordEnc: string | null;
};

type DbTunnelRow = {
  id: string; name: string; method: string; config: unknown;
  clientNodeId: string | null; serverNodeId: string | null;
  state: string; autostart: boolean;
  clientNode: DbNodeRow | null; serverNode: DbNodeRow | null;
};

type DbLike = {
  tunnel: {
    findMany: (args: unknown) => Promise<DbTunnelRow[]>;
    update: (args: { where: { id: string }; data: { state: string } }) => Promise<unknown>;
  };
};

type DeployEngine = { deploy: (spec: unknown) => Promise<void> };

/** Rehydrate every previously-running tunnel at boot through a bounded pool
 * so a slow/unreachable node does not stall the rest. Per-tunnel failures are
 * isolated (mark stopped, continue), matching the prior sequential behavior. */
export async function rehydrateTunnels(
  db: DbLike,
  engine: DeployEngine,
  tunnels: DbTunnelRow[],
): Promise<void> {
  await mapPool(tunnels, BOOT_CONCURRENCY, async (t) => {
    try {
      const spec = await buildDeploySpec(t, t.clientNode, t.serverNode);
      await engine.deploy(spec);
      console.log(`[instrumentation] rehydrated tunnel ${t.name}`);
    } catch (err) {
      console.error(`[instrumentation] failed to rehydrate ${t.name}`, err);
      try {
        await db.tunnel.update({ where: { id: t.id }, data: { state: "stopped" } });
      } catch (dbErr) {
        console.error(`[instrumentation] failed to mark ${t.name} stopped`, dbErr);
      }
    }
  });
}
```

Replace the inline `for (const t of tunnels) { ... }` deploy loop in `register()` (currently lines ~27-43) with:

```ts
      await rehydrateTunnels(prisma, getEngine(), tunnels);
```

The `findMany` call above it stays unchanged (same `where`/`include`).

Verification:
- `npm run typecheck` — expect: no errors, exit 0.
- `npm run lint` — expect: no errors, exit 0.

### Task 2: Write + run a focused unit test for `rehydrateTunnels` (TDD: test first)

File: create `scripts/test-boot-rehydrate.ts`

```ts
import { rehydrateTunnels } from "../apps/web/instrumentation.ts";

process.env.XTENC_KEY = "test-32-byte-hex-secret-0000000000000000";

const started: Record<string, number> = {};
const deployed: string[] = [];
let slowResolve!: () => void;
let slowStarted = false;

const engine = {
  deploy: async (spec: { id: string }) => {
    deployed.push(spec.id);
    started[spec.id] = Date.now();
    if (spec.id === "t-slow") {
      slowStarted = true;
      await new Promise<void>((resolve) => { slowResolve = resolve; });
    }
  },
} as { deploy: (spec: unknown) => Promise<void> };

const db = {
  tunnel: {
    findMany: async () => [],
    update: async () => undefined,
  },
} as { tunnel: { findMany: any; update: any } };

const tunnels = [
  { id: "t-a", name: "A", state: "running", autostart: true, method: "SSH", config: {}, clientNodeId: null, serverNodeId: null, clientNode: null, serverNode: null },
  { id: "t-slow", name: "Slow", state: "running", autostart: true, method: "SSH", config: {}, clientNodeId: null, serverNodeId: null, clientNode: null, serverNode: null },
  { id: "t-b", name: "B", state: "running", autostart: true, method: "SSH", config: {}, clientNodeId: null, serverNodeId: null, clientNode: null, serverNode: null },
];

const p = rehydrateTunnels(db, engine, tunnels);
// Give the pool a tick to launch all three deploys.
await new Promise((r) => setTimeout(r, 50));
if (!slowStarted) throw new Error("slow tunnel did not start early -> deploys are serial");
slowResolve();
await p;

if (deployed.length !== 3) throw new Error(`expected 3 deploys, got ${deployed.length}`);
const times = Object.values(started);
if (Math.max(...times) - Math.min(...times) > 60) {
  throw new Error(`deploys not concurrent: start spread ${Math.max(...times) - Math.min(...times)}ms`);
}
console.log("ok: boot deploys run concurrently");
process.exit(0);
```

Run:
- `TURBO_DISABLE=true npx tsx scripts/test-boot-rehydrate.ts` — expect: prints `ok: boot deploys run concurrently`, exit 0.

Note: `instrumentation.ts` imports `mapPool` via relative path `./src/lib/pool` deliberately, so tsx resolves it from the repo root without needing the `apps/web` `@/` alias.

### Task 3: Run the full verification pipeline

From `xistance-panel/`:

```
npm run version:check        # expect: versions in sync, exit 0
npm run lint                 # expect: no errors, exit 0
npm run typecheck            # expect: no errors, exit 0
TURBO_DISABLE=true npx tsx scripts/test-optimizations.ts   # expect: "49 passed, 0 failed", exit 0
TURBO_DISABLE=true npm run build           # expect: standalone output built, exit 0
```

Tests / validation: task 2's test is written before the implementation (fails because `rehydrateTunnels` does not exist yet), then task 1 implements it, then the test passes. The full pipeline in task 3 guards regressions across typecheck, lint, the 49 existing optimization tests, and the production build.

## Risks, tradeoffs, and open questions

- Parallel boot deploys can open several SSH sessions at once to the same unreachable node; `BOOT_CONCURRENCY = 5` caps blast radius, and each deploy is already bounded by `IS_RUNNING_TIMEOUT_MS` (5s probe) and `DISPOSE_TIMEOUT_MS` (15s teardown), so no single deploy can hang boot forever.
- Behavior on healthy setups is unchanged (tunnels still come up); only the failure/latency shape changes (an unreachable node no longer serializes the rest of boot).
- Open question: should `BOOT_CONCURRENCY` be env-overridable (`XT_BOOT_CONCURRENCY`)? Default 5 covers the common case; add the override only if an operator reports boot pressure. Deferred per YAGNI.
- Considered and deferred: cursor pagination on the tunnels list page (`apps/web/app/[locale]/(app)/tunnels/page.tsx` fetches all rows). It is bounded in practice by `mapPool(5)` plus the engine's status cache, and adding pagination needs a "load more" UI — a UX change, not a pure optimization. Revisit only if an operator reports large-list slowness.
- The test imports `buildDeploySpec` transitively through `instrumentation.ts` → `@/lib/tunnels` → `@xistance/tunnel-core`; it needs `XTENC_KEY` set (done in the test) but no database, since `buildDeploySpec` only decrypts the in-memory config and node rows passed in.
