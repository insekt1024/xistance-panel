import type { TuicConfig } from "@xistance/types";

// ---------------------------------------------------------------------------
// TUIC config generation (strict JSON for tuic-protocol/tuic 1.0.0, protocol
// v5). TWO binaries with separate configs: `tuic-server -c <file>` on the
// Foreign node, `tuic-client -c <file>` on the Iran node. 1.0.0 parses the
// file with `serde_json::from_reader` + `deny_unknown_fields`
// (verified in tuic-server/src/config.rs at tag tuic-server-1.0.0): the config
// MUST be strict JSON — no `//` comments, no unknown keys — even though the tag
// README prints commented examples. So this builder emits exactly the key set
// upstream declares, nothing more.
//
// The user pair (UUID -> password) rides both configs, so the files follow the
// package contract: written mode 0600, argv is `tuic-server -c <path>` or
// `tuic-client -c <path>` and nothing else. JSON.stringify is the writer, so a
// control character in a string cannot break out into a new key the way the
// TOML/YAML builders must guard.
// ---------------------------------------------------------------------------

export function buildTuicServerConfig(c: TuicConfig): string {
  const s = c.server;
  const out: Record<string, unknown> = {
    server: `${s.bindAddr}:${s.listenPort}`,
    users: { [s.uuid]: s.password },
    certificate: s.certPath,
    private_key: s.keyPath,
    congestion_control: s.congestionControl,
    udp_relay_ipv6: s.udpRelayIpv6,
    zero_rtt_handshake: s.zeroRttHandshake,
    dual_stack: s.dualStack,
    auth_timeout: s.authTimeout,
    task_negotiation_timeout: s.taskNegotiationTimeout,
    max_idle_time: s.maxIdleTime,
    max_external_packet_size: s.maxExternalPacketSize,
    send_window: s.sendWindow,
    receive_window: s.receiveWindow,
    log_level: s.logLevel,
  };
  if (s.alpn && s.alpn.length > 0) out.alpn = s.alpn;
  return JSON.stringify(out, null, 2) + "\n";
}

export function buildTuicClientConfig(c: TuicConfig): string {
  const s = c.server;
  const cl = c.client;
  const relay: Record<string, unknown> = {
    server: `${cl.serverAddr}:${cl.serverPort}`,
    uuid: cl.uuid,
    password: cl.password,
    udp_relay_mode: cl.udpRelayMode,
    // Negotiation-shared values come from the server half (single source).
    congestion_control: s.congestionControl,
    zero_rtt_handshake: s.zeroRttHandshake,
    timeout: cl.timeout,
    heartbeat: cl.heartbeat,
    gc_interval: "3s",
    gc_lifetime: "15s",
    send_window: s.sendWindow,
    receive_window: s.receiveWindow,
    disable_native_certs: cl.disableNativeCerts,
  };
  if (cl.certificates && cl.certificates.length > 0) relay.certificates = cl.certificates;
  if (s.alpn && s.alpn.length > 0) relay.alpn = s.alpn;
  const out: Record<string, unknown> = {
    relay,
    local: { server: `127.0.0.1:${cl.localPort}` },
    log_level: cl.logLevel,
  };
  return JSON.stringify(out, null, 2) + "\n";
}