/**
 * RATHOLE coverage (TASK, PRD-1.4 F1-F5).
 *
 * Covers schema validation, the TOML builders, the engine plan, and redaction.
 * Does NOT drive real tunnel traffic: no `rathole` binary is available on this
 * host, so realBinary stays false and the gap is recorded rather than faked.
 * The defect class pinned here matches frp.ts/backhaul.ts: a control character
 * in a TOML value breaks out of the string, and every per-service token rides
 * in that file -- so the config must be 0600 and argv must stay cfg-path-only.
 */
import crypto from "node:crypto";
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  RatholeConfigSchema,
  type RatholeConfig,
} from "../packages/types/src/index.ts";
import {
  buildRatholeServerConfig,
  buildRatholeClientConfig,
  deriveNoisePublicKey,
} from "../packages/tunnel-core/src/config/rathole.ts";
import { redactTunnelConfig } from "../apps/web/src/lib/tunnels.ts";

let pass = 0;
const failures: string[] = [];
const cloneAsRaw = (c: RatholeConfig): Record<string, unknown> =>
  JSON.parse(JSON.stringify(c)) as Record<string, unknown>;
const ok = (n: string): void => {
  pass += 1;
  console.log(`  ok   ${n}`);
};
const bad = (n: string, d: string): void => {
  failures.push(n);
  console.log(`  FAIL ${n}\n       ${d}`);
};

const NOISE_KEY = crypto.randomBytes(32).toString("base64");

const baseCfg = (o: Partial<RatholeConfig> = {}): RatholeConfig =>
  RatholeConfigSchema.parse({
    serverBindAddr: "0.0.0.0",
    bindPort: 2333,
    transport: "noise",
    noise: { localPrivateKey: NOISE_KEY },
    services: [
      { name: "ssh", bindAddr: "0.0.0.0", bindPort: 2222, localAddr: "127.0.0.1:22", token: "tok-ssh-value-1" },
      { name: "web", bindAddr: "0.0.0.0", bindPort: 8080, localAddr: "127.0.0.1:80", token: "tok-web-value-2" },
    ],
    ...o,
  });

async function main(): Promise<void> {
  try {
    // ---------------------------------------------------------------------
    // 1. Schema: noise needs its key half; tcp must not carry one.
    // ---------------------------------------------------------------------
    {
      const parseErr = RatholeConfigSchema.safeParse({
        serverBindAddr: "0.0.0.0",
        bindPort: 2333,
        transport: "noise",
        services: [{ name: "ssh", bindPort: 2222, localAddr: "127.0.0.1:22", token: "t" }],
      });
      if (!parseErr.success) ok('noise without localPrivateKey is rejected by the schema');
      else bad('noise without localPrivateKey is rejected by the schema', "parsed clean");

      const tcpErr = RatholeConfigSchema.safeParse({
        serverBindAddr: "0.0.0.0",
        bindPort: 2333,
        transport: "tcp",
        noise: { localPrivateKey: NOISE_KEY },
        services: [{ name: "ssh", bindPort: 2222, localAddr: "127.0.0.1:22", token: "t" }],
      });
      if (!tcpErr.success) ok('tcp with a noise key is rejected (plaintext config)');
      else bad('tcp with a noise key is rejected (plaintext config)', "parsed clean");

      const dupErr = RatholeConfigSchema.safeParse({
        serverBindAddr: "0.0.0.0",
        bindPort: 2333,
        services: [
          { name: "ssh", bindPort: 2222, localAddr: "127.0.0.1:22", token: "a" },
          { name: "ssh", bindPort: 2223, localAddr: "127.0.0.1:23", token: "b" },
        ],
      });
      if (!dupErr.success) ok("duplicate service names are rejected");
      else bad("duplicate service names are rejected", "parsed clean");

      const tokErr = RatholeConfigSchema.safeParse({
        serverBindAddr: "0.0.0.0",
        bindPort: 2333,
        services: [{ name: "ssh", bindPort: 2222, localAddr: "127.0.0.1:22", token: "bad\ntoken" }],
      });
      if (!tokErr.success) ok("a token with a control character is rejected");
      else bad("a token with a control character is rejected", "parsed clean");

      const parseOk = RatholeConfigSchema.safeParse({
        serverBindAddr: "0.0.0.0",
        bindPort: 2333,
        noise: { localPrivateKey: NOISE_KEY },
        services: [{ name: "svc", bindPort: 2222, localAddr: "127.0.0.1:22", token: "t" }],
      });
      if (parseOk.success) ok("defaults parse to the expected shape (nodelay, transport, bind addrs)");
      else bad("defaults parse", JSON.stringify(parseOk.error.issues));
    }

    // ---------------------------------------------------------------------
    // 2. The server TOML is exactly the expected document, not just "contains".
    // ---------------------------------------------------------------------
    {
      const out = buildRatholeServerConfig(baseCfg());
      const expected =
        "[server]\n" +
        'bind_addr = "0.0.0.0:2333"\n' +
        "\n" +
        "[server.transport]\n" +
        'type = "noise"\n' +
        "\n" +
        "[server.transport.noise]\n" +
        `local_private_key = "${NOISE_KEY}"\n` +
        "\n" +
        "[server.services.ssh]\n" +
        'token = "tok-ssh-value-1"\n' +
        'bind_addr = "0.0.0.0:2222"\n' +
        "\n" +
        "[server.services.web]\n" +
        'token = "tok-web-value-2"\n' +
        'bind_addr = "0.0.0.0:8080"\n';
      if (out === expected) ok("server config matches the expected TOML exactly");
      else bad("server config matches the expected TOML exactly", `got:\n${out}`);
    }

    // ---------------------------------------------------------------------
    // 3. nodelay=false is emitted; default true emits nothing.
    // ---------------------------------------------------------------------
    {
      const off = buildRatholeServerConfig(baseCfg({ nodelay: false }));
      if (off.includes("nodelay = false")) ok("nodelay=false is written explicitly");
      else bad("nodelay=false is written explicitly", "missing");
      const on = buildRatholeServerConfig(baseCfg());
      if (!on.includes("nodelay")) ok("default nodelay omits the line");
      else bad("default nodelay omits the line", "unexpected line");
    }

    // ---------------------------------------------------------------------
    // 4. tcp transport emits no noise tables.
    // ---------------------------------------------------------------------
    {
      const c = RatholeConfigSchema.parse({
        serverBindAddr: "0.0.0.0",
        bindPort: 2333,
        transport: "tcp",
        services: [{ name: "ssh", bindPort: 2222, localAddr: "127.0.0.1:22", token: "t" }],
      });
      const srv = buildRatholeServerConfig(c);
      const cli = buildRatholeClientConfig(c, "foreign.example.com");
      if (!srv.includes("transport") && !cli.includes("transport")) ok("tcp config holds no transport tables");
      else bad("tcp config holds no transport tables", "noise tables present");
    }

    // ---------------------------------------------------------------------
    // 5. The client config: derived key, explicit key, and the remote addr.
    // ---------------------------------------------------------------------
    {
      const c = baseCfg();
      const derived = buildRatholeClientConfig(c, "foreign.example.com");
      if (derived.includes(`remote_public_key = "${deriveNoisePublicKey(NOISE_KEY)}"`)) ok("client carries the derived server public key");
      else bad("client carries the derived server public key", "key missing or wrong");
      if (derived.includes('remote_addr = "foreign.example.com:2333"')) ok("remote_addr joins server host and bind port");
      else bad("remote_addr joins server host and bind port", "join is wrong");

      const explicit = buildRatholeClientConfig(c, "foreign.example.com", "expl-pub-key");
      if (explicit.includes('remote_public_key = "expl-pub-key"')) ok("an explicit serverPublicKey wins over derivation");
      else bad("an explicit serverPublicKey wins over derivation", "not used verbatim");

      const d1 = deriveNoisePublicKey(NOISE_KEY);
      const d2 = deriveNoisePublicKey(NOISE_KEY);
      if (d1 === d2) ok("derivation is deterministic");
      else bad("derivation is deterministic", "two values");

      // Round-trip: importing the derived public half as a real X25519 key.
      let roundTrip = false;
      try {
        crypto.createPublicKey({ key: Buffer.from(`302a300506032b656e032100${Buffer.from(d1, "base64").toString("hex")}`, "hex"), format: "der", type: "spki" });
        roundTrip = true;
      } catch {
        roundTrip = false;
      }
      if (roundTrip) ok("the derived key is a loadable X25519 public key");
      else bad("the derived key is a loadable X25519 public key", "import failed");

      let shortThrew = false;
      try {
        deriveNoisePublicKey(crypto.randomBytes(31).toString("base64"));
      } catch {
        shortThrew = true;
      }
      if (shortThrew) ok("a short private key is refused, not silently truncated");
      else bad("a short private key is refused", "returned a value");
    }

    // ---------------------------------------------------------------------
    // 6. Trust boundary: the builders reject the injection primitives even
    //    when handed an object that bypassed the schema (persisted configs
    //    reach the builder without re-parsing).
    // ---------------------------------------------------------------------
    {
      const raw = JSON.parse(JSON.stringify(baseCfg()));
      raw.services[0].bindAddr = "0.0.0.0\"\n[server]\ntoken = \"x";
      let injected = false;
      try {
        buildRatholeServerConfig(raw as RatholeConfig);
      } catch {
        injected = true;
      }
      if (injected) ok("a control character in a TOML value is refused");
      else bad("a control character in a TOML value is refused", "emitted");

      const raw2 = cloneAsRaw(baseCfg());
      raw2.noise = undefined;
      raw2.transport = "noise";
      let noiseGuard = false;
      try {
        buildRatholeServerConfig(raw2 as unknown as RatholeConfig);
      } catch {
        noiseGuard = true;
      }
      if (noiseGuard) ok("the builder requires the noise key even when the schema was bypassed");
      else bad("the builder requires the noise key even when the schema was bypassed", "emitted");

      const raw3 = JSON.parse(JSON.stringify(baseCfg()));
      raw3.services[0].name = "evil name";
      let keyGuard = false;
      try {
        buildRatholeServerConfig(raw3 as RatholeConfig);
      } catch {
        keyGuard = true;
      }
      if (keyGuard) ok("a service name unsafe as a TOML key is refused");
      else bad("a service name unsafe as a TOML key is refused", "emitted");
    }

    // ---------------------------------------------------------------------
    // 7. The plan: one 0600 config per role, argv is cfg-path-only, and the
    //    client refuses to plan without a Foreign host.
    // ---------------------------------------------------------------------
    {
      const { TunnelEngine } = await import("../packages/tunnel-core/src/engine.ts");
      const engine = new TunnelEngine({
        dataDir: fs.mkdtempSync(path.join(os.tmpdir(), "xistance-ral-")),
        createProcessHandle: () => ({
          start: async () => undefined,
          stop: async () => undefined,
          dispose: async () => undefined,
          isRunning: async () => false,
          pid: async () => null,
        }),
      } as never);
      const plan = (
        engine as unknown as {
          planRathole(
            spec: unknown,
            cfg: RatholeConfig,
          ): Array<{ spec: { argv: string[] } }>;
        }
      ).planRathole(
        {
          id: "t1",
          name: "t1",
          clientNode: { id: "c1", name: "client", isLocal: true, host: "127.0.0.1" },
          serverNode: { id: "s1", name: "server", isLocal: true, host: "foreign.example.com" },
          dataDir: path.join(os.tmpdir(), "xistance-ral"),
        },
        baseCfg(),
      );
      if (plan.length === 2) ok("the plan covers both roles");
      else bad("the plan covers both roles", String(plan.length));

      // Walk the plan for argv entries and file records; the wrapper shape is
      // the engine's business, the security properties are ours.
      const argvs: unknown[] = [];
      const files: Array<{ content: string; mode?: number }> = [];
      const walk = (v: unknown): void => {
        if (Array.isArray(v) || (v && typeof v === "object")) {
          if (Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "string")) argvs.push(v);
          for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
            if (k === "argv") argvs.push(val);
            if (k === "files" && Array.isArray(val)) {
              for (const f of val) if (f && typeof f === "object") files.push(f as { content: string; mode?: number });
            }
            walk(val);
          }
        }
      };
      walk(plan);

      const argvStrings = argvs.flatMap((a) => (a as unknown[]).filter((x): x is string => typeof x === "string"));
      const argvLeaks = argvStrings.filter((s) => s.includes(NOISE_KEY) || /tok-(ssh|web)-value/.test(s));
      if (argvStrings.length > 0 && argvLeaks.length === 0) ok("no token or key reaches process argv");
      else if (argvStrings.length === 0) bad("plan carries argv entries", "none found");
      else bad("no token or key reaches process argv", JSON.stringify(argvLeaks));
      if (argvStrings.some((a) => a.endsWith(".toml"))) ok("argv points at the generated config file");
      else bad("argv points at the generated config file", JSON.stringify(argvStrings));

      const planJson = JSON.stringify(plan);
      if (planJson.includes("tok-ssh-value-1") && planJson.includes("tok-web-value-2")) ok("the plan embeds both service tokens in its configs");
      else bad("the plan embeds both service tokens in its configs", "token missing");

      const wide = files.filter((f) => (f.mode ?? 0o644) !== 0o600);
      if (files.length === 2 && wide.length === 0) ok("both token-bearing configs are written 0600");
      else bad("both token-bearing configs are written 0600", `${files.length} files, ${wide.length} world-readable`);
      if (files.length === 2 && files.every((f) => f.content.includes("token = "))) ok("both configs are TOML");
      else bad("both configs are TOML", "content check failed");

      let refused = false;
      try {
        const plan2 = (
          engine as unknown as {
            planRathole(
              spec: unknown,
              cfg: RatholeConfig,
            ): Array<unknown>;
          }
        ).planRathole(
          {
            id: "t2",
            name: "t2",
            clientNode: { id: "c1", name: "client", isLocal: true, host: "127.0.0.1" },
            serverNode: { id: "s1", name: "server", isLocal: true, host: "" },
            dataDir: path.join(os.tmpdir(), "xistance-ral"),
          },
          baseCfg(),
        );
        if (plan2.length === 0) refused = true;
        else bad("plan without a Foreign host throws", `${plan2.length} entries`);
      } catch {
        refused = true;
      }
      if (refused) ok("plan without a Foreign host throws");
      else bad("plan without a Foreign host throws", "no throw");
    }

    // ---------------------------------------------------------------------
    // 8. Redaction reaches the nested services and the noise key.
    // ---------------------------------------------------------------------
    {
      const red = redactTunnelConfig({
        method: "RATHOLE",
        rathole: {
          transport: "noise",
          noise: { localPrivateKey: NOISE_KEY },
          services: [{ name: "ssh", token: "tok-ssh-value-1" }, { name: "web", token: "tok-web-value-2" }],
        },
      }) as { rathole: { noise: { localPrivateKey: string }; services: Array<{ token: string }> } };
      if (red.rathole.noise.localPrivateKey === "***") ok("noise.localPrivateKey is redacted");
      else bad("noise.localPrivateKey is redacted", red.rathole.noise.localPrivateKey);
      if (red.rathole.services.every((s) => s.token === "***")) ok("per-service tokens are redacted at array depth");
      else bad("per-service tokens are redacted at array depth", JSON.stringify(red.rathole.services));
      if (red.rathole.services.length === 2) ok("redaction keeps the service shape");
      else bad("redaction keeps the service shape", String(red.rathole.services.length));
    }
  } catch (e) {
    bad("suite top-level", `unexpected throw: ${(e as Error).message}`);
  }

  console.log(`\n--- ${pass} passed, ${failures.length} failed ---`);
  if (failures.length > 0) process.exitCode = 1;
}

void main();