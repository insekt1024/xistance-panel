import { z } from "zod";

// ---------------------------------------------------------------------------
// Core enums
// ---------------------------------------------------------------------------

/**
 * A bare network address, as it may appear inside a concatenated URL or ssh
 * forward argument: a hostname, IPv4 literal, or IPv6 literal.
 *
 * Shared by DIRECT (`bindAddr`/`targetHost`) and REVERSE (`forwardHost`/
 * `remoteBindAddr`), because both are spliced into a single delimited string
 * where a "/", a space or a leading "-" silently changes the meaning.
 */
const hostLikeAddress = z
  .string()
  .min(1)
  .refine((v) => v.trim() === v, "must not have leading or trailing whitespace")
  .refine((v) => !/[\s\u0000-\u001f\u007f]/.test(v), "must not contain whitespace or control characters")
  // Scheme FIRST, for the same reason as the builder's check: "tcp://host"
  // contains "/" and would otherwise be reported as a delimiter problem, which
  // is technically true but tells the operator nothing about what to change.
  .refine((v) => !v.includes("://"), "must be a bare address, without a scheme")
  .refine((v) => !/[/\\?#@]/.test(v), "must not contain a URL delimiter (/ \\ ? # @)")
  .refine((v) => !v.startsWith("-"), "must not start with '-'")
  .refine(
    (v) => {
      // IPv6 literal first, optionally with a zone id. A colon is the
      // discriminator: no hostname or IPv4 literal contains one, and the
      // hostname pattern below would reject every IPv6 address.
      if (v.includes(":")) return /^[0-9A-Fa-f:.]+(?:%[A-Za-z0-9._~-]+)?$/.test(v);
      return /^[A-Za-z0-9_][A-Za-z0-9_-]*(\.[A-Za-z0-9_][A-Za-z0-9_-]*)*$/.test(v);
    },
    "must be a hostname, IPv4 or IPv6 literal",
  );

export const TunnelMethod = {
  BACKHAUL: "BACKHAUL",
  FRP: "FRP",
  GOST: "GOST", // Paqet / packet relay backed by gost
  ICMP: "ICMP", // pingtunnel — carries TCP/UDP/SOCKS5 inside ICMP echo
  SSH: "SSH",
  PORT_FORWARD: "PORT_FORWARD",
  DIRECT: "DIRECT", // single-node direct forward (listen -> target, no peer dial)
  REVERSE: "REVERSE", // NAT-friendly reverse: Iran dials out, Foreign exposes port
  XRAY: "XRAY", // Xray-core outbound (VLESS/VMess/Trojan/Shadowsocks, WS/TCP/gRPC, TLS/Reality)
  XUI: "XUI", // managed via X-UI / 3X-UI panel API (no local binary)
  RATHOLE: "RATHOLE", // rathole — Rust reverse proxy, per-service tokens, low RAM
  HYSTERIA2: "HYSTERIA2", // apernet hysteria — QUIC/HTTP3 proxy, brutal congestion control
  TUIC: "TUIC", // tuic-protocol/tuic — QUIC UDP relay (v5), separate server+client binaries
} as const;
export type TunnelMethod = (typeof TunnelMethod)[keyof typeof TunnelMethod];

export const TunnelMethodSchema = z.enum([
  TunnelMethod.BACKHAUL,
  TunnelMethod.FRP,
  TunnelMethod.GOST,
  TunnelMethod.ICMP,
  TunnelMethod.SSH,
  TunnelMethod.PORT_FORWARD,
  TunnelMethod.DIRECT,
  TunnelMethod.REVERSE,
  TunnelMethod.XRAY,
  TunnelMethod.XUI,
  TunnelMethod.RATHOLE,
  TunnelMethod.HYSTERIA2,
  TunnelMethod.TUIC,
]);

export const NodeType = {
  IRAN: "IRAN",
  FOREIGN: "FOREIGN",
} as const;
export type NodeType = (typeof NodeType)[keyof typeof NodeType];
export const NodeTypeSchema = z.enum([NodeType.IRAN, NodeType.FOREIGN]);

export const TunnelStatus = {
  STOPPED: "stopped",
  STARTING: "starting",
  RUNNING: "running",
  DEGRADED: "degraded",
  ERROR: "error",
  STOPPING: "stopping",
} as const;
export type TunnelStatus = (typeof TunnelStatus)[keyof typeof TunnelStatus];
export const TunnelStatusSchema = z.enum([
  TunnelStatus.STOPPED,
  TunnelStatus.STARTING,
  TunnelStatus.RUNNING,
  TunnelStatus.DEGRADED,
  TunnelStatus.ERROR,
  TunnelStatus.STOPPING,
]);

export const NodeStatus = {
  OFFLINE: "offline",
  ONLINE: "online",
  UNKNOWN: "unknown",
} as const;
export type NodeStatus = (typeof NodeStatus)[keyof typeof NodeStatus];
export const NodeStatusSchema = z.enum([
  NodeStatus.OFFLINE,
  NodeStatus.ONLINE,
  NodeStatus.UNKNOWN,
]);

export const Role = {
  SUPER_ADMIN: "SUPER_ADMIN",
  ADMIN: "ADMIN",
  USER: "USER",
} as const;
export type Role = (typeof Role)[keyof typeof Role];
export const RoleSchema = z.enum([Role.SUPER_ADMIN, Role.ADMIN, Role.USER]);

export const NodeRole = {
  IRAN: "IRAN",
  FOREIGN: "FOREIGN",
  BOTH: "BOTH",
} as const;

// ---------------------------------------------------------------------------
// Backhaul (Musixal/Backhaul) tunnel
// ---------------------------------------------------------------------------

export const BackhaulTransport = {
  TCP: "tcp",
  WEBSOCKET: "websocket",
  QUIC: "quic",
} as const;
export type BackhaulTransport =
  (typeof BackhaulTransport)[keyof typeof BackhaulTransport];

export const BackhaulCongestion = {
  CUBIC: "cubic",
  NEW_RENO: "new_reno",
  BBR: "bbr",
} as const;
export type BackhaulCongestion =
  (typeof BackhaulCongestion)[keyof typeof BackhaulCongestion];

export const BackhaulConfigSchema = z.object({
  role: z.enum(["client", "server"]),
  transport: z.enum([
    BackhaulTransport.TCP,
    BackhaulTransport.WEBSOCKET,
    BackhaulTransport.QUIC,
  ]).default(BackhaulTransport.TCP),
  // server side: listen address+port; client side: target server address
  //
  // Both were bare `z.string()`. `listenAddress` is spliced into
  // `bind_addr = "<addr>:<port>"`, so an empty one produced `":3080"` -- and
  // backhaul does not reject that. Measured on the target OS with the pinned
  // binary: it binds, listens, and ACCEPTS a client connection, so the tunnel
  // reports itself running while the operator's intended address was never
  // honoured. Same failure shape as TASK-131 (GOST) and TASK-133 (SSH).
  listenAddress: hostLikeAddress.default("0.0.0.0"),
  listenPort: z.number().int().min(1).max(65535),
  // Falls back to loopback when omitted, which is a real address rather than a
  // half one, so it stays optional -- but when given it must be an address.
  remoteHost: hostLikeAddress.optional(),
  token: z.string().min(1),
  multiplexing: z.boolean().default(true),
  muxConcurrency: z.number().int().min(1).max(2048).default(64),
  heartbeat: z.number().int().min(1).max(600).default(40),
  channelSize: z.number().int().min(1).max(1e6).default(2048),
  bufferSize: z.number().int().min(1).max(1e6).default(65536),
  congestion: z
    .enum([
      BackhaulCongestion.CUBIC,
      BackhaulCongestion.NEW_RENO,
      BackhaulCongestion.BBR,
    ])
    .default(BackhaulCongestion.CUBIC),
  encryption: z.boolean().default(true),
  portMap: z
    .array(
      z.object({
        local: z.number().int().min(1).max(65535),
        remote: z.number().int().min(1).max(65535),
      }),
    )
    .default([]),
});
export type BackhaulConfig = z.infer<typeof BackhaulConfigSchema>;

// ---------------------------------------------------------------------------
// FRP (fatedier/frp) tunnel
// ---------------------------------------------------------------------------

export const FrpProtocol = {
  TCP: "tcp",
  UDP: "udp",
  HTTP: "http",
  HTTPS: "https",
  STCP: "stcp",
  XTCP: "xtcp",
  SUDP: "sudp",
} as const;
export type FrpProtocol = (typeof FrpProtocol)[keyof typeof FrpProtocol];

export const FrpProxySchema = z.object({
  name: z.string().regex(/^[a-zA-Z0-9._-]{1,64}$/),
  type: z.enum([
    FrpProtocol.TCP,
    FrpProtocol.UDP,
    FrpProtocol.HTTP,
    FrpProtocol.HTTPS,
    FrpProtocol.STCP,
    FrpProtocol.XTCP,
    FrpProtocol.SUDP,
  ]),
  localIP: z.string().default("127.0.0.1"),
  localPort: z.number().int().min(1).max(65535),
  remotePort: z.number().int().min(1).max(65535).optional(),
  customDomains: z.array(z.string()).optional(),
  transport: z
    .object({
      encryption: z.boolean().default(true),
      compression: z.boolean().default(true),
      bandwidthLimit: z.string().optional(),
    })
    .default({ encryption: true, compression: true }),
  // STCP/XTCP: visitors must share the secret and reference serverName
  secretKey: z.string().optional(),
  serverName: z.string().optional(),
  // STCP/XTCP/SUDP side: server (exposes) or visitor (consumes)
  role: z.enum(["server", "visitor"]).optional(),
  // TASK-132: `addr` and `port` were offered here, but frpc 0.70.1 -- the version
  // install.sh pins -- rejects both under `[proxies.plugin]` as unknown fields,
  // so a proxy configured with them could not start. They belong to frp's
  // per-plugin option structs (HTTPProxyPluginOptions and friends), which this
  // schema does not model. They are removed rather than left accepted-but-ignored
  // or silently defaulted to "" and 0.
  plugin: z
    .object({
      type: z.string().optional(),
    })
    .optional(),
});
export type FrpProxy = z.infer<typeof FrpProxySchema>;

export const FrpServerConfigSchema = z.object({
  role: z.literal("server"),
  bindPort: z.number().int().min(1).max(65535).default(7000),
  bindUdpPort: z.number().int().min(1).max(65535).optional(),
  token: z.string().min(1),
  dashboard: z
    .object({
      enabled: z.boolean().default(false),
      port: z.number().int().min(1).max(65535).optional(),
      user: z.string().optional(),
      password: z.string().optional(),
    })
    .default({ enabled: false }),
  allowPorts: z.array(z.string()).optional(),
});
export type FrpServerConfig = z.infer<typeof FrpServerConfigSchema>;

export const FrpClientConfigSchema = z.object({
  role: z.literal("client"),
  serverAddr: z.string().min(1),
  serverPort: z.number().int().min(1).max(65535).default(7000),
  token: z.string().min(1),
  proxies: z.array(FrpProxySchema).min(1),
});
export type FrpClientConfig = z.infer<typeof FrpClientConfigSchema>;

/**
 * A tunnel-level FRP config drives BOTH processes: the server runs on the
 * Foreign node, the client on the Iran node.
 */
export const FrpConfigSchema = z.object({
  bindPort: z.number().int().min(1).max(65535).default(7000),
  bindUdpPort: z.number().int().min(1).max(65535).optional(),
  token: z.string().min(1),
  dashboard: z
    .object({
      enabled: z.boolean().default(false),
      port: z.number().int().min(1).max(65535).optional(),
      user: z.string().optional(),
      password: z.string().optional(),
    })
    .default({ enabled: false }),
  proxies: z.array(FrpProxySchema).min(1),
  allowPorts: z.array(z.string()).optional(),
});
export type FrpConfig = z.infer<typeof FrpConfigSchema>;

// ---------------------------------------------------------------------------
// GOST (Go Simple Tunnel) / Paqet packet relay

// ---------------------------------------------------------------------------

export const GostProtocol = {
  TCP: "tcp",
  UDP: "udp",
} as const;
export type GostProtocol = (typeof GostProtocol)[keyof typeof GostProtocol];

export const GostConfigSchema = z.object({
  // bidirectional: true => run relay on both nodes, false => single hop
  bidirectional: z.boolean().default(false),
  direction: z.enum([NodeType.IRAN, NodeType.FOREIGN]),
  protocol: z
    .enum([GostProtocol.TCP, GostProtocol.UDP])
    .default(GostProtocol.TCP),
  listenPort: z.number().int().min(1).max(65535),
  remoteHost: z.string().optional(),
  remotePort: z.number().int().min(1).max(65535).optional(),
  // Relay target. The pair is REQUIRED and must be present together: both feed
  // `listenerTarget()` in config/gost.ts, which splices them into one
  // `proto://:listen/host:port` token, and gost does NOT reject a blank one.
  //
  // Left optional (as this was), a config with a cleared forwardHost and no
  // forwardPort validated cleanly, was stored, and produced `tcp://:9000/:`.
  // gost starts and LISTENS on that, accepts every connection, and refuses all
  // of them -- measured on the target OS:
  //
  //   forward.go:137: [tcp] 127.0.0.1:11514 -> 127.0.0.1:19099
  //               : dial tcp :0: connect: connection refused
  //
  // so the tunnel looked started while carrying nothing. REVERSE already holds
  // its equivalent pair required; GOST is held the same way.
  forwardHost: hostLikeAddress,
  forwardPort: z.number().int().min(1).max(65535),
  ttl: z.number().int().min(0).max(3600).default(60),
  bufferSize: z.number().int().min(1024).max(1048576).default(65536),
  udpDataBufferSize: z.number().int().min(1024).max(1048576).default(65536),
});
export type GostConfig = z.infer<typeof GostConfigSchema>;

// ---------------------------------------------------------------------------
// ICMP tunnel (pingtunnel)
// ---------------------------------------------------------------------------

export const IcmpEncryption = {
  NONE: "none",
  AES128: "aes128",
  AES256: "aes256",
  CHACHA20: "chacha20",
} as const;
export type IcmpEncryption =
  (typeof IcmpEncryption)[keyof typeof IcmpEncryption];

/**
 * pingtunnel's shared `key`. USAGE.md: "Numeric key / authentication code
 * (0 - 2147483647), must match client".
 *
 * Bounded to that exact range rather than left free: the value is written into a
 * JSON config as a NUMBER, so a value that does not parse would be read as zero
 * by pingtunnel, and an out-of-int32 value is rejected by the tool only after
 * the operator has already half-deployed to two nodes.
 */
const icmpPassword = z
  .string()
  .min(8, "password must be at least 8 characters")
  .max(128, "password must be at most 128 characters")
  .regex(
    /^[A-Za-z0-9!@#$%^&*()_+\-=\[\]{}|;':",.<>\\/?]+$/,
    "password must contain only printable ASCII, no whitespace or control characters",
  );

export const IcmpConfigSchema = z
  .object({
    // SOCKS5 mode: `-sock5 1`. Upstream enables TCP automatically and makes
    // `-t` optional, so the target pair is required only in the forward modes.
    sock5: z.boolean().default(false),
    // Upstream `-t`: destination as one "host:port" token. Omitted in SOCKS5 mode.
    targetHost: hostLikeAddress.optional(),
    targetPort: z.number().int().min(1).max(65535).optional(),
    // `-tcp 1` forwards TCP; omitting it forwards UDP.
    protocol: z.enum(["tcp", "udp"]).default("tcp"),
    // Local listen address for the client, e.g. ":1080" or "127.0.0.1:1080".
    // Emitted verbatim into `-l`, so it is bounded like a URL authority rather
    // than split into two fields that could disagree.
    listenAddr: z
      .string()
      .regex(
        /^(:|\[?[0-9A-Fa-f:.]+\]?:|[A-Za-z0-9_][A-Za-z0-9._-]*:)\d{1,5}$/,
        "listen must be :PORT, IP:PORT or HOST:PORT",
      )
      .default(":1080"),
    // Shared password. Used by pingtunnel v3 for mutual authentication and, when
    // `encrypt` is not "none", as the AEAD key material. Written into the 0600
    // config file only — never in argv.
    password: icmpPassword,
    // End-to-end payload encryption algorithm. Defaults to "chacha20"
    // (chacha20-poly1305 AEAD), upstream's v3 default. "none" disables
    // encryption; the password still authenticates both sides.
    encrypt: z.enum(["none", "chacha20", "aes256", "aes128"]).default("chacha20"),
    // Server-side concurrency ceiling; 0 upstream means unlimited.
    maxConn: z.number().int().min(0).max(100000).default(0),
    // Server-side ICMP listen address (`-icmp_l`), default upstream 0.0.0.0.
    icmpListen: z.string().min(1).max(64).default("0.0.0.0"),
    // Connection idle timeout in seconds (client `-timeout`).
    timeoutSecs: z.number().int().min(0).max(86400).default(60),
  })
  // The target pair must be present TOGETHER, and only SOCKS5 may omit it.
  //
  // GOST learned this the expensive way: a blank target produced
  // `tcp://:9000/:` which gost starts, listens on, accepts, and then refuses
  // every connection -- the tunnel reported running while carrying nothing.
  // A half-pair here would be worse, because upstream would forward to ":0" and
  // fail only per-connection. Refusing at the schema is the only place the
  // operator sees the error before deploying to two nodes.
  .superRefine((v, ctx) => {
    if (v.sock5) {
      // A target in SOCKS5 mode is contradictory: upstream ignores it, so
      // storing it would look configured while changing nothing.
      if (v.targetHost !== undefined || v.targetPort !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["targetHost"],
          message:
            "targetHost/targetPort must be omitted in SOCKS5 mode: pingtunnel ignores them",
        });
      }
      return;
    }
    if (v.targetHost === undefined || v.targetPort === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["targetHost"],
        message:
          "a forward target is required unless sock5 is enabled: set targetHost and targetPort",
      });
    }
  });
export type IcmpConfig = z.infer<typeof IcmpConfigSchema>;

// ---------------------------------------------------------------------------
// SSH tunnel
// ---------------------------------------------------------------------------

export const SshMode = {
  LOCAL: "local",
  REMOTE: "remote",
  DYNAMIC: "dynamic",
} as const;
export type SshMode = (typeof SshMode)[keyof typeof SshMode];

export const SshConfigSchema = z.object({
  mode: z.enum([SshMode.LOCAL, SshMode.REMOTE, SshMode.DYNAMIC]),
  // A leading "-" would be parsed by ssh as an OPTION, not a destination, and
  // a metacharacter would survive into the destination token. Both are refused
  // here; buildSshCommand re-checks so a caller that bypasses this schema is
  // still safe. See assertSafeSshDestination in tunnel-core/config/ssh.ts.
  host: z
    .string()
    .regex(/^[A-Za-z0-9_][A-Za-z0-9.:_-]{0,252}$/, "host must be a hostname or IP literal without shell characters"),
  port: z.number().int().min(1).max(65535).default(22),
  username: z
    .string()
    .regex(/^[A-Za-z0-9_][A-Za-z0-9._-]{0,31}$/, "username must be a plain POSIX user name, not an ssh option"),
  auth: z.enum(["key", "password"]).default("key"),
  // key path or PEM content (encrypted at rest by the panel)
  keyPath: z.string().optional(),
  key: z.string().optional(),
  password: z.string().optional(),
  // local forwarding: -L [bindAddr:]localPort:remoteHost:remotePort
  //
  // These five were bare `z.string().default(...)` while `host` and `username`
  // above were held to strict patterns for a stated reason: a leading "-" is
  // read by ssh as an OPTION and a delimiter inside one of these values lands in
  // a single `-L`/`-R` token. That reason applies to all of them equally, so
  // they are held to the same bare-address rule DIRECT and REVERSE use.
  //
  // Measured through buildSshCommand before this change:
  //   remoteHost "198.51.100.7:22@evil.example" ACCEPTED
  //     -> -L 127.0.0.1:8080:198.51.100.7:22@evil.example:80
  //   remoteHost "-oProxyCommand=id"           ACCEPTED
  //     -> -L 127.0.0.1:8080:-oProxyCommand=id:80
  //   remoteHost ""                           ACCEPTED
  //     -> -L 127.0.0.1:8080::80
  //
  // None of those is command injection: argv is passed as an array, so ssh
  // receives them as opaque data. But each is a corrupt forward that binds a
  // port and carries nothing -- the same "looks started, transports nothing"
  // shape TASK-131 found in GOST, and the reason these are no longer free text.
  localBindAddr: hostLikeAddress.default("127.0.0.1"),
  localPort: z.number().int().min(1).max(65535),
  remoteHost: hostLikeAddress.default("127.0.0.1"),
  remotePort: z.number().int().min(1).max(65535),
  // remote forwarding: -R [bindAddr:]remotePort:localHost:localPort
  remoteBindAddr: hostLikeAddress.default("0.0.0.0"),
  dynamicBindAddr: hostLikeAddress.default("127.0.0.1"),
  // Extra raw SSH argv. Fail closed: any non-empty value is rejected because
  // raw argv appended to the SSH command is an RCE vector (-o ProxyCommand=).
  // The panel UI always sends []. Defense-in-depth filtering also lives in
  // buildSshCommand (tunnel-core).
  extraArgs: z.array(z.string()).max(0).default([]),
  // Prefer the autossh wrapper for resilient reconnection (auto-restarts the
  // underlying ssh process when a connection drops). The engine falls back to
  // a plain `ssh` command when autossh is not installed on the target node.
  useAutossh: z.boolean().default(true),
  // autossh -M monitor port. 0 disables the built-in echo-port monitor and
  // relies solely on ssh ServerAliveInterval/CountMax (recommended).
  autosshMonitorPort: z.number().int().min(0).max(65535).default(0),
  // autossh poll interval (seconds) between connection health checks.
  autosshPoll: z.number().int().min(1).max(3600).default(60),
});
export type SshConfig = z.infer<typeof SshConfigSchema>;

// ---------------------------------------------------------------------------
// DIRECT tunnel: simplest possible forward on ONE node.
// Listens on listenPort and forwards to targetHost:targetPort (gost -L).
// Use when both ends are directly reachable (no NAT/censorship hop needed).
// ---------------------------------------------------------------------------

// A bare address as it may appear inside a gost URL: hostname, IPv4, or IPv6
// literal (unbracketed -- buildDirectCommand adds the brackets). `/ ? # @`,
// whitespace, control characters, a scheme, and a leading "-" are all refused,
// because each corrupts or hijacks the URL silently rather than failing loudly.
// See assertSafeDirectAddress in tunnel-core/config/direct.ts, which re-checks
// so a caller that bypasses this schema is still safe.

export const DirectConfigSchema = z.object({
  protocol: z.enum(["tcp", "udp"]).default("tcp"),
  bindAddr: hostLikeAddress.default("0.0.0.0"),
  listenPort: z.number().int().min(1).max(65535),
  targetHost: hostLikeAddress,
  targetPort: z.number().int().min(1).max(65535),
});
export type DirectConfig = z.infer<typeof DirectConfigSchema>;

// ---------------------------------------------------------------------------
// REVERSE tunnel: one-click NAT-friendly reverse forward (ssh -R under the
// hood, wrapped in autossh when available — same machinery as SSH tunnels).
// Runs ON the Iran node and dials out to the Foreign sshd, so Iran needs no
// inbound firewall rule; the Foreign side exposes listenPort to the world
// and traffic is carried back to forwardHost:forwardPort in Iran.
// TCP only: OpenSSH -R cannot forward UDP.
// ---------------------------------------------------------------------------

export const ReverseConfigSchema = z.object({
  protocol: z.literal("tcp").default("tcp"),
  listenPort: z.number().int().min(1).max(65535),
  // forwardHost and remoteBindAddr are both concatenated into the single
  // `-R bindAddr:listenPort:forwardHost:forwardPort` argument, so a "/", a
  // space or a leading "-" in either silently changes what that argument
  // means. Both are therefore held to the same bare-address rule DIRECT uses
  // (see hostLikeAddress): a hostname, IPv4 literal, or IPv6 literal.
  forwardHost: hostLikeAddress.default("127.0.0.1"),
  forwardPort: z.number().int().min(1).max(65535),
  // SSH hop to the Foreign side. Empty host falls back to the Foreign
  // node's address at deploy time (see reverseToSshConfig). The pattern is the
  // one SshConfigSchema uses: this config is mapped straight into an ssh
  // destination, and a leading "-" there is read by ssh as an OPTION.
  host: z
    .string()
    .default("")
    .refine((v) => v === "" || /^[A-Za-z0-9_][A-Za-z0-9.:_-]{0,252}$/.test(v), {
      message:
        "host must be empty, or a hostname/IP literal without shell characters or a leading '-'",
    }),
  port: z.number().int().min(1).max(65535).default(22),
  username: z
    .string()
    .regex(/^[A-Za-z0-9_][A-Za-z0-9._-]{0,31}$/, "username must be a plain POSIX user name, not an ssh option")
    .default("root"),
  auth: z.enum(["key", "password"]).default("key"),
  key: z.string().optional(),
  password: z.string().optional(),
  remoteBindAddr: hostLikeAddress.default("0.0.0.0"),
  extraArgs: z.array(z.string()).max(0).default([]),
  useAutossh: z.boolean().default(true),
  autosshMonitorPort: z.number().int().min(0).max(65535).default(0),
  autosshPoll: z.number().int().min(1).max(3600).default(60),
});
export type ReverseConfig = z.infer<typeof ReverseConfigSchema>;

// ---------------------------------------------------------------------------
// XRAY tunnel: runs xray-core locally with a minimal dokodemo-door inbound
// (listenPort) forwarding into a single outbound (VLESS/VMess/Trojan/
// Shadowsocks over TCP/WS/gRPC with optional TLS/Reality). Compatible with
// upstreams managed by X-UI / 3X-UI panels — paste the inbound credentials
// from 3X-UI into the wizard and the panel generates the xray JSON.
// ---------------------------------------------------------------------------

export const XrayProtocol = {
  VLESS: "vless",
  VMESS: "vmess",
  TROJAN: "trojan",
  SHADOWSOCKS: "shadowsocks",
} as const;
export type XrayProtocol = (typeof XrayProtocol)[keyof typeof XrayProtocol];

/**
 * The Xray credential: a UUID for VLESS/VMess, and the password for
 * Trojan/Shadowsocks.
 *
 * Validation exists because this value is written verbatim to a config file
 * that holds it in the clear, and because a control character in it produces a
 * JSON document that is technically valid but that xray cannot use. Bounded
 * at 128 so a paste of the wrong thing is refused at the API rather than
 * becoming a credential-shaped blob on disk.
 */
const xrayCredential = z
  .string()
  .min(1, "credential must not be empty")
  .max(128, "credential must be at most 128 characters")
  .refine((v) => v.trim() === v, "credential must not have leading or trailing whitespace")
  .refine(
    (v) => !/[\s\u0000-\u001f\u007f]/.test(v),
    "credential must not contain whitespace or control characters",
  )
  // An X25519 public key (Reality) is base64url; a UUID is hex-dashed; a
  // Shadowsocks/Trojan password is printable ASCII. Rejecting everything else
  // is what stops "your-uuid-here" being stored as if it were a credential.
  .refine(
    (v) => /^[A-Za-z0-9+/_=-]{8,128}$/.test(v),
    "credential must be a UUID, an X25519 public key, or a password of printable characters (no spaces)",
  );

/** A Reality outbound cannot work without the server's public key. */
const xrayPublicKey = z
  .string()
  .min(40, "Reality publicKey must be a base64url X25519 key")
  .max(64, "Reality publicKey must be at most 64 characters")
  .refine((v) => /^[A-Za-z0-9_-]+={0,2}$/.test(v), "Reality publicKey must be base64url");

export const XrayConfigSchema = z
  .object({
    listenPort: z.number().int().min(1).max(65535),
    protocol: z.enum(["vless", "vmess", "trojan", "shadowsocks"]).default("vless"),
    // hostLikeAddress, not a bare string: `address` reaches xray's outbound
    // verbatim, and a leading "-" or an embedded "/" changes what it means.
    address: hostLikeAddress,
    port: z.number().int().min(1).max(65535),
    uuid: xrayCredential,
    network: z.enum(["tcp", "ws", "grpc"]).default("tcp"),
    security: z.enum(["none", "tls", "reality"]).default("none"),
    sni: z.string().optional(),
    path: z.string().optional(),
    flow: z.string().optional(),
    publicKey: xrayPublicKey.optional(),
    shortId: z.string().max(16, "Reality shortId must be at most 16 hex characters").optional(),
    fingerprint: z.string().max(16).optional(),
  })
  .refine((v) => v.security !== "reality" || !!v.publicKey, {
    message: "Reality requires the server's publicKey (Reality Security > Public key in 3X-UI)",
    path: ["publicKey"],
  });
export type XrayConfig = z.infer<typeof XrayConfigSchema>;

// ---------------------------------------------------------------------------
// XUI tunnel: metadata-only integration with an X-UI / 3X-UI panel.
// No binary runs on our nodes; the panel stores the 3X-UI credentials and
// inbound id, verifies reachability via its HTTP API (see /api/xui/*), and
// reports status from the last successful sync. This keeps low-memory VPSes
// free of extra processes.
// ---------------------------------------------------------------------------

export const XuiConfigSchema = z.object({
  /**
   * The 3X-UI panel base URL.
   *
   * This field is deliberately NOT restricted to public addresses: 3X-UI
   * panels usually run on the operator's own VPS, often on a private or
   * tailnet address, and `/api/xui/test` intentionally omits the SSRF
   * private-IP block for that reason. The exception is bounded by this
   * endpoint alone -- `/api/tools` keeps its guard.
   *
   * What IS enforced here, because neither is needed for a private panel and
   * both are dangerous:
   *  - http/https only. `file:`, `gopher:`, `data:` and `javascript:` are
   *    accepted by a bare `z.string().url()` and would let the panel URL
   *    become a local-file read or an injected scheme.
   *  - no credentials in the URL. `https://user:pass@host` puts a secret into a
   *    value that is logged, stored and shown in the UI, and it also defeats
   *    the "credentials only in the intended field" rule.
   */
  panelUrl: z
    .string()
    .url("panelUrl must be a valid URL")
    .max(256)
    .refine((v) => /^https?:\/\//i.test(v), {
      message: "panelUrl must start with http:// or https://",
    })
    .refine((v) => {
      try {
        const u = new URL(v);
        return !u.username && !u.password;
      } catch {
        return false;
      }
    }, { message: "Put the panel credentials in the username/password fields, not in the URL" }),
  username: z.string().min(1),
  password: z.string().min(1),
  inboundId: z.number().int().min(1).optional(),
  remark: z.string().max(120).optional(),
  syncInterval: z.number().int().min(30).max(3600).default(300),
  listenPort: z.number().int().min(1).max(65535).optional(),
});
export type XuiConfig = z.infer<typeof XuiConfigSchema>;

// ---------------------------------------------------------------------------
// RATHOLE tunnel: Rust reverse proxy. One tunnel config drives BOTH processes:
// the Foreign server (which exposes services to the internet) and the Iran
// client (which dials the server and forwards to the local service). The
// per-service token authenticates each service; it is written into the 0600
// TOML file only, never into argv, a unit or a log.
// ---------------------------------------------------------------------------

// One "host:port" token for the client side, exactly like pingtunnel's
// `listenAddr`: rathole takes `local_addr` as a single string, so splitting it
// into two panel fields would let them disagree and silently change what the
// tunnel forwards to.
const ratholeLocalAddr = z
  .string()
  .regex(
    /^(:|\[?[0-9A-Fa-f:.]+\]?:|[A-Za-z0-9_][A-Za-z0-9._-]*:)\d{1,5}$/,
    "local address must be :PORT, IP:PORT or HOST:PORT",
  );

export const RatholeServiceSchema = z.object({
  // The service name becomes a TOML key and part of the systemd unit suffix;
  // anything else (space, slash, dash-leading) changes meaning downstream.
  name: z.string().regex(/^[a-zA-Z0-9._-]{1,64}$/, "service name must be 1-64 characters of letters, digits, dot, dash or underscore"),
  // Address the Foreign server listens on for this service (exposure side).
  bindAddr: hostLikeAddress.default("0.0.0.0"),
  bindPort: z.number().int().min(1).max(65535),
  // What the Iran client forwards to, one token: "127.0.0.1:8000".
  localAddr: ratholeLocalAddr,
  // Per-service token. Printable ASCII only: it is emitted into a TOML string,
  // so a quote or a control character changes what rathole parses.
  token: z.string().min(1).max(256).regex(/^[\x20-\x7e]+$/, "token must be printable ASCII characters only"),
});
export type RatholeService = z.infer<typeof RatholeServiceSchema>;

export const RatholeConfigSchema = z
  .object({
    // Address the Foreign control channel listens on; the client dials this.
    serverBindAddr: hostLikeAddress.default("0.0.0.0"),
    // Control port. Must match server.bind_addr and client.remote_addr.
    bindPort: z.number().int().min(1).max(65535),
    services: z.array(RatholeServiceSchema).min(1).max(32),
    // Upstream default is TCP_NODELAY on (lower latency, slightly less
    // bandwidth). Exposed so a bandwidth-bound operator can turn it off.
    nodelay: z.boolean().default(true),
    // "noise" = rathole's built-in Noise (NK) transport: the control and
    // service streams are encrypted. "tcp" = plaintext. There is no third
    // option: rathole's transport types are exactly tcp, tls, noise, and
    // offering "notls" (which is not one of them) would have written a
    // config rathole rejects outright. Default is noise, because a token
    // alone does not encrypt the stream.
    transport: z.enum(["noise", "tcp"]).default("noise"),
    // Noise in the NK pattern needs exactly one key pair: the server keeps
    // local_private_key and every client gets the matching remote_public_key
    // (derived at deploy time, see engine planRathole). A key that is not a
    // base64-encoded 32-byte X25519 scalar is refused here rather than being
    // rejected by rathole after the operator has deployed to two nodes.
    noise: z
      .object({
        localPrivateKey: z.string().regex(
          /^[A-Za-z0-9+/]{43}=$/,
          "noise.localPrivateKey must be a base64-encoded 32-byte X25519 private key (generate: rathole --genkey)",
        ),
      })
      .optional(),
  })
  // Service names are used as TOML keys and in unit suffixes; duplicates would
  // make one service overwrite the other on the server side.
  .superRefine((v, ctx) => {
    if (new Set(v.services.map((s) => s.name)).size !== v.services.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "service names must be unique", path: ["services"] });
    }
    // A noise config without a key, or a tcp config holding one, is a config
    // the operator cannot reason about: the first fails at deploy time
    // ("missing field transport.noise"), the second carries a secret that
    // nothing on either node uses. Both are refused here.
    if (v.transport === "noise" && !v.noise?.localPrivateKey) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'transport "noise" requires noise.localPrivateKey', path: ["noise", "localPrivateKey"] });
    }
    if (v.transport === "tcp" && v.noise) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'transport "tcp" is plaintext: remove noise.localPrivateKey', path: ["noise"] });
    }
  });
export type RatholeConfig = z.infer<typeof RatholeConfigSchema>;

// ---------------------------------------------------------------------------
// HYSTERIA2 tunnel: apernet/hysteria, QUIC/HTTP-3 proxy with Brutal congestion
// control. One binary runs both modes: `hysteria server -c <yaml>` on the
// Foreign node, `hysteria client -c <yaml>` on the Iran node. The client
// config carries the auth password and obfs password, so it is a secret
// material: written only into the 0600 file, never into argv/units/logs.
// Auth and obfs live in ONE place per side (server half is the single source);
// the engine copies them into the client YAML so no hand-matched pair can
// silently disagree.
// ---------------------------------------------------------------------------

/** Absolute path on the Foreign node: a cert pair the operator supplies. */
const foreignPath = z
  .string()
  .min(1)
  .max(255)
  .regex(/^[A-Za-z0-9._/\\-]+$/, "path must contain only filename characters")
  .refine((p) => !p.includes(".."), "path must not contain ..");

/** Password for hysteria `auth.type: password` or the obfs type selector. */
const hysteriaPassword = z
  .string()
  .min(8)
  .max(128)
  .regex(/^[\x20-\x7e]+$/, "password must be printable ASCII characters only");

export const Hysteria2ConfigSchema = z
  .object({
    server: z.object({
      // Foreign listener; upstream default is :443 (HTTP/3's port).
      bindAddr: hostLikeAddress.default("0.0.0.0"),
      listenPort: z.number().int().min(1).max(65535).default(443),
      // TLS cert/key paths on the Foreign node. Hysteria supports ACME too,
      // but a panel cannot magic domain ownership; operator-supplied paths
      // are the one path that always works.
      certPath: foreignPath,
      keyPath: foreignPath,
      auth: z.object({ password: hysteriaPassword }),
      // Salamander obfuscation: scrambles QUIC into noise on networks that
      // block UDP/QUIC specifically. Omitted = plain QUIC.
      obfs: z
        .object({
          type: z.literal("salamander"),
          password: hysteriaPassword,
        })
        .optional(),
      // 0 = no limit (upstream treats 0 as unlimited in that direction).
      bandwidth: z
        .object({
          upMbps: z.number().int().min(0).max(100000),
          downMbps: z.number().int().min(0).max(100000),
        })
        .optional(),
      // Server-side masquerade so a probe sees a real site instead of a
      // closed UDP port. `file` serves a local file, `proxy` forwards to a URL.
      masquerade: z
        .union([
          z.object({ type: z.literal("file"), file: foreignPath }),
          z.object({
            type: z.literal("proxy"),
            url: z
              .string()
              .regex(/^https?:\/\//, "proxy url must be http(s)")
              .max(2048),
          }),
        ])
        .optional(),
      // Ignore client bandwidth hints (server always uses its own congestion
      // controller). Default false = let the client drive Brutal.
      ignoreClientBandwidth: z.boolean().default(false),
      speedTest: z.boolean().default(false),
    }),
    client: z.object({
      // Foreign endpoint the Iran node dials.
      serverAddr: hostLikeAddress,
      serverPort: z.number().int().min(1).max(65535).default(443),
      // SNI sent for TLS; omitted = connect-address verification.
      sni: z.string().min(1).max(255).optional(),
      // Self-signed/skipped verification escape hatch, default off.
      insecure: z.boolean().default(false),
      // Iran-side listener that forwards through the tunnel to a destination
      // the Foreign node can reach: "listen local port -> remote host:port".
      localPort: z.number().int().min(1).max(65535),
      remoteAddr: ratholeLocalAddr,
    }),
  });
export type Hysteria2Config = z.infer<typeof Hysteria2ConfigSchema>;

// ---------------------------------------------------------------------------
// TUIC tunnel: tuic-protocol/tuic protocol v5 (canonical 1.0.0, 2023-06-08).
// TWO binaries: `tuic-server -c <file>` on Foreign, `tuic-client -c <file>` on
// Iran. 1.0.0 broke v4 configs: only `-c <path>` remains (CLI config input was
// dropped), so the 0600 JSON file is the only transport for credentials.
// Parser is `serde_json::from_reader` with `#[serde(deny_unknown_fields)]`
// (verified in tuic-server/src/config.rs at the tag): the config is STRICT JSON
// — no `//` comments and no extra keys, even though the tag README shows them.
// users is `HashMap<Uuid, String>` (UUID -> password bytes); the panel manages
// exactly ONE pair per tunnel.
// ---------------------------------------------------------------------------

/** tuic congestion controller: cubic | new_reno | bbr (upstream v5 set). */
export const TuicCongestionControl = {
  CUBIC: "cubic",
  NEW_RENO: "new_reno",
  BBR: "bbr",
} as const;
export type TuicCongestionControl = (typeof TuicCongestionControl)[keyof typeof TuicCongestionControl];

export const TuicUdpRelayMode = {
  NATIVE: "native",
  QUIC: "quic",
} as const;
export type TuicUdpRelayMode = (typeof TuicUdpRelayMode)[keyof typeof TuicUdpRelayMode];

/** tuic-server / tuic-client log levels (v5 added "trace"). */
export const TuicLogLevel = {
  OFF: "off",
  ERROR: "error",
  WARN: "warn",
  INFO: "info",
  DEBUG: "debug",
  TRACE: "trace",
} as const;
export type TuicLogLevel = (typeof TuicLogLevel)[keyof typeof TuicLogLevel];

/** RFC 4122 UUID: the tuic users-map key identifies the client. */
const tuicUuid = z
  .string()
  .regex(
    /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/,
    "must be an RFC 4122 UUID (the tuic users-map key)",
  );

/** tuic passwords: upstream puts them in a TOML string, printable ASCII only. */
const tuicPassword = z
  .string()
  .min(8)
  .max(128)
  .regex(/^[\x20-\x7e]+$/, "password must be printable ASCII characters only");

/** Duration strings the tuic crates parse (e.g. "3s", "10s", "500ms", "1m"). */
const tuicDuration = z
  .string()
  .regex(/^\d+(ms|s|m|h)$/, "duration must look like 3s / 500ms / 1m / 1h");

export const TuicConfigSchema = z
  .object({
    server: z.object({
      // Foreign listener; upstream default is [::]:443 (HTTP/3's port).
      bindAddr: hostLikeAddress.default("0.0.0.0"),
      listenPort: z.number().int().min(1).max(65535).default(443),
      // TLS cert/key paths on the Foreign node (operator-supplied).
      certPath: foreignPath,
      keyPath: foreignPath,
      // The single user pair: UUID identifies the client, password authenticates.
      uuid: tuicUuid,
      password: tuicPassword,
      // Congestion control + ALPN are shared server/client keys; the panel
      // writes them into both halves so one negotiation can't disagree.
      congestionControl: z.enum(Object.values(TuicCongestionControl)).default("cubic"),
      alpn: z
        .array(z.string().min(1).max(64))
        .optional(),
      // Dual-stack listener (IPv4+IPv6), upstream default true.
      dualStack: z.boolean().default(true),
      // Separate UDP sockets for relaying IPv6, upstream default true.
      udpRelayIpv6: z.boolean().default(true),
      // 0-RTT QUIC resumption: known replay-attack vector, keep off by default.
      zeroRttHandshake: z.boolean().default(false),
      authTimeout: tuicDuration.default("3s"),
      taskNegotiationTimeout: tuicDuration.default("3s"),
      maxIdleTime: tuicDuration.default("10s"),
      // Max UDP packet size from outbound sockets, upstream default 1500.
      maxExternalPacketSize: z.number().int().min(1200).max(65535).default(1500),
      // QUIC flow-control windows; upstream defaults 8MiB*2 / 8MiB.
      sendWindow: z.number().int().min(1).max(2 ** 31 - 1).default(16777216),
      receiveWindow: z.number().int().min(1).max(2 ** 31 - 1).default(8388608),
      logLevel: z.enum(Object.values(TuicLogLevel)).default("warn"),
    }),
    client: z.object({
      // Foreign endpoint the Iran node dials (raw SOCK server entry).
      serverAddr: hostLikeAddress,
      serverPort: z.number().int().min(1).max(65535).default(443),
      uuid: tuicUuid,
      password: tuicPassword,
      // Iran-side SOCKS5 listener for apps pointed at 127.0.0.1:<port>.
      localPort: z.number().int().min(1).max(65535).default(1080),
      // UDP relay: native = spoof-able fast path, quic = lossless via streams.
      udpRelayMode: z.enum(Object.values(TuicUdpRelayMode)).default("native"),
      // TLS verification: operator supplies cert paths on Foreign; disabling
      // native certs makes a self-signed pair usable (hysteria's `insecure`).
      certificates: z.array(foreignPath).optional(),
      disableNativeCerts: z.boolean().default(false),
      timeout: tuicDuration.default("8s"),
      heartbeat: tuicDuration.default("3s"),
      logLevel: z.enum(Object.values(TuicLogLevel)).default("warn"),
    }),
  })
  .superRefine((v, ctx) => {
    // The two halves must carry one user pair: a mismatch means the client can
    // authenticate but the panel's stored server half drifted — fail at write.
    if (v.client.uuid !== v.server.uuid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "client.uuid must match server.uuid (single tuic user pair)",
        path: ["client", "uuid"],
      });
    }
    if (v.client.password !== v.server.password) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "client.password must match server.password (single tuic user pair)",
        path: ["client", "password"],
      });
    }
    if (v.client.serverPort !== v.server.listenPort) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "client.serverPort must match server.listenPort (client dials the server listener)",
        path: ["client", "serverPort"],
      });
    }
  });
export type TuicConfig = z.infer<typeof TuicConfigSchema>;

// ---------------------------------------------------------------------------
// Bidirectional port forwarding rules
// ---------------------------------------------------------------------------

export const PortForwardDirection = {
  IRAN_TO_FOREIGN: "IRAN_TO_FOREIGN",
  FOREIGN_TO_IRAN: "FOREIGN_TO_IRAN",
} as const;
export type PortForwardDirection =
  (typeof PortForwardDirection)[keyof typeof PortForwardDirection];

export const PortForwardProtocol = {
  TCP: "tcp",
  UDP: "udp",
} as const;
export type PortForwardProtocol =
  (typeof PortForwardProtocol)[keyof typeof PortForwardProtocol];

export const PortForwardRuleSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().min(1).max(80),
  direction: z.enum([
    PortForwardDirection.IRAN_TO_FOREIGN,
    PortForwardDirection.FOREIGN_TO_IRAN,
  ]),
  protocol: z.enum([PortForwardProtocol.TCP, PortForwardProtocol.UDP]),
  sourcePort: z.number().int().min(1).max(65535),
  destHost: z.string().min(1),
  destPort: z.number().int().min(1).max(65535),
  enabled: z.boolean().default(true),
});
export type PortForwardRule = z.infer<typeof PortForwardRuleSchema>;

// ---------------------------------------------------------------------------
// Tunnel envelope
// ---------------------------------------------------------------------------

export const TunnelConfigSchema = z.discriminatedUnion("method", [
  z.object({
    method: z.literal(TunnelMethod.BACKHAUL),
    backhaul: BackhaulConfigSchema,
  }),
  z.object({
    method: z.literal(TunnelMethod.FRP),
    frp: FrpConfigSchema,
  }),
  z.object({
    method: z.literal(TunnelMethod.GOST),
    gost: GostConfigSchema,
  }),
  z.object({
    method: z.literal(TunnelMethod.ICMP),
    icmp: IcmpConfigSchema,
  }),
  z.object({
    method: z.literal(TunnelMethod.SSH),
    ssh: SshConfigSchema,
  }),
  z.object({
    method: z.literal(TunnelMethod.PORT_FORWARD),
    portForwards: z.array(PortForwardRuleSchema).min(1),
  }),
  z.object({
    method: z.literal(TunnelMethod.DIRECT),
    direct: DirectConfigSchema,
  }),
  z.object({
    method: z.literal(TunnelMethod.REVERSE),
    reverse: ReverseConfigSchema,
  }),
  z.object({
    method: z.literal(TunnelMethod.XRAY),
    xray: XrayConfigSchema,
  }),
  z.object({
    method: z.literal(TunnelMethod.XUI),
    xui: XuiConfigSchema,
  }),
  z.object({
    method: z.literal(TunnelMethod.RATHOLE),
    rathole: RatholeConfigSchema,
  }),
  z.object({
    method: z.literal(TunnelMethod.HYSTERIA2),
    hysteria2: Hysteria2ConfigSchema,
  }),
  z.object({
    method: z.literal(TunnelMethod.TUIC),
    tuic: TuicConfigSchema,
  }),
]);
export type TunnelConfig = z.infer<typeof TunnelConfigSchema>;

// ---------------------------------------------------------------------------
// Node model
// ---------------------------------------------------------------------------

export const NodeConfigSchema = z.object({
  name: z.string().min(1).max(80),
  type: NodeTypeSchema,
  // host and username are spliced into the ssh destination token
  // `${username}@${host}` by BOTH the node test route
  // (app/api/nodes/[id]/test/route.ts) and RemoteRunner.baseArgs
  // (tunnel-core/src/runner.ts). ssh parses ANY leading-dash argv token as an
  // OPTION before it looks for a destination, so a username of
  // `-oProxyCommand=<cmd>` executed that command on the panel host. Verified by
  // execution, not by reading. Same rules and rationale as SshConfigSchema.
  host: z
    .string()
    .regex(/^[A-Za-z0-9_][A-Za-z0-9.:_-]{0,252}$/, "host must be a hostname or IP literal without shell characters"),
  port: z.number().int().min(1).max(65535).default(22),
  username: z
    .string()
    .regex(/^[A-Za-z0-9_][A-Za-z0-9._-]{0,31}$/, "username must be a plain POSIX user name, not an ssh option"),
  authMethod: z.enum(["key", "password"]).default("key"),
  key: z.string().optional(),
  password: z.string().optional(),
  apiToken: z.string().optional(),
});
export type NodeConfig = z.infer<typeof NodeConfigSchema>;

// ---------------------------------------------------------------------------
// Health / stats / events
// ---------------------------------------------------------------------------

export const TrafficSnapshotSchema = z.object({
  bytesIn: z.number().nonnegative(),
  bytesOut: z.number().nonnegative(),
  speedInBps: z.number().nonnegative(),
  speedOutBps: z.number().nonnegative(),
  uptimeMs: z.number().nonnegative(),
  status: TunnelStatusSchema,
});
export type TrafficSnapshot = z.infer<typeof TrafficSnapshotSchema>;

export const TunnelEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("status"), status: TunnelStatusSchema }),
  z.object({
    type: z.literal("traffic"),
    snapshot: TrafficSnapshotSchema,
  }),
  z.object({ type: z.literal("log"), stream: z.enum(["stdout", "stderr"]), line: z.string() }),
  z.object({ type: z.literal("deleted") }),
]);
export type TunnelEvent = z.infer<typeof TunnelEventSchema>;
