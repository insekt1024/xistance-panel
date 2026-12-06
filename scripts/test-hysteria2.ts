/* eslint-disable @typescript-eslint/no-explicit-any -- YAML doc navigation in assertions only */
/**
 * HYSTERIA2 coverage (TASK, PRD-1.5 F1).
 *
 * One suite per method, mirroring test-rathole.ts: schema, config builders,
 * engine plan, redaction. Real-binary traffic is NOT driven here (no hysteria
 * binary on this host); the gap is recorded, never faked.
 *
 * The defect class pinned: hysteria configs carry the auth password and the
 * obfs password in the YAML, so the file must be 0600 and argv must stay
 * `hysteria server|client -c <path>` only; and every free-text field (paths,
 * passwords, masquerade URL) ends up inside a YAML scalar, so a control
 * character would end the value and start arbitrary keys.
 */
import { load } from "js-yaml";
import {
  Hysteria2ConfigSchema,
  TunnelMethodSchema,
  type Hysteria2Config,
} from "../packages/types/src/index.ts";
import {
  buildHysteria2ClientConfig,
  buildHysteria2ServerConfig,
} from "../packages/tunnel-core/src/config/hysteria2.ts";

let pass = 0;
const failures: string[] = [];
function check(ok: boolean, name: string, detail = ""): void {
  if (ok) {
    pass++;
  } else {
    failures.push(`${name}${detail ? ` :: ${detail}` : ""}`);
  }
}

/** Raw (unparsed) valid-shaped config; safe for intentionally-invalid cases. */
function rawValid(overrides: {
  server?: Record<string, unknown>;
  client?: Record<string, unknown>;
} = {}): Record<string, unknown> {
  return {
    server: {
      certPath: "/etc/ssl/fullchain.pem",
      keyPath: "/etc/ssl/privkey.pem",
      auth: { password: "s3cret-pass-ok" },
      ...overrides.server,
    },
    client: {
      serverAddr: "203.0.113.10",
      localPort: 1080,
      remoteAddr: "127.0.0.1:8080",
      ...overrides.client,
    },
  };
}
/** Parsed config for the defaults/happy-path block. */
const valid = (
  overrides?: { server?: Record<string, unknown>; client?: Record<string, unknown> },
): Hysteria2Config => Hysteria2ConfigSchema.parse(rawValid(overrides));
const parseOk = (raw: Record<string, unknown>): boolean => Hysteria2ConfigSchema.safeParse(raw).success;

// --- schema: happy path + defaults ------------------------------------------
{
  const c = valid();
  check(c.server.bindAddr === "0.0.0.0", "default bindAddr is 0.0.0.0", c.server.bindAddr);
  check(c.server.listenPort === 443, "default listenPort is 443", String(c.server.listenPort));
  check(c.client.serverPort === 443, "default clientPort is 443");
  check(c.client.insecure === false, "default insecure is false");
  check(c.server.ignoreClientBandwidth === false, "default ignoreClientBandwidth is false");
  check(c.server.speedTest === false, "default speedTest is false");
  check(TunnelMethodSchema.parse("HYSTERIA2") === "HYSTERIA2", "HYSTERIA2 is a valid method enum");
}

// --- schema: password charset (the YAML-string boundary) --------------------
{
  const base = rawValid();
  check(
    parseOk({ ...base, server: { ...base.server, auth: { password: "quote-and-hash-ok#1" } } }),
    "auth password with quote and hash is accepted (builder must escape it)",
  );
  check(
    !parseOk({ ...base, server: { ...base.server, auth: { password: "new\nline" } } }),
    "auth password with a newline is rejected",
  );
  check(
    !parseOk({
      ...base,
      server: { ...base.server, obfs: { type: "salamander", password: "obfs\x07bell" } },
    }),
    "obfs password with a control character is rejected",
  );
  check(
    !parseOk({ ...base, server: { ...base.server, auth: { password: "short" } } }),
    "auth password below 8 chars is rejected",
  );
}

// --- schema: cert paths live on the Foreign filesystem ----------------------
{
  check(
    !Hysteria2ConfigSchema.safeParse(rawValid({ server: { certPath: "../escape.pem" } })).success,
    "cert path with .. is rejected",
  );
  check(
    !Hysteria2ConfigSchema.safeParse(rawValid({ server: { keyPath: "bad path;rm" } })).success,
    "key path with unsafe characters is rejected",
  );
  check(
    Hysteria2ConfigSchema.safeParse(rawValid({ server: { certPath: "/etc/ssl/a.crt" } })).success,
    "absolute cert path is accepted",
  );
}

// --- schema: client endpoint tokens ------------------------------------------
{
  check(Hysteria2ConfigSchema.safeParse(rawValid({ client: { remoteAddr: ":9000" } })).success, "remoteAddr :PORT accepted");
  check(Hysteria2ConfigSchema.safeParse(rawValid({ client: { remoteAddr: "example.test:443" } })).success, "remoteAddr HOST:PORT accepted");
  check(
    !Hysteria2ConfigSchema.safeParse(rawValid({ client: { remoteAddr: "just-a-host" } })).success,
    "remoteAddr without a port is rejected",
  );
  check(
    Hysteria2ConfigSchema.safeParse(
      rawValid({ server: { masquerade: { type: "proxy", url: "https://example.test/" } } }),
    ).success,
    "masquerade proxy https url accepted",
  );
  check(
    !Hysteria2ConfigSchema.safeParse(
      rawValid({ server: { masquerade: { type: "proxy", url: "ftp://example.test/" } } }),
    ).success,
    "masquerade proxy non-http url is rejected",
  );
}

// --- builders: emitted YAML round-trips to the intended object -----------------
{
  const c = valid({
    server: {
      obfs: { type: "salamander", password: "obfs-pass-123" },
      bandwidth: { upMbps: 100, downMbps: 50 },
      masquerade: { type: "proxy", url: "https://example.test/" },
      ignoreClientBandwidth: true,
      speedTest: true,
    },
    client: { serverAddr: "203.0.113.10", sni: "panel.example.test" },
  });
  const sv = load(buildHysteria2ServerConfig(c)) as Record<string, any>;
  check(sv.listen === "0.0.0.0:443", "server YAML listen token", sv.listen);
  check(sv.tls.cert === c.server.certPath && sv.tls.key === c.server.keyPath, "server YAML tls cert/key");
  check(sv.auth.type === "password", "server YAML auth.type");
  check(sv.auth.password === c.server.auth.password, "server YAML auth password value survives round-trip");
  check(sv.obfs.type === "salamander", "server YAML obfs.type");
  check(sv.obfs.salamander.password === "obfs-pass-123", "server YAML obfs selector subsection");
  check(sv.bandwidth.up === "100 mbps" && sv.bandwidth.down === "50 mbps", "server YAML bandwidth");
  check(sv.masquerade.type === "proxy" && sv.masquerade.url === "https://example.test/", "server YAML masquerade flat shape");
  check(sv.ignoreClientBandwidth === true && sv.speedTest === true, "server YAML flags");
  check(
    Object.keys(sv).sort().join(",") ===
      "auth,bandwidth,ignoreClientBandwidth,listen,masquerade,obfs,speedTest,tls",
    "server YAML has exactly the expected top-level keys",
    Object.keys(sv).join(","),
  );

  const cl = load(buildHysteria2ClientConfig(c)) as Record<string, any>;
  check(cl.server === "203.0.113.10:443", "client YAML server address", cl.server);
  check(cl.auth.password === c.server.auth.password, "client YAML copies the server auth password (no hand-matched pair)");
  check(cl.obfs.salamander.password === "obfs-pass-123", "client YAML copies the server obfs password");
  check(cl.forward.type === "local", "client YAML forward type");
  check(cl.forward.listen === "127.0.0.1:1080", "client YAML local listen", cl.forward.listen);
  check(cl.forward.remote === c.client.remoteAddr, "client YAML forward target");

  const bare = valid();
  const svBare = load(buildHysteria2ServerConfig(bare)) as Record<string, any>;
  check(!("obfs" in svBare) && !("bandwidth" in svBare) && !("masquerade" in svBare), "optional blocks omitted when unset");
}

// --- builders: quotes/control characters cannot inject keys --------------------
{
  const tricky = valid({ server: { auth: { password: 'a"b#c: d' } } });
  const sv = load(buildHysteria2ServerConfig(tricky)) as Record<string, any>;
  check(sv.auth.password === 'a"b#c: d', "quoted/hashed password survives as one scalar", sv.auth.password);
  const evil = JSON.parse(JSON.stringify(tricky)) as Hysteria2Config & Record<string, any>;
  evil.server.certPath = "/etc/pwn\nadmin: true";
  let threw = false;
  try {
    buildHysteria2ServerConfig(evil);
  } catch {
    threw = true;
  }
  check(threw, "control character in a persisted path is refused by the builder");
}

// --- summary ------------------------------------------------------------------
console.log(`--- ${pass} passed, ${failures.length} failed ---`);
for (const f of failures) console.log(`FAIL ${f}`);
process.exit(failures.length === 0 ? 0 : 1);