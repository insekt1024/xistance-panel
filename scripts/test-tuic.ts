/**
 * TUIC coverage (TASK, PRD-1.6).
 *
 * One suite per method, mirroring test-hysteria2.ts: schema, config builders,
 * and the exact key sets the real binaries accept. Real-binary traffic is NOT
 * driven here (tuic is a Linux target binary and this host is Windows); the gap
 * is recorded in .agent/evidence/real-binary-evidence.json, never faked.
 *
 * The defect class pinned: tuic parses its config with
 * `serde_json::from_reader` under `#[serde(deny_unknown_fields)]`
 * (verified in tuic-server/src/config.rs and tuic-client/src/config.rs at tags
 * tuic-server-1.0.0 / tuic-client-1.0.0), so a single misspelled key makes the
 * binary refuse to start. The builders below must emit EXACTLY the upstream
 * field names: server flat, client nested under `relay`/`local`. And the
 * password is a JSON string value, so the emitted file must stay valid JSON
 * for every password the schema accepts.
 */
import {
  TuicConfigSchema,
  TunnelMethodSchema,
  type TuicConfig,
} from "../packages/types/src/index.ts";
import {
  buildTuicServerConfig,
  buildTuicClientConfig,
} from "../packages/tunnel-core/src/config/tuic.ts";

let pass = 0;
const failures: string[] = [];
function check(ok: boolean, name: string, detail = ""): void {
  if (ok) {
    pass += 1;
  } else {
    failures.push(`${name}${detail ? ` :: ${detail}` : ""}`);
  }
}

/** Raw (unparsed) valid-shaped config; safe for intentionally-invalid cases. */
function rawValid(
  overrides: { server?: Record<string, unknown>; client?: Record<string, unknown> } = {},
): { server: Record<string, unknown>; client: Record<string, unknown> } {
  return {
    server: {
      certPath: "/etc/xistance/tuic/fullchain.pem",
      keyPath: "/etc/xistance/tuic/privkey.pem",
      uuid: "2f7b1953-c441-4f18-9f45-cd5d0f6d5c74",
      password: "panel-tuic-pass-123456",
      ...overrides.server,
    },
    client: {
      serverAddr: "203.0.113.10",
      uuid: "2f7b1953-c441-4f18-9f45-cd5d0f6d5c74",
      password: "panel-tuic-pass-123456",
      ...overrides.client,
    },
  };
}
/** Parsed config for the defaults/happy-path block. */
const valid = (
  overrides?: { server?: Record<string, unknown>; client?: Record<string, unknown> },
): TuicConfig => TuicConfigSchema.parse(rawValid(overrides));
const parseOk = (raw: { server?: unknown; client?: unknown }): boolean =>
  TuicConfigSchema.safeParse(raw as Record<string, unknown>).success;

// --- schema: happy path + defaults ------------------------------------------
{
  const c = valid();
  check(c.server.bindAddr === "0.0.0.0", "default bindAddr is 0.0.0.0", c.server.bindAddr);
  check(c.server.listenPort === 443, "default server listenPort is 443", String(c.server.listenPort));
  check(c.server.congestionControl === "cubic", "default congestion_control is cubic", c.server.congestionControl);
  check(c.server.udpRelayIpv6 === true, "default udp_relay_ipv6 is true (upstream default)");
  check(c.server.zeroRttHandshake === false, "default zero_rtt_handshake is false (replay-attack vector)");
  check(c.server.dualStack === true, "default dual_stack is true");
  check(c.client.serverPort === 443, "default client port matches the server listener");
  check(c.client.localPort === 1080, "default local socks port is 1080", String(c.client.localPort));
  check(c.client.udpRelayMode === "native", "default udp_relay_mode is native");
  check(TunnelMethodSchema.parse("TUIC") === "TUIC", "TUIC is a valid method enum");
}

// --- schema: UUID + password validation -------------------------------------
{
  check(
    !parseOk({ ...rawValid(), server: { uuid: "not-a-uuid" } }),
    "non-UUID server uuid is rejected",
  );
  check(
    !parseOk({ ...rawValid(), client: { uuid: "2f7b1953-c441-4f18-9f45-cd5d0f6d5c75" } }),
    "client.uuid differing from server.uuid is rejected (single tuic user pair)",
  );
  check(
    !parseOk({ ...rawValid(), server: { password: "panel-tuic-pass-XXXX" } }),
    "client.password differing from server.password is rejected",
  );
  check(
    !parseOk({ ...rawValid(), client: { serverPort: 8443 } }),
    "client.serverPort differing from the server listener is rejected",
  );
  check(
    !parseOk({ ...rawValid(), server: { password: "short" } }),
    "password below 8 chars is rejected",
  );
  check(
    !parseOk({ ...rawValid(), server: { password: "bad\u0000ctl" } }),
    "password with a control character is rejected (JSON string boundary)",
  );
  check(
    !parseOk({ ...rawValid(), server: { password: "new\nline" } }),
    "password with a newline is rejected",
  );
}

// --- schema: cert paths live on the Foreign filesystem -----------------------
{
  check(
    !parseOk({ ...rawValid(), server: { certPath: "../escape.pem" } }),
    "cert path with .. is rejected",
  );
  check(
    parseOk({ ...rawValid(), server: { ...rawValid().server, certPath: "/etc/xistance/tuic/other.crt" } }),
    "alternate absolute cert path is accepted",
  );
}

// --- builders: emitted JSON key sets match the upstream deny_unknown_fields --
{
  const c = valid();
  const sv = JSON.parse(buildTuicServerConfig(c)) as Record<string, unknown>;
  const cl = JSON.parse(buildTuicClientConfig(c)) as Record<string, unknown>;

  check(
    Object.keys(sv).sort().join(",") ===
      [
        "auth_timeout",
        "certificate",
        "congestion_control",
        "dual_stack",
        "log_level",
        "max_external_packet_size",
        "max_idle_time",
        "private_key",
        "receive_window",
        "send_window",
        "server",
        "task_negotiation_timeout",
        "udp_relay_ipv6",
        "users",
        "zero_rtt_handshake",
      ].sort().join(","),
    "server JSON has exactly the upstream top-level key set",
    Object.keys(sv).join(","),
  );
  check(sv.server === "0.0.0.0:443", "server JSON address token", sv.server);
  check(
    sv.users &&
      Object.keys(sv.users).length === 1 &&
      sv.users[c.server.uuid] === c.server.password,
    "server JSON users map carries the single uuid->password pair",
  );
  check(sv.certificate === c.server.certPath && sv.private_key === c.server.keyPath, "server JSON cert/key paths");

  check(
    Object.keys(cl).sort().join(",") === "local,log_level,relay",
    "client JSON top level is exactly relay/local/log_level",
    Object.keys(cl).join(","),
  );
  check(
    Object.keys(cl.relay).sort().join(",") === [
      "congestion_control",
      "disable_native_certs",
      "gc_interval",
      "gc_lifetime",
      "heartbeat",
      "password",
      "receive_window",
      "send_window",
      "server",
      "timeout",
      "udp_relay_mode",
      "uuid",
      "zero_rtt_handshake",
    ].sort().join(","),
    "client JSON relay block has exactly the emitted upstream key set",
    Object.keys(cl.relay).join(","),
  );
  check(cl.relay.server === "203.0.113.10:443", "client JSON relay server address", cl.relay.server);
  check(cl.relay.uuid === c.client.uuid && cl.relay.password === c.client.password, "client JSON relay user pair");
  check(cl.relay.congestion_control === c.server.congestionControl, "client JSON copies the server congestion_control (one negotiation)");
  check(cl.local.server === "127.0.0.1:1080", "client JSON local socks5 listener", cl.local.server);
}

// --- builders: passwords round-trip as JSON strings ---------------------------
{
  const tricky = valid({ server: { password: 'a"b\\c#d: e' }, client: { password: 'a"b\\c#d: e' } });
  const sv = JSON.parse(buildTuicServerConfig(tricky)) as Record<string, unknown>;
  const cl = JSON.parse(buildTuicClientConfig(tricky)) as Record<string, unknown>;
  check(sv.users[tricky.server.uuid] === 'a"b\\c#d: e', "quoted/backslashed password survives the JSON round-trip", sv.users[tricky.server.uuid]);
  check(cl.relay.password === 'a"b\\c#d: e', "client relay password survives the JSON round-trip");
}

// --- builders: default-preserving emission (omitted optional blocks) ---------
{
  const bare = valid();
  const sv = JSON.parse(buildTuicServerConfig(bare)) as Record<string, unknown>;
  check(!("alpn" in sv), "alpn omitted when unset (upstream default)");
}

// --- summary ------------------------------------------------------------------
console.log(`--- ${pass} passed, ${failures.length} failed ---`);
for (const f of failures) console.log(`FAIL ${f}`);
process.exit(failures.length === 0 ? 0 : 1);