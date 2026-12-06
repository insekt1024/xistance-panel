import crypto from "node:crypto";
import type { RatholeConfig } from "@xistance/types";

// ---------------------------------------------------------------------------
// RATHOLE (rapiz1/rathole) config generation (TOML).
// rathole runs on the Foreign node (server); rathole client on the Iran node.
// One panel config drives both processes: the Foreign side exposes
// `bindPort`; the Iran side dials it and forwards each service to its local
// address.
// ---------------------------------------------------------------------------

/**
 * Quote a value for a TOML basic string.
 *
 * Same control-character rejection as frp.ts: escaping only backslash and
 * double-quote lets a raw newline through, which terminates the line and lets
 * the following text be parsed as TOML. Rathole configs carry per-service
 * tokens, so this is the same injection primitive in the same class of file.
 */
function tomlQuote(s: string): string {
   
  if (/[\u0000-\u001f\u007f]/.test(s)) {
    throw new Error(
      "Rathole config value contains a control character, which cannot be represented in TOML",
    );
  }
  return `"${s.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

/** One TOML table header name segment, checked against the schema's charset. */
function tomlKey(s: string): string {
  // The schema enforces this too, but this is the trust boundary for TOML
  // structure and a cheap re-check beats a broken config on the target.
  if (!/^[a-zA-Z0-9._-]{1,64}$/.test(s)) {
    throw new Error("Rathole service name contains characters unsafe as a TOML key");
  }
  return s;
}

/**
 * Guard: a noise config without its key half is only caught by Zod at the API
 * boundary, and this builder is also reachable from persisted configs.
 */
function noiseKey(c: RatholeConfig): string {
  const key = c.noise?.localPrivateKey;
  if (c.transport === "noise" && !key) {
    throw new Error("Rathole noise transport requires noise.localPrivateKey (rathole --genkey)");
  }
  return key ?? "";
}

/**
 * Derive the Noise public half from the stored private key.
 *
 * NK is a key exchange, so the client needs the public half, but the panel
 * stores one key (the operator runs `rathole --genkey` once). Deriving it here
 * keeps the client config self-consistent with the server's instead of asking
 * the operator to paste a second value they must match by hand.
 */
export function deriveNoisePublicKey(privateKey: string): string {
  const der = Buffer.concat([
    Buffer.from("302e020100300506032b656e04220420", "hex"),
    Buffer.from(privateKey, "base64"),
  ]);
  const jwk = crypto.createPublicKey(
    crypto.createPrivateKey({ key: der, format: "der", type: "pkcs8" }),
  ).export({ format: "jwk" }) as { x: string };
  return Buffer.from(jwk.x, "base64url").toString("base64");
}

/** `[server]` table for the Foreign node. */
export function buildRatholeServerConfig(c: RatholeConfig): string {
  const out: string[] = [];
  out.push("[server]");
  out.push(`bind_addr = ${tomlQuote(`${c.serverBindAddr}:${c.bindPort}`)}`);
  if (!c.nodelay) out.push("nodelay = false");
  // Both sides must declare the transport, or a noise client meets a plain-TCP
  // server and the connection fails in a way that reads as a firewall issue.
  if (c.transport === "noise") {
    out.push("");
    out.push("[server.transport]");
    out.push('type = "noise"');
    out.push("");
    out.push("[server.transport.noise]");
    out.push(`local_private_key = ${tomlQuote(noiseKey(c))}`);
  }
  for (const s of c.services) {
    out.push("");
    out.push(`[server.services.${tomlKey(s.name)}]`);
    out.push(`token = ${tomlQuote(s.token)}`);
    out.push(`bind_addr = ${tomlQuote(`${s.bindAddr}:${s.bindPort}`)}`);
  }
  return out.join("\n") + "\n";
}

/** `[client]` table for the Iran node. `serverAddr` is the Foreign endpoint. `serverPublicKey` is the server's Noise public half, derived from `c.noise.localPrivateKey` in engine planRathole. */
export function buildRatholeClientConfig(
  c: RatholeConfig,
  serverAddr: string,
  serverPublicKey?: string,
): string {
  const out: string[] = [];
  out.push("[client]");
  out.push(`remote_addr = ${tomlQuote(`${serverAddr}:${c.bindPort}`)}`);
  if (!c.nodelay) out.push("nodelay = false");
  if (c.transport === "noise") {
    out.push("");
    out.push("[client.transport]");
    out.push('type = "noise"');
    out.push("");
    out.push("[client.transport.noise]");
    out.push(`remote_public_key = ${tomlQuote(serverPublicKey ?? deriveNoisePublicKey(noiseKey(c)))}`);
  }
  for (const s of c.services) {
    out.push("");
    out.push(`[client.services.${tomlKey(s.name)}]`);
    out.push(`token = ${tomlQuote(s.token)}`);
    out.push(`local_addr = ${tomlQuote(s.localAddr)}`);
  }
  return out.join("\n") + "\n";
}