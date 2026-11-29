// Runs once when the Node.js server starts: rehydrate the tunnel engine from
// the database so previously-running tunnels survive panel restarts, and start
// the traffic sampler.

import { buildDeploySpec } from "./src/lib/tunnels";
import { mapPool } from "./src/lib/pool";

// Bound fan-out for boot rehydration: one unreachable node must not serialize
// the startup of every other tunnel. Matches the dashboard's fan-out cap so
// boot and page refreshes contend on the same small pool.
export const BOOT_CONCURRENCY = 5;

type DbTunnel = {
  id: string;
  name: string;
  method: string;
  config: unknown;
  clientNodeId: string | null;
  serverNodeId: string | null;
  state: string;
  autostart: boolean;
  clientNode: {
    id: string;
    host: string;
    sshUser: string;
    sshPort: number;
    authMethod: string;
    sshKeyEncrypted: string | null;
    sshPasswordEnc: string | null;
  } | null;
  serverNode: {
    id: string;
    host: string;
    sshUser: string;
    sshPort: number;
    authMethod: string;
    sshKeyEncrypted: string | null;
    sshPasswordEnc: string | null;
  } | null;
};

type DbLike = {
  tunnel: {
    update: (args: { where: { id: string }; data: { state: string } }) => Promise<unknown>;
  };
};

type DeployEngine = {
  deploy: (spec: unknown) => Promise<void>;
};

/** Rehydrate every previously-running tunnel at boot through a bounded pool
 * so a slow/unreachable node does not stall the rest. Per-tunnel failures are
 * isolated (mark stopped, continue), matching the prior sequential behavior. */
export async function rehydrateTunnels(
  db: DbLike,
  engine: DeployEngine,
  tunnels: DbTunnel[],
): Promise<void> {
  await mapPool(tunnels, BOOT_CONCURRENCY, async (t) => {
    try {
      const spec = await buildDeploySpec(
        t as Parameters<typeof buildDeploySpec>[0],
        t.clientNode,
        t.serverNode,
      );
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

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    try {
      const { prisma } = await import("@xistance/db");
      const { getEngine } = await import("@/lib/engine");
      const { startTrafficSampler } = await import("@/lib/sampler");
      const { reconcilePortForwards } = await import("@/lib/forward-supervisor");
      const { startMaintenance } = await import("@/lib/maintenance");

      const tunnels = await prisma.tunnel.findMany({
        where: {
          OR: [
            { state: "running" },
            { state: "starting", autostart: true },
          ],
        },
        include: {
          clientNode: { select: { id: true, name: true, type: true, host: true, sshUser: true, sshPort: true, authMethod: true, sshKeyEncrypted: true, sshPasswordEnc: true } },
          serverNode: { select: { id: true, name: true, type: true, host: true, sshUser: true, sshPort: true, authMethod: true, sshKeyEncrypted: true, sshPasswordEnc: true } },
        },
      });
      await rehydrateTunnels(prisma, getEngine() as unknown as DeployEngine, tunnels);
      // Re-deploy enabled port-forward rules so they match their persisted state.
      try {
        await reconcilePortForwards();
        console.log("[instrumentation] port-forward rules reconciled");
      } catch (err) {
        console.error("[instrumentation] port-forward reconcile failed", err);
      }
      startTrafficSampler();
      startMaintenance();
      console.log("[instrumentation] traffic sampler + maintenance started");

      // Flush debounced engine stats to disk on shutdown so up to 5s of
      // traffic counters aren't lost across restarts.
      const engine = getEngine();
      const flush = () => {
        try {
          engine.flushStats();
        } catch {
          /* best effort */
        }
      };
      const flushAndExit = () => {
        flush();
        // Previously the handlers swallowed SIGTERM/SIGINT (flush only), so
        // the orchestrator had to SIGKILL us. Exit after a short drain delay.
        setTimeout(() => process.exit(0), 250);
      };
      process.once("SIGTERM", flushAndExit);
      process.once("SIGINT", flushAndExit);
      process.once("beforeExit", flush);
    } catch (err) {
      console.error("[instrumentation] rehydration failed", err);
    }
  }
}
