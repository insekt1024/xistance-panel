import type { Hysteria2Config } from "@xistance/types";

// ---------------------------------------------------------------------------
// HYSTERIA2 config generation (YAML).
//
// One upstream binary serves both modes from the same file schema:
// `hysteria server -c <yaml>` on the Foreign node and
// `hysteria client -c <yaml>` on the Iran node. The auth and obfs passwords
// ride inside the YAML, so the file contract matches every other method in
// this package: written mode 0600, argv is `hysteria <mode> -c <path>` and
// nothing else -- never a password, never `-c /dev/stdin`.
//
// YAML is whitespace-significant and unquoted scalars end at a bare newline,
// so every string value is emitted with double quotes and every value that
// contains a control character is refused rather than escaped: a raw newline
// would terminate the value and start attacker-controlled keys, which is the
// same injection class the TOML builders guard.
// ---------------------------------------------------------------------------

/** Refuse control characters; the schema also enforces this at the API boundary, but this builder is reachable from persisted configs. */
function yamlValue(s: string): string {
  if (/[\u0000-\u001f\u007f]/.test(s)) {
    throw new Error(
      "Hysteria2 config value contains a control character, which cannot be represented in YAML",
    );
  }
  return JSON.stringify(s);
}

/** `key: value` line at `indent` levels; `null` value emits the bare key (a mapping header). */
function kv(key: string, value: string | number | boolean | null, indent = 0): string {
  const pad = "  ".repeat(indent);
  if (value === null) return `${pad}${key}:`;
  return `${pad}${key}: ${typeof value === "string" ? yamlValue(value) : value}`;
}

/**
 * Server YAML for the Foreign node.
 *
 * Order follows upstream's Full Server Config: listen, tls, obfs, bandwidth,
 * auth, masquerade, the two convenience flags.
 */
export function buildHysteria2ServerConfig(c: Hysteria2Config): string {
  const s = c.server;
  const out: string[] = [];
  out.push(kv("listen", `${s.bindAddr}:${s.listenPort}`));
  out.push("tls:");
  out.push(kv("cert", s.certPath, 1));
  out.push(kv("key", s.keyPath, 1));
  if (s.obfs) {
    out.push("obfs:");
    out.push(kv("type", s.obfs.type, 1));
    out.push(kv(s.obfs.type, null, 1)); // type-selector subsection
    out.push(kv("password", s.obfs.password, 2));
  }
  if (s.bandwidth && (s.bandwidth.upMbps > 0 || s.bandwidth.downMbps > 0)) {
    out.push("bandwidth:");
    out.push(kv("up", `${s.bandwidth.upMbps} mbps`, 1));
    out.push(kv("down", `${s.bandwidth.downMbps} mbps`, 1));
  }
  out.push("auth:");
  out.push(kv("type", "password", 1));
  out.push(kv("password", s.auth.password, 1));
  if (s.masquerade) {
    out.push("masquerade:");
    if (s.masquerade.type === "file") {
      out.push(kv("type", "file", 1));
      out.push(kv("file", s.masquerade.file, 1));
    } else {
      out.push(kv("type", "proxy", 1));
      out.push(kv("url", s.masquerade.url, 1));
      out.push(kv("rewriteHost", true, 1));
    }
  }
  if (s.ignoreClientBandwidth) out.push(kv("ignoreClientBandwidth", true));
  if (s.speedTest) out.push(kv("speedTest", true));
  return out.join("\n") + "\n";
}

/**
 * Client YAML for the Iran node. Auth and obfs come from the server half (the
 * single source), and `forward: local` listens on the Iran box and proxies
 * through the server to `remoteAddr`, which is reached from the Foreign node
 * -- the same direction as every other method in the panel.
 */
export function buildHysteria2ClientConfig(c: Hysteria2Config): string {
  const s = c.server;
  const cl = c.client;
  const out: string[] = [];
  out.push(kv("server", `${cl.serverAddr}:${cl.serverPort}`));
  if (cl.sni) out.push(kv("sni", cl.sni));
  out.push("tls:");
  out.push(kv("insecure", cl.insecure, 1));
  if (s.obfs) {
    out.push("obfs:");
    out.push(kv("type", s.obfs.type, 1));
    out.push(kv(s.obfs.type, null, 1));
    out.push(kv("password", s.obfs.password, 2));
  }
  out.push("auth:");
  out.push(kv("type", "password", 1));
  out.push(kv("password", s.auth.password, 1));
  out.push("forward:");
  out.push(kv("type", "local", 1));
  out.push(kv("listen", `127.0.0.1:${cl.localPort}`, 1));
  out.push(kv("remote", cl.remoteAddr, 1));
  return out.join("\n") + "\n";
}