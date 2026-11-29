import { rehydrateTunnels } from "../apps/web/instrumentation.ts";

process.env.XTENC_KEY = "test-32-byte-hex-secret-0000000000000000";

const sshCfg = {
  method: "SSH",
  ssh: {
    mode: "local",
    host: "127.0.0.1",
    port: 22,
    username: "root",
    auth: "key",
    localPort: 8080,
    remoteHost: "127.0.0.1",
    remotePort: 80,
  },
};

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
      await new Promise<void>((resolve) => {
        slowResolve = resolve;
      });
    }
  },
} as { deploy: (spec: unknown) => Promise<void> };

const db = {
  tunnel: {
    update: async () => undefined,
  },
} as {
  tunnel: {
    update: (
      args: { where: { id: string }; data: { state: string } },
    ) => Promise<unknown>;
  };
};

const tunnels = [
  {
    id: "t-a",
    name: "A",
    state: "running",
    autostart: true,
    method: "SSH",
    config: sshCfg,
    clientNodeId: null,
    serverNodeId: null,
    clientNode: null,
    serverNode: null,
  },
  {
    id: "t-slow",
    name: "Slow",
    state: "running",
    autostart: true,
    method: "SSH",
    config: sshCfg,
    clientNodeId: null,
    serverNodeId: null,
    clientNode: null,
    serverNode: null,
  },
  {
    id: "t-b",
    name: "B",
    state: "running",
    autostart: true,
    method: "SSH",
    config: sshCfg,
    clientNodeId: null,
    serverNodeId: null,
    clientNode: null,
    serverNode: null,
  },
];

;(async () => {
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
})().catch((err) => {
  console.error("FAIL:", err);
  process.exit(1);
});
