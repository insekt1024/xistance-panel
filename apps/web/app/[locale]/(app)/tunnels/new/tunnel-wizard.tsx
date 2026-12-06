"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/routing";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Loader2,
  Plus,
  Trash2,
  Wand2,
} from "lucide-react";
import { apiFetch } from "@/lib/client";
import type { TunnelConfig, TunnelMethod } from "@xistance/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export interface WizardNode {
  id: string;
  name: string;
  type: "IRAN" | "FOREIGN";
  host: string;
}

const METHODS: TunnelMethod[] = ["BACKHAUL", "FRP", "GOST", "ICMP", "SSH", "PORT_FORWARD", "RATHOLE", "DIRECT", "REVERSE", "XRAY", "HYSTERIA2", "XUI", "TUIC"];
// One :PORT, IP:PORT or HOST:PORT token, mirroring RatholeServiceSchema.
const RATHOLE_LOCAL_ADDR = /^(:|\[?[0-9A-Fa-f:.]+\]?:|[A-Za-z0-9_][A-Za-z0-9._-]*:)\d{1,5}$/;
// tuic users-map key is an RFC 4122 UUID; printable ASCII for its password.
const TUIC_UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const TUIC_PASSWORD = /^[\x20-\x7e]+$/;

function randomToken(): string {
  return [...crypto.getRandomValues(new Uint8Array(18))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground/70">{hint}</p> : null}
    </div>
  );
}

const STEPS = ["step1", "step2", "step3", "step4"] as const;

export function TunnelWizard({ nodes }: { nodes: WizardNode[] }) {
  const t = useTranslations("wizard");
  const tMethods = useTranslations("methods");
  const tCommon = useTranslations("common");
  const router = useRouter();

  const [step, setStep] = React.useState(0);
  const [deploying, setDeploying] = React.useState(false);
  const [name, setName] = React.useState("");
  const [method, setMethod] = React.useState<TunnelMethod | null>(null);
  const [clientNodeId, setClientNodeId] = React.useState("");
  const [serverNodeId, setServerNodeId] = React.useState("");

  // Backhaul
  const [bh, setBh] = React.useState({
    transport: "tcp",
    listenPort: 5080,
    remoteHost: "",
    token: randomToken(),
    encryption: true,
    multiplexing: true,
    congestion: "cubic",
    portMap: [{ local: 80, remote: 8080 }],
  });
  // FRP
  const [frp, setFrp] = React.useState({
    bindPort: 7000,
    token: randomToken(),
    dashboard: { enabled: false, port: 17500, user: "admin", password: "" },
    proxies: [{ name: "web", type: "tcp", localPort: 80, remotePort: 8080 }],
  });
  // GOST / Paqet
  const [gost, setGost] = React.useState({
    bidirectional: false,
    direction: "IRAN",
    protocol: "tcp",
    listenPort: 8080,
    forwardHost: "",
    forwardPort: 80,
    remotePort: 5080,
  });
  // ICMP (pingtunnel)
  const [icmp, setIcmp] = React.useState({
    sock5: false,
    protocol: "tcp",
    listenAddr: ":1080",
    targetHost: "",
    targetPort: 80,
    password: "",
    encrypt: "chacha20",
  });
  // SSH
  const [ssh, setSsh] = React.useState({
    mode: "local",
    host: "",
    port: 22,
    username: "root",
    auth: "key",
    key: "",
    password: "",
    localPort: 8080,
    remoteHost: "127.0.0.1",
    remotePort: 80,
    useAutossh: true,
  });
  // DIRECT (single-node forward)
  const [direct, setDirect] = React.useState({
    protocol: "tcp",
    listenPort: 8080,
    targetHost: "",
    targetPort: 80,
  });
  // REVERSE (Iran dials out over ssh -R, Foreign exposes)
  const [reverse, setReverse] = React.useState({
    listenPort: 8080,
    forwardHost: "127.0.0.1",
    forwardPort: 80,
    sshHost: "",
    sshPort: 22,
    username: "root",
    auth: "key",
    key: "",
    password: "",
    useAutossh: true,
  });
  // XRAY (xray-core outbound, 3X-UI compatible)
  const [xray, setXray] = React.useState({
    listenPort: 10808,
    protocol: "vless",
    address: "",
    port: 443,
    uuid: "",
    network: "tcp",
    security: "none",
    sni: "",
    path: "",
  });
  // XUI (X-UI / 3X-UI panel integration, no binary)
  const [xui, setXui] = React.useState({
    panelUrl: "",
    username: "",
    password: "",
    inboundId: "",
    remark: "",
  });
  // HYSTERIA2 (hysteria server/client -c yaml)
  const [hysteria2, setHysteria2] = React.useState({
    password: randomToken().slice(0, 24),
    listenPort: 443,
    certPath: "",
    keyPath: "",
    obfsEnabled: false,
    obfsPassword: "",
    clientLocalPort: 10808,
    remoteAddr: "127.0.0.1:22",
    insecure: false,
    bandwidthUp: 0,
    bandwidthDown: 0,
  });
  // TUIC (tuic-server / tuic-client -c <json>)
  const [tuic, setTuic] = React.useState({
    uuid: crypto.randomUUID(),
    password: randomToken().slice(0, 24),
    listenPort: 443,
    certPath: "",
    keyPath: "",
    clientLocalPort: 1080,
  });
  const [xuiCheck, setXuiCheck] = React.useState<null | { reachable: boolean; loginPath: string | null }>(null);
  const [xuiChecking, setXuiChecking] = React.useState(false);
  // RATHOLE
  const [rathole, setRathole] = React.useState({
    serverBindAddr: "0.0.0.0",
    bindPort: 2333,
    nodelay: true,
    transport: "tcp",
    noiseKey: "",
    services: [
      {
        name: "ssh",
        bindAddr: "0.0.0.0",
        bindPort: 5202,
        localAddr: "127.0.0.1:22",
        token: randomToken(),
      },
    ],
  });
  // Port forward rules
  const [rules, setRules] = React.useState([
    {
      name: "web",
      direction: "IRAN_TO_FOREIGN",
      protocol: "tcp",
      sourcePort: 8080,
      destHost: "",
      destPort: 80,
      enabled: true,
    },
  ]);

  const iranNodes = nodes.filter((n) => n.type === "IRAN");
  const foreignNodes = nodes.filter((n) => n.type === "FOREIGN");
  // DIRECT/XRAY run a single process and XUI is metadata-only: one node is
  // enough, so the picker fills both slots with it (the API accepts a
  // repeated node id for exactly these methods).
  const isSingleNode = method === "DIRECT" || method === "XRAY" || method === "XUI";

  function setSingleNode(id: string) {
    setClientNodeId(id);
    setServerNodeId(id);
  }

  function buildConfig(): TunnelConfig | null {
    // Foreign host this tunnel dials, when one is selected.
    const foreignHost = nodes.find((n) => n.id === serverNodeId)?.host ?? "";
    switch (method) {
      case "BACKHAUL":
        return {
          method: "BACKHAUL",
          backhaul: {
            role: "client",
            transport: bh.transport as "tcp" | "websocket" | "quic",
            listenAddress: "0.0.0.0",
            listenPort: bh.listenPort,
            remoteHost: bh.remoteHost,
            token: bh.token,
            encryption: bh.encryption,
            multiplexing: bh.multiplexing,
            congestion: bh.congestion as "cubic" | "new_reno" | "bbr",
            muxConcurrency: 64,
            heartbeat: 40,
            channelSize: 2048,
            bufferSize: 65536,
            portMap: bh.portMap,
          },
        };
      case "FRP":
        return {
          method: "FRP",
          frp: {
            bindPort: frp.bindPort,
            token: frp.token,
            dashboard: frp.dashboard,
            proxies: frp.proxies.map((p) => ({
              name: p.name,
              type: p.type as "tcp" | "udp" | "http" | "https" | "stcp" | "xtcp" | "sudp",
              localIP: "127.0.0.1",
              localPort: p.localPort,
              remotePort: p.remotePort,
              transport: { encryption: true, compression: true },
            })),
          },
        };
      case "GOST":
        return {
          method: "GOST",
          gost: {
            bidirectional: gost.bidirectional,
            direction: gost.direction as "IRAN" | "FOREIGN",
            protocol: gost.protocol as "tcp" | "udp",
            listenPort: gost.listenPort,
            forwardHost: gost.forwardHost,
            forwardPort: gost.forwardPort,
            remotePort: gost.remotePort,
            bufferSize: 65536,
            ttl: 60,
            udpDataBufferSize: 65536,
          },
        };
      case "ICMP":
        return {
          method: "ICMP",
          icmp: {
            sock5: icmp.sock5,
            protocol: icmp.protocol as "tcp" | "udp",
            listenAddr: icmp.listenAddr,
            // SOCKS5 mode must NOT carry a target: the schema refuses one
            // because pingtunnel ignores it, and sending it anyway would make
            // the wizard's own validation reject a config it just built.
            ...(icmp.sock5
              ? {}
              : { targetHost: icmp.targetHost, targetPort: icmp.targetPort }),
            password: icmp.password,
            encrypt: icmp.encrypt as "none" | "chacha20" | "aes256" | "aes128",
            maxConn: 0,
            icmpListen: "0.0.0.0",
            timeoutSecs: 60,
          },
        };
      case "SSH":
        return {
          method: "SSH",
          ssh: {
            mode: ssh.mode as "local" | "remote" | "dynamic",
            host: ssh.host,
            port: ssh.port,
            username: ssh.username,
            auth: ssh.auth as "key" | "password",
            key: ssh.auth === "key" ? ssh.key : undefined,
            password: ssh.auth === "password" ? ssh.password : undefined,
            localPort: ssh.localPort,
            remoteHost: ssh.remoteHost,
            remotePort: ssh.remotePort,
            localBindAddr: "127.0.0.1",
            remoteBindAddr: "0.0.0.0",
            dynamicBindAddr: "127.0.0.1",
            extraArgs: [],
            useAutossh: ssh.useAutossh,
            // 0 = rely on ssh's own ServerAlive keepalive rather than
            // autossh's echo-port monitor, which needs two spare ports.
            autosshMonitorPort: 0,
            autosshPoll: 60,
          },
        };
      case "PORT_FORWARD":
        return {
          method: "PORT_FORWARD",
          portForwards: rules.map((r) => ({
            name: r.name,
            direction: r.direction as "IRAN_TO_FOREIGN" | "FOREIGN_TO_IRAN",
            protocol: r.protocol as "tcp" | "udp",
            sourcePort: r.sourcePort,
            destHost: r.destHost,
            destPort: r.destPort,
            enabled: r.enabled,
          })),
        };
      case "DIRECT":
        return {
          method: "DIRECT",
          direct: {
            protocol: direct.protocol as "tcp" | "udp",
            bindAddr: "0.0.0.0",
            listenPort: direct.listenPort,
            targetHost: direct.targetHost,
            targetPort: direct.targetPort,
          },
        };
      case "REVERSE":
        return {
          method: "REVERSE",
          reverse: {
            protocol: "tcp" as const,
            listenPort: reverse.listenPort,
            forwardHost: reverse.forwardHost,
            forwardPort: reverse.forwardPort,
            host: reverse.sshHost.trim() || foreignHost,
            port: reverse.sshPort,
            username: reverse.username,
            auth: reverse.auth as "key" | "password",
            key: reverse.auth === "key" ? reverse.key || undefined : undefined,
            password: reverse.auth === "password" ? reverse.password || undefined : undefined,
            remoteBindAddr: "0.0.0.0",
            extraArgs: [],
            useAutossh: reverse.useAutossh,
            autosshMonitorPort: 0,
            autosshPoll: 60,
          },
        };
      case "RATHOLE":
        return {
          method: "RATHOLE",
          rathole: {
            serverBindAddr: rathole.serverBindAddr,
            bindPort: rathole.bindPort,
            nodelay: rathole.nodelay,
            transport: rathole.transport as "noise" | "tcp",
            // The schema rejects a noise transport without its key half, so
            // the field is only attached when noise was actually chosen.
            ...(rathole.transport === "noise" && rathole.noiseKey.trim()
              ? { noise: { localPrivateKey: rathole.noiseKey.trim() } }
              : {}),
            services: rathole.services.map((s) => ({ ...s })),
          },
        };
      case "HYSTERIA2":
        return {
          method: "HYSTERIA2",
          hysteria2: {
            server: {
              bindAddr: "0.0.0.0",
              listenPort: hysteria2.listenPort,
              certPath: hysteria2.certPath.trim(),
              keyPath: hysteria2.keyPath.trim(),
              auth: { password: hysteria2.password },
              // Only attach obfs when the user turned it on: the config
              // builders emit the subsection only for salamander, and an empty
              // password would fail schema validation.
              ...(hysteria2.obfsEnabled && hysteria2.obfsPassword.trim()
                ? { obfs: { type: "salamander", password: hysteria2.obfsPassword.trim() } }
                : {}),
              bandwidth: { upMbps: hysteria2.bandwidthUp, downMbps: hysteria2.bandwidthDown },
              ignoreClientBandwidth: false,
              speedTest: false,
            },
            client: {
              // Server endpoint on the Foreign node.
              serverAddr: foreignHost,
              serverPort: hysteria2.listenPort,
              localPort: hysteria2.clientLocalPort,
              remoteAddr: hysteria2.remoteAddr.trim(),
              insecure: hysteria2.insecure,
              ...(hysteria2.remoteAddr.trim() === "" ? {} : {}),
            },
          },
        };
      case "TUIC":
        return {
          method: "TUIC",
          tuic: {
            server: {
              bindAddr: "0.0.0.0",
              listenPort: tuic.listenPort,
              certPath: tuic.certPath.trim(),
              keyPath: tuic.keyPath.trim(),
              uuid: tuic.uuid.trim(),
              password: tuic.password,
              congestionControl: "cubic",
              udpRelayIpv6: true,
              // 0-RTT trades replay resistance for a faster handshake; QUIC
              // rejects enabling it server-side by default, so keep it off
              // until the user needs it (upstream default is also false).
              zeroRttHandshake: false,
              dualStack: true,
              authTimeout: "3s",
              taskNegotiationTimeout: "3s",
              maxIdleTime: "10s",
              maxExternalPacketSize: 1500,
              sendWindow: 16777216,
              receiveWindow: 8388608,
              logLevel: "warn",
            },
            client: {
              // Server endpoint on the Foreign node.
              serverAddr: foreignHost,
              serverPort: tuic.listenPort,
              localPort: tuic.clientLocalPort,
              uuid: tuic.uuid.trim(),
              password: tuic.password,
              udpRelayMode: "native",
              disableNativeCerts: false,
              timeout: "8s",
              heartbeat: "3s",
              logLevel: "warn",
            },
          },
        };
      case "XRAY":
        return {
          method: "XRAY",
          xray: {
            listenPort: xray.listenPort,
            protocol: xray.protocol as "vless" | "vmess" | "trojan" | "shadowsocks",
            address: xray.address,
            port: xray.port,
            uuid: xray.uuid,
            network: xray.network as "tcp" | "ws" | "grpc",
            security: xray.security as "none" | "tls" | "reality",
            sni: xray.sni || undefined,
            path: xray.path || undefined,
          },
        };
      case "XUI":
        return {
          method: "XUI",
          xui: {
            panelUrl: xui.panelUrl,
            username: xui.username,
            password: xui.password,
            inboundId: xui.inboundId ? Number(xui.inboundId) : undefined,
            remark: xui.remark || undefined,
            syncInterval: 300,
          },
        };
      default:
        return null;
    }
  }

  function nextStep() {
    if (step === 0 && !method) {
      toast.error(t("invalidMethod"));
      return;
    }
    if (step === 1 && (!clientNodeId || (!serverNodeId && !isSingleNode))) {
      toast.error(t("invalidNodes"));
      return;
    }
    if (step === 2 && !validateConfig()) return;
    setStep((s) => Math.min(s + 1, 3));
  }

  function isPort(n: number): boolean {
    return Number.isInteger(n) && n >= 1 && n <= 65535;
  }

  function validateConfig(): boolean {
    if (!name.trim()) {
      toast.error(t("nameMissing"));
      return false;
    }
    const fail = (msg: string) => {
      toast.error(msg);
      return false;
    };
    switch (method) {
      case "BACKHAUL": {
        if (!isPort(bh.listenPort)) return fail(t("invalidPort", { field: t("listenPort") }));
        if (!bh.remoteHost.trim()) return fail(t("fieldRequired", { field: t("remoteHost") }));
        for (let i = 0; i < bh.portMap.length; i++) {
          const m = bh.portMap[i];
          if (!isPort(m.local) || !isPort(m.remote)) {
            return fail(t("invalidPort", { field: `${t("portMap")} #${i + 1}` }));
          }
        }
        return true;
      }
      case "FRP": {
        if (frp.proxies.length === 0) {
          toast.error(t("emptyProxies"));
          return false;
        }
        if (!isPort(frp.bindPort)) return fail(t("invalidPort", { field: t("bindPort") }));
        if (frp.dashboard.enabled && frp.dashboard.port && !isPort(frp.dashboard.port)) {
          return fail(t("invalidPort", { field: t("dashboardPort") }));
        }
        for (let i = 0; i < frp.proxies.length; i++) {
          const p = frp.proxies[i];
          if (!p.name.trim()) return fail(t("fieldRequired", { field: `${t("proxies")} #${i + 1}` }));
          if (!isPort(p.localPort)) {
            return fail(t("invalidPort", { field: `${t("proxyLocalPort")} (#${i + 1})` }));
          }
          if (p.remotePort && !isPort(p.remotePort)) {
            return fail(t("invalidPort", { field: `${t("proxyRemotePort")} (#${i + 1})` }));
          }
        }
        return true;
      }
      case "ICMP": {
        // pingtunnel takes the listen address as ONE `-l` token, so the port is
        // validated from that string rather than from a separate field.
        const m = /:(\d{1,5})$/.exec(icmp.listenAddr.trim());
        if (!m) return fail(t("invalidPort", { field: t("listenAddr") }));
        if (!isPort(Number(m[1]))) {
          return fail(t("invalidPort", { field: t("listenAddr") }));
        }
        if (!icmp.sock5) {
          if (!icmp.targetHost.trim()) {
            return fail(t("fieldRequired", { field: t("targetHost") }));
          }
          if (!isPort(icmp.targetPort)) {
            return fail(t("invalidPort", { field: t("targetPort") }));
          }
        }
        if (!icmp.password.trim()) {
          return fail(t("fieldRequired", { field: t("key") }));
        }
        if (icmp.password.length < 8) {
          return fail(t("fieldTooShort", { field: t("key"), min: 8 }));
        }
        return true;
      }
      case "GOST": {
        if (!isPort(gost.listenPort)) return fail(t("invalidPort", { field: t("listenPort") }));
        if (!gost.forwardHost.trim()) return fail(t("fieldRequired", { field: t("forwardHost") }));
        if (gost.forwardPort && !isPort(gost.forwardPort)) {
          return fail(t("invalidPort", { field: t("forwardPort") }));
        }
        if (gost.remotePort && !isPort(gost.remotePort)) {
          return fail(t("invalidPort", { field: t("remotePort") }));
        }
        return true;
      }
      case "SSH": {
        if (!ssh.host.trim() || !ssh.username.trim() || !isPort(ssh.localPort) || !isPort(ssh.remotePort)) {
          return fail(t("sshIncomplete"));
        }
        if (!isPort(ssh.port)) return fail(t("invalidPort", { field: t("remotePort") }));
        if (!ssh.remoteHost.trim()) return fail(t("fieldRequired", { field: t("remoteHostSvc") }));
        return true;
      }
      case "PORT_FORWARD": {
        if (rules.length === 0) {
          toast.error(t("emptyRules"));
          return false;
        }
        for (let i = 0; i < rules.length; i++) {
          const r = rules[i];
          if (!r.name.trim()) return fail(t("fieldRequired", { field: `${t("rules")} #${i + 1}` }));
          if (!r.destHost.trim()) {
            return fail(t("fieldRequired", { field: `${t("destHost")} (#${i + 1})` }));
          }
          if (!isPort(r.sourcePort) || !isPort(r.destPort)) {
            return fail(t("invalidPort", { field: `${t("sourcePort")}/${t("destPort")} (#${i + 1})` }));
          }
        }
        return true;
      }
      case "DIRECT": {
        if (!isPort(direct.listenPort) || !isPort(direct.targetPort)) return fail(t("invalidPort", { field: t("listenPort") }));
        if (!direct.targetHost.trim()) return fail(t("fieldRequired", { field: t("forwardHost") }));
        return true;
      }
      case "REVERSE": {
        if (!isPort(reverse.listenPort) || !isPort(reverse.forwardPort)) return fail(t("invalidPort", { field: t("listenPort") }));
        if (!reverse.forwardHost.trim()) return fail(t("fieldRequired", { field: t("forwardHost") }));
        if (!reverse.username.trim()) return fail(t("fieldRequired", { field: t("username") }));
        if (!isPort(reverse.sshPort)) return fail(t("invalidPort", { field: t("remotePort") }));
        return true;
      }
      case "RATHOLE": {
        if (rathole.transport === "noise" && !rathole.noiseKey.trim()) {
          return fail(t("ratholeNoiseKeyRequired"));
        }
        if (!isPort(rathole.bindPort)) return fail(t("invalidPort", { field: t("bindPort") }));
        if (rathole.services.length === 0) {
          toast.error(t("ratholeEmptyServices"));
          return false;
        }
        const names = new Set<string>();
        for (let i = 0; i < rathole.services.length; i++) {
          const s = rathole.services[i];
          if (!/^[a-zA-Z0-9._-]{1,64}$/.test(s.name.trim())) {
            return fail(t("fieldRequired", { field: `${t("proxyName")} #${i + 1}` }));
          }
          if (names.has(s.name)) return fail(t("ratholeDuplicateName", { name: s.name }));
          names.add(s.name);
          if (!isPort(s.bindPort)) {
            return fail(t("invalidPort", { field: `${t("ratholeServiceBind")} (#${i + 1})` }));
          }
          if (!RATHOLE_LOCAL_ADDR.test(s.localAddr.trim())) {
            return fail(t("ratholeInvalidLocal", { service: s.name }));
          }
          if (!s.token.trim()) {
            return fail(t("fieldRequired", { field: `${t("ratholeServiceToken")} (#${i + 1})` }));
          }
        }
        return true;
      }
      case "HYSTERIA2": {
        if (!isPort(hysteria2.listenPort)) return fail(t("invalidPort", { field: t("hysteria2ListenPort") }));
        if (!isPort(hysteria2.clientLocalPort)) return fail(t("invalidPort", { field: t("hysteria2ClientLocalPort") }));
        if (hysteria2.password.length < 8) return fail(t("hysteria2PasswordShort"));
        if (!hysteria2.certPath.trim() || !hysteria2.keyPath.trim()) return fail(t("hysteria2CertRequired"));
        if (hysteria2.obfsEnabled && !hysteria2.obfsPassword.trim()) {
          return fail(t("hysteria2ObfsPasswordRequired"));
        }
        if (!RATHOLE_LOCAL_ADDR.test(hysteria2.remoteAddr.trim())) {
          return fail(t("ratholeInvalidLocal", { service: t("hysteria2RemoteAddr") }));
        }
        return true;
      }
      case "TUIC": {
        // tuic authenticates as ONE user pair: the same uuid/password must
        // reach both halves, which the builder enforces through the schema.
        if (!isPort(tuic.listenPort)) return fail(t("invalidPort", { field: t("tuicListenPort") }));
        if (!isPort(tuic.clientLocalPort)) return fail(t("invalidPort", { field: t("tuicClientLocalPort") }));
        if (!TUIC_UUID.test(tuic.uuid.trim())) return fail(t("tuicUuidInvalid"));
        if (tuic.password.length < 8) return fail(t("tuicPasswordShort"));
        if (!TUIC_PASSWORD.test(tuic.password)) return fail(t("tuicPasswordInvalid"));
        if (!tuic.certPath.trim() || !tuic.keyPath.trim()) return fail(t("tuicCertRequired"));
        return true;
      }
      case "XRAY": {
        if (!isPort(xray.listenPort) || !isPort(xray.port)) return fail(t("invalidPort", { field: t("listenPort") }));
        if (!xray.address.trim()) return fail(t("fieldRequired", { field: t("host") }));
        if (!xray.uuid.trim()) return fail(t("fieldRequired", { field: "UUID / password" }));
        return true;
      }
      case "XUI": {
        if (!xui.panelUrl.trim() || !xui.username.trim() || !xui.password) return fail(t("xuiIncomplete"));
        return true;
      }
      default:
        return true;
    }
  }

  async function deploy() {
    if (!method) return;
    const config = buildConfig();
    if (!config) return;
    setDeploying(true);
    const res = await apiFetch("/api/tunnels", {
      method: "POST",
      body: JSON.stringify({
        name,
        clientNodeId,
        serverNodeId,
        config,
        autostart: true,
      }),
    });
    setDeploying(false);
    if (res.ok) {
      toast.success(t("deploySuccess"));
      router.push("/tunnels");
      router.refresh();
    } else {
      toast.error((res.data as { error?: string })?.error ?? tCommon("error"));
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        {STEPS.map((key, i) => (
          <div key={key} className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => i < step && setStep(i)}
              className={cn(
                "flex h-7 w-7 items-center justify-center rounded-full border text-xs font-semibold transition-colors",
                i === step
                  ? "border-primary bg-primary text-primary-foreground"
                  : i < step
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border text-muted-foreground",
              )}
            >
              {i < step ? <Check className="h-3.5 w-3.5" /> : i + 1}
            </button>
            {/* Labels collapse below sm: four fixed steps don't fit a 375px
                width and pushed the whole page into horizontal scroll. */}
            <span
              className={cn(
                "hidden text-sm sm:inline",
                i === step ? "font-medium" : "text-muted-foreground",
              )}
            >
              {t(key)}
            </span>
            {i < STEPS.length - 1 && <div className="h-px w-6 bg-border" />}
          </div>
        ))}
      </div>

      {/* `p-4 sm:p-6` rather than a flat p-6. Twenty-four pixels on each side of
          a 320px viewport leaves a 158px content column, and at 200% text a
          25-character heading needs five lines in it. Padding does not scale with
          a user's text-size setting -- which is precisely the asymmetry this
          fixes. Measured by test-dashboard-legibility.ts at 320px @200%. */}
      <Card className="p-4 sm:p-6">
        {step === 0 && (
          <div className="space-y-4">
            <h2 className="min-w-0 break-words text-lg font-semibold">{t("step1Title")}</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {METHODS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMethod(m)}
                  className={cn(
                    "rounded-lg border p-4 text-left transition-colors",
                    method === m
                      ? "border-primary bg-primary/5"
                      : "hover:border-primary/50",
                  )}
                >
                  <div className="font-semibold">{tMethods(m)}</div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {tMethods(`${m}_DESC` as never)}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-4">
            <h2 className="min-w-0 break-words text-lg font-semibold">{t("step2Title")}</h2>
            {isSingleNode && (
              <p className="text-xs text-muted-foreground">{t("singleNodeHint")}</p>
            )}
            {isSingleNode ? (
              <Field label={t("node")}>
                <Select value={clientNodeId || undefined} onValueChange={setSingleNode}>
                  <SelectTrigger>
                    <SelectValue placeholder="—" />
                  </SelectTrigger>
                  <SelectContent>
                    {nodes.map((n) => (
                      <SelectItem key={n.id} value={n.id}>
                        {n.name} ({n.type === "IRAN" ? t("iranNode") : t("foreignNode")})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t("iranNode")}>
                <Select value={clientNodeId || undefined} onValueChange={setClientNodeId}>
                  <SelectTrigger>
                    <SelectValue placeholder="—" />
                  </SelectTrigger>
                  <SelectContent>
                    {iranNodes.map((n) => (
                      <SelectItem key={n.id} value={n.id}>
                        {n.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label={t("foreignNode")}>
                <Select value={serverNodeId || undefined} onValueChange={setServerNodeId}>
                  <SelectTrigger>
                    <SelectValue placeholder="—" />
                  </SelectTrigger>
                  <SelectContent>
                    {foreignNodes.map((n) => (
                      <SelectItem key={n.id} value={n.id}>
                        {n.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
            )}
          </div>
        )}

        {step === 2 && method && (
          <div className="space-y-5">
            <h2 className="min-w-0 break-words text-lg font-semibold">{t("step3Title")}</h2>
            <Field label={t("name")}>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("namePlaceholder")}
              />
            </Field>

            {method === "BACKHAUL" && (
              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label={t("listenPort")}>
                    <Input
                      type="number"
                      value={bh.listenPort}
                      onChange={(e) =>
                        setBh({ ...bh, listenPort: Number(e.target.value) })
                      }
                    />
                  </Field>
                  <Field label={t("remoteHost")} hint={t("remoteHostHint")} className="sm:col-span-2">
                    <Input
                      value={bh.remoteHost}
                      onChange={(e) => setBh({ ...bh, remoteHost: e.target.value })}
                      placeholder="203.0.113.10"
                    />
                  </Field>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={t("transport")}>
                    <Select
                      value={bh.transport}
                      onValueChange={(v) => setBh({ ...bh, transport: v })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="tcp">{t("tcp")}</SelectItem>
                        <SelectItem value="websocket">{t("websocket")}</SelectItem>
                        <SelectItem value="quic">{t("quic")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label={t("congestion")}>
                    <Select
                      value={bh.congestion}
                      onValueChange={(v) => setBh({ ...bh, congestion: v })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="cubic">{t("cubic")}</SelectItem>
                        <SelectItem value="new_reno">{t("newReno")}</SelectItem>
                        <SelectItem value="bbr">{t("bbr")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
                <Field label={t("token")} hint={t("tokenHint")}>
                  <div className="flex gap-2">
                    <Input value={bh.token} readOnly className="font-mono" />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setBh({ ...bh, token: randomToken() })}
                    >
                      <Wand2 className="h-4 w-4" />
                      {t("regenerate")}
                    </Button>
                  </div>
                </Field>
                <div className="flex flex-wrap gap-6">
                  <div className="flex items-center gap-2">
                    <Switch
                      checked={bh.encryption}
                      onCheckedChange={(c) => setBh({ ...bh, encryption: c })}
                    />
                    <Label>{t("encryption")}</Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <Switch
                      checked={bh.multiplexing}
                      onCheckedChange={(c) => setBh({ ...bh, multiplexing: c })}
                    />
                    <Label>{t("multiplexing")}</Label>
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label>{t("portMap")}</Label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setBh({
                          ...bh,
                          portMap: [...bh.portMap, { local: 0, remote: 0 }],
                        })
                      }
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {t("addPortMap")}
                    </Button>
                  </div>
                  {bh.portMap.map((m, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <Input
                        type="number"
                        className="w-32"
                        placeholder={t("local")}
                        value={m.local || ""}
                        onChange={(e) => {
                          const next = [...bh.portMap];
                          next[i] = { ...m, local: Number(e.target.value) };
                          setBh({ ...bh, portMap: next });
                        }}
                      />
                      <span className="text-muted-foreground">→</span>
                      <Input
                        type="number"
                        className="w-32"
                        placeholder="remote"
                        value={m.remote || ""}
                        onChange={(e) => {
                          const next = [...bh.portMap];
                          next[i] = { ...m, remote: Number(e.target.value) };
                          setBh({ ...bh, portMap: next });
                        }}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() =>
                          setBh({
                            ...bh,
                            portMap: bh.portMap.filter((_, j) => j !== i),
                          })
                        }
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {method === "FRP" && (
              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={t("bindPort")}>
                    <Input
                      type="number"
                      value={frp.bindPort}
                      onChange={(e) =>
                        setFrp({ ...frp, bindPort: Number(e.target.value) })
                      }
                    />
                  </Field>
                  <Field label={t("token")} hint={t("tokenHint")}>
                    <div className="flex gap-2">
                      <Input value={frp.token} readOnly className="font-mono" />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setFrp({ ...frp, token: randomToken() })}
                      >
                        <Wand2 className="h-4 w-4" />
                        {t("regenerate")}
                      </Button>
                    </div>
                  </Field>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    checked={frp.dashboard.enabled}
                    onCheckedChange={(c) =>
                      setFrp({ ...frp, dashboard: { ...frp.dashboard, enabled: c } })
                    }
                  />
                  <Label>{t("dashboard")}</Label>
                </div>
                {frp.dashboard.enabled && (
                  <div className="grid gap-4 sm:grid-cols-3">
                    <Field label={t("dashboardPort")}>
                      <Input
                        type="number"
                        value={frp.dashboard.port}
                        onChange={(e) =>
                          setFrp({
                            ...frp,
                            dashboard: { ...frp.dashboard, port: Number(e.target.value) },
                          })
                        }
                      />
                    </Field>
                    <Field label={t("dashboardUser")}>
                      <Input
                        value={frp.dashboard.user}
                        onChange={(e) =>
                          setFrp({
                            ...frp,
                            dashboard: { ...frp.dashboard, user: e.target.value },
                          })
                        }
                      />
                    </Field>
                    <Field label={t("dashboardPassword")}>
                      <Input
                        value={frp.dashboard.password}
                        onChange={(e) =>
                          setFrp({
                            ...frp,
                            dashboard: { ...frp.dashboard, password: e.target.value },
                          })
                        }
                      />
                    </Field>
                  </div>
                )}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label>{t("proxies")}</Label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setFrp({
                          ...frp,
                          proxies: [
                            ...frp.proxies,
                            { name: "p" + (frp.proxies.length + 1), type: "tcp", localPort: 0, remotePort: 0 },
                          ],
                        })
                      }
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {t("addProxy")}
                    </Button>
                  </div>
                  {frp.proxies.map((p, i) => (
                    <div key={i} className="flex flex-wrap items-center gap-2">
                      <Input
                        className="w-28"
                        value={p.name}
                        onChange={(e) => {
                          const next = [...frp.proxies];
                          next[i] = { ...p, name: e.target.value };
                          setFrp({ ...frp, proxies: next });
                        }}
                      />
                      <Select
                        value={p.type}
                        onValueChange={(v) => {
                          const next = [...frp.proxies];
                          next[i] = { ...p, type: v };
                          setFrp({ ...frp, proxies: next });
                        }}
                      >
                        <SelectTrigger className="w-24">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="tcp">tcp</SelectItem>
                          <SelectItem value="udp">udp</SelectItem>
                          <SelectItem value="http">http</SelectItem>
                          <SelectItem value="https">https</SelectItem>
                          <SelectItem value="stcp">stcp</SelectItem>
                          <SelectItem value="xtcp">xtcp</SelectItem>
                        </SelectContent>
                      </Select>
                      <Input
                        type="number"
                        className="w-28"
                        placeholder={t("proxyLocalPort")}
                        value={p.localPort || ""}
                        onChange={(e) => {
                          const next = [...frp.proxies];
                          next[i] = { ...p, localPort: Number(e.target.value) };
                          setFrp({ ...frp, proxies: next });
                        }}
                      />
                      <span className="text-muted-foreground">→</span>
                      <Input
                        type="number"
                        className="w-28"
                        placeholder={t("proxyRemotePort")}
                        value={p.remotePort || ""}
                        onChange={(e) => {
                          const next = [...frp.proxies];
                          next[i] = { ...p, remotePort: Number(e.target.value) };
                          setFrp({ ...frp, proxies: next });
                        }}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() =>
                          setFrp({
                            ...frp,
                            proxies: frp.proxies.filter((_, j) => j !== i),
                          })
                        }
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {method === "GOST" && (
              <div className="space-y-4">
                <div className="flex items-center gap-2">
                  <Switch
                    checked={gost.bidirectional}
                    onCheckedChange={(c) => setGost({ ...gost, bidirectional: c })}
                  />
                  <Label>{t("bidirectional")}</Label>
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label={t("direction")}>
                    <Select
                      value={gost.direction}
                      onValueChange={(v) => setGost({ ...gost, direction: v })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="IRAN">{t("iranNode")}</SelectItem>
                        <SelectItem value="FOREIGN">{t("foreignNode")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label={t("protocol")}>
                    <Select
                      value={gost.protocol}
                      onValueChange={(v) => setGost({ ...gost, protocol: v })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="tcp">{t("tcp")}</SelectItem>
                        <SelectItem value="udp">UDP</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label={t("listenPort")}>
                    <Input
                      type="number"
                      value={gost.listenPort}
                      onChange={(e) =>
                        setGost({ ...gost, listenPort: Number(e.target.value) })
                      }
                    />
                  </Field>
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label={t("forwardHost")} hint={t("forwardHostHint")}>
                    <Input
                      value={gost.forwardHost}
                      onChange={(e) => setGost({ ...gost, forwardHost: e.target.value })}
                    />
                  </Field>
                  <Field label={t("forwardPort")}>
                    <Input
                      type="number"
                      value={gost.forwardPort}
                      onChange={(e) =>
                        setGost({ ...gost, forwardPort: Number(e.target.value) })
                      }
                    />
                  </Field>
                  <Field label={t("remotePort")}>
                    <Input
                      type="number"
                      value={gost.remotePort}
                      onChange={(e) =>
                        setGost({ ...gost, remotePort: Number(e.target.value) })
                      }
                    />
                  </Field>
                </div>
              </div>
            )}

            {method === "ICMP" && (
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  {t("methods.ICMP_DESC")}
                </p>
                <div className="flex items-center gap-2">
                  <Switch
                    checked={icmp.sock5}
                    onCheckedChange={(c) => setIcmp({ ...icmp, sock5: c })}
                  />
                  <Label>{t("sock5Mode")}</Label>
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label={t("listenAddr")} hint={t("listenAddrHint")}>
                    <Input
                      value={icmp.listenAddr}
                      onChange={(e) =>
                        setIcmp({ ...icmp, listenAddr: e.target.value })
                      }
                    />
                  </Field>
                  <Field label={t("key")} hint={t("keyHint")}>
                    <Input
                      type="password"
                      value={icmp.password}
                      onChange={(e) =>
                        setIcmp({ ...icmp, password: e.target.value })
                      }
                    />
                  </Field>
                  <Field label={t("protocol")}>
                    <Select
                      value={icmp.protocol}
                      onValueChange={(v) => setIcmp({ ...icmp, protocol: v })}
                      disabled={icmp.sock5}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="tcp">{t("tcp")}</SelectItem>
                        <SelectItem value="udp">UDP</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
                {/* SOCKS5 mode takes no target: pingtunnel ignores it, and the
                    schema refuses one, so showing the inputs would invite a
                    config the panel then rejects. */}
                {!icmp.sock5 && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label={t("targetHost")}>
                      <Input
                        value={icmp.targetHost}
                        onChange={(e) =>
                          setIcmp({ ...icmp, targetHost: e.target.value })
                        }
                      />
                    </Field>
                    <Field label={t("targetPort")}>
                      <Input
                        type="number"
                        value={icmp.targetPort}
                        onChange={(e) =>
                          setIcmp({ ...icmp, targetPort: Number(e.target.value) })
                        }
                      />
                    </Field>
                  </div>
                )}
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={t("encryption")}>
                    <Select
                      value={icmp.encrypt}
                      onValueChange={(v) => setIcmp({ ...icmp, encrypt: v })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">{t("encryptionNone")}</SelectItem>
                        <SelectItem value="aes128">AES-128</SelectItem>
                        <SelectItem value="aes256">AES-256</SelectItem>
                        <SelectItem value="chacha20">ChaCha20</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
              </div>
            )}

            {method === "SSH" && (
              <div className="space-y-4">
                <Field label={t("sshMode")}>
                  <Select
                    value={ssh.mode}
                    onValueChange={(v) => setSsh({ ...ssh, mode: v })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="local">{t("modeLocal")}</SelectItem>
                      <SelectItem value="remote">{t("modeRemote")}</SelectItem>
                      <SelectItem value="dynamic">{t("modeDynamic")}</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label={t("host")} className="sm:col-span-2">
                    <Input
                      value={ssh.host}
                      onChange={(e) => setSsh({ ...ssh, host: e.target.value })}
                      placeholder="203.0.113.10"
                    />
                  </Field>
                  <Field label={t("remotePort")}>
                    <Input
                      type="number"
                      value={ssh.port}
                      onChange={(e) => setSsh({ ...ssh, port: Number(e.target.value) })}
                    />
                  </Field>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={t("username")}>
                    <Input
                      value={ssh.username}
                      onChange={(e) => setSsh({ ...ssh, username: e.target.value })}
                    />
                  </Field>
                  <Field label={t("auth")}>
                    <Select
                      value={ssh.auth}
                      onValueChange={(v) => setSsh({ ...ssh, auth: v })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="key">{t("authKey")}</SelectItem>
                        <SelectItem value="password">{t("authPassword")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
                {ssh.auth === "key" ? (
                  <Field label={t("keyPem")}>
                    <textarea
                      className="min-h-24 w-full rounded-md border border-input bg-transparent px-3 py-2 font-mono text-xs shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                      value={ssh.key}
                      onChange={(e) => setSsh({ ...ssh, key: e.target.value })}
                    />
                  </Field>
                ) : (
                  <Field label={t("password")}>
                    <Input
                      type="password"
                      value={ssh.password}
                      onChange={(e) => setSsh({ ...ssh, password: e.target.value })}
                    />
                  </Field>
                )}
                <div className="flex items-start gap-2">
                  <Switch
                    checked={ssh.useAutossh}
                    onCheckedChange={(c) => setSsh({ ...ssh, useAutossh: c })}
                  />
                  <div className="space-y-0.5">
                    <Label>{t("autoReconnect")}</Label>
                    <p className="text-xs text-muted-foreground">
                      {t("autoReconnectHint")}
                    </p>
                  </div>
                </div>
                {ssh.mode !== "dynamic" && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label={ssh.mode === "remote" ? t("localPort") : t("remotePortSvc")}>
                      <Input
                        type="number"
                        value={ssh.mode === "remote" ? ssh.localPort : ssh.remotePort}
                        onChange={(e) =>
                          setSsh({
                            ...ssh,
                            [ssh.mode === "remote" ? "localPort" : "remotePort"]: Number(
                              e.target.value,
                            ),
                          })
                        }
                      />
                    </Field>
                    <Field label={t("remoteHostSvc")}>
                      <Input
                        value={ssh.remoteHost}
                        onChange={(e) => setSsh({ ...ssh, remoteHost: e.target.value })}
                      />
                    </Field>
                  </div>
                )}
              </div>
            )}

            {method === "PORT_FORWARD" && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>{t("rules")}</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setRules([
                        ...rules,
                        {
                          name: "rule-" + (rules.length + 1),
                          direction: "IRAN_TO_FOREIGN",
                          protocol: "tcp",
                          sourcePort: 0,
                          destHost: "",
                          destPort: 0,
                          enabled: true,
                        },
                      ])
                    }
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {t("addRule")}
                  </Button>
                </div>
                {rules.map((r, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2 rounded-md border p-2">
                    <Input
                      className="w-28"
                      value={r.name}
                      onChange={(e) => {
                        const next = [...rules];
                        next[i] = { ...r, name: e.target.value };
                        setRules(next);
                      }}
                    />
                    <Select
                      value={r.direction}
                      onValueChange={(v) => {
                        const next = [...rules];
                        next[i] = { ...r, direction: v };
                        setRules(next);
                      }}
                    >
                      <SelectTrigger className="w-36">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="IRAN_TO_FOREIGN">{t("iranToForeign")}</SelectItem>
                        <SelectItem value="FOREIGN_TO_IRAN">{t("foreignToIran")}</SelectItem>
                      </SelectContent>
                    </Select>
                    <Select
                      value={r.protocol}
                      onValueChange={(v) => {
                        const next = [...rules];
                        next[i] = { ...r, protocol: v };
                        setRules(next);
                      }}
                    >
                      <SelectTrigger className="w-24">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="tcp">TCP</SelectItem>
                        <SelectItem value="udp">UDP</SelectItem>
                      </SelectContent>
                    </Select>
                    <Input
                      type="number"
                      className="w-24"
                      placeholder={t("sourcePort")}
                      value={r.sourcePort || ""}
                      onChange={(e) => {
                        const next = [...rules];
                        next[i] = { ...r, sourcePort: Number(e.target.value) };
                        setRules(next);
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      title={t("autoPort")}
                      onClick={async () => {
                        const res = await apiFetch(
                          `/api/port-forwards?free=1&protocol=${r.protocol}`,
                        );
                        const port = (res.data as { port?: number })?.port;
                        if (res.ok && port) {
                          const next = [...rules];
                          next[i] = { ...r, sourcePort: port };
                          setRules(next);
                        } else {
                          toast.error(t("freePortFail"));
                        }
                      }}
                    >
                      {t("autoPort")}
                    </Button>
                    <span className="text-muted-foreground">→</span>
                    <Input
                      className="w-32"
                      placeholder={t("destHost")}
                      value={r.destHost}
                      onChange={(e) => {
                        const next = [...rules];
                        next[i] = { ...r, destHost: e.target.value };
                        setRules(next);
                      }}
                    />
                    <Input
                      type="number"
                      className="w-24"
                      placeholder={t("destPort")}
                      value={r.destPort || ""}
                      onChange={(e) => {
                        const next = [...rules];
                        next[i] = { ...r, destPort: Number(e.target.value) };
                        setRules(next);
                      }}
                    />
                    <Switch
                      checked={r.enabled}
                      onCheckedChange={(c) => {
                        const next = [...rules];
                        next[i] = { ...r, enabled: c };
                        setRules(next);
                      }}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setRules(rules.filter((_, j) => j !== i))}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
            )}

            {method === "DIRECT" && (
              <div className="space-y-4">
                <p className="text-xs text-muted-foreground">{t("directHint")}</p>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label={t("protocol")}>
                    <Select value={direct.protocol} onValueChange={(v) => setDirect({ ...direct, protocol: v })}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="tcp">TCP</SelectItem>
                        <SelectItem value="udp">UDP</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label={t("listenPort")}>
                    <Input type="number" value={direct.listenPort} onChange={(e) => setDirect({ ...direct, listenPort: Number(e.target.value) })} />
                  </Field>
                  <Field label={t("forwardPort")}>
                    <Input type="number" value={direct.targetPort} onChange={(e) => setDirect({ ...direct, targetPort: Number(e.target.value) })} />
                  </Field>
                </div>
                <Field label={t("forwardHost")} hint={t("forwardHostHint")}>
                  <Input value={direct.targetHost} onChange={(e) => setDirect({ ...direct, targetHost: e.target.value })} placeholder="127.0.0.1" />
                </Field>
              </div>
            )}

            {method === "REVERSE" && (
              <div className="space-y-4">
                <p className="text-xs text-muted-foreground">{t("reverseHint")}</p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={t("listenPort")} hint={t("reverseListenHint")}>
                    <Input type="number" value={reverse.listenPort} onChange={(e) => setReverse({ ...reverse, listenPort: Number(e.target.value) })} />
                  </Field>
                  <Field label={t("forwardPort")}>
                    <Input type="number" value={reverse.forwardPort} onChange={(e) => setReverse({ ...reverse, forwardPort: Number(e.target.value) })} />
                  </Field>
                </div>
                <Field label={t("forwardHost")} hint={t("forwardHostHint")}>
                  <Input value={reverse.forwardHost} onChange={(e) => setReverse({ ...reverse, forwardHost: e.target.value })} />
                </Field>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label={t("host")} hint={t("reverseSshHint")} className="sm:col-span-2">
                    <Input value={reverse.sshHost} onChange={(e) => setReverse({ ...reverse, sshHost: e.target.value })} placeholder={nodes.find((n) => n.id === serverNodeId)?.host ?? "203.0.113.10"} dir="ltr" />
                  </Field>
                  <Field label={t("remotePort")}>
                    <Input type="number" value={reverse.sshPort} onChange={(e) => setReverse({ ...reverse, sshPort: Number(e.target.value) })} />
                  </Field>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={t("username")}>
                    <Input value={reverse.username} onChange={(e) => setReverse({ ...reverse, username: e.target.value })} />
                  </Field>
                  <Field label={t("auth")}>
                    <Select value={reverse.auth} onValueChange={(v) => setReverse({ ...reverse, auth: v })}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="key">{t("authKey")}</SelectItem>
                        <SelectItem value="password">{t("authPassword")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
                {reverse.auth === "key" ? (
                  <Field label={t("keyPem")} hint={tCommon("optional")}>
                    <textarea
                      className="min-h-24 w-full rounded-md border border-input bg-transparent px-3 py-2 font-mono text-xs shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                      value={reverse.key}
                      onChange={(e) => setReverse({ ...reverse, key: e.target.value })}
                    />
                  </Field>
                ) : (
                  <Field label={t("password")}>
                    <Input type="password" value={reverse.password} onChange={(e) => setReverse({ ...reverse, password: e.target.value })} />
                  </Field>
                )}
                <div className="flex items-center gap-2">
                  <Switch
                    checked={reverse.useAutossh}
                    onCheckedChange={(c) => setReverse({ ...reverse, useAutossh: c })}
                  />
                  <Label>{t("autoReconnect")}</Label>
                </div>
              </div>
            )}

            {method === "RATHOLE" && (
              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label={t("bindPort")}>
                    <Input type="number" value={rathole.bindPort} onChange={(e) => setRathole({ ...rathole, bindPort: Number(e.target.value) })} />
                  </Field>
                  <Field label={t("transport")}>
                    <Select value={rathole.transport} onValueChange={(v) => setRathole({ ...rathole, transport: v })}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="noise">{t("ratholeNoise")}</SelectItem>
                        <SelectItem value="tcp">{t("ratholeNoTls")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label={t("ratholeNodelay")}>
                    <div className="flex h-9 items-center">
                      <Switch checked={rathole.nodelay} onCheckedChange={(c) => setRathole({ ...rathole, nodelay: c })} />
                    </div>
                  </Field>
                </div>
                {/* rathole's Noise transport needs an X25519 private key; the
                    schema rejects a noise block without one, so the input
                    appears exactly when it is required. */}
                {rathole.transport === "noise" && (
                  <Field label={t("ratholeNoiseKey")} hint={t("ratholeNoiseKeyHint")}>
                    <Input
                      type="password"
                      value={rathole.noiseKey}
                      onChange={(e) => setRathole({ ...rathole, noiseKey: e.target.value })}
                      placeholder="BASE64..."
                      className="font-mono"
                      dir="ltr"
                    />
                  </Field>
                )}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label>{t("ratholeServices")}</Label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setRathole({
                          ...rathole,
                          services: [
                            ...rathole.services,
                            {
                              name: "svc" + (rathole.services.length + 1),
                              bindAddr: "0.0.0.0",
                              bindPort: 0,
                              localAddr: "127.0.0.1:",
                              token: randomToken(),
                            },
                          ],
                        })
                      }
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {t("ratholeAddService")}
                    </Button>
                  </div>
                  {rathole.services.map((s, i) => (
                    <div key={i} className="flex flex-wrap items-center gap-2 rounded-md border p-2">
                      <Input
                        className="w-28"
                        value={s.name}
                        onChange={(e) => {
                          const n = [...rathole.services];
                          n[i] = { ...s, name: e.target.value };
                          setRathole({ ...rathole, services: n });
                        }}
                      />
                      <Input
                        type="number"
                        className="w-24"
                        placeholder={t("ratholeServiceBind")}
                        value={s.bindPort || ""}
                        onChange={(e) => {
                          const n = [...rathole.services];
                          n[i] = { ...s, bindPort: Number(e.target.value) };
                          setRathole({ ...rathole, services: n });
                        }}
                      />
                      <span className="text-muted-foreground">→</span>
                      <Input
                        className="w-40"
                        placeholder={t("ratholeServiceLocal")}
                        value={s.localAddr}
                        onChange={(e) => {
                          const n = [...rathole.services];
                          n[i] = { ...s, localAddr: e.target.value };
                          setRathole({ ...rathole, services: n });
                        }}
                        dir="ltr"
                      />
                      <Input
                        className="w-48 font-mono"
                        placeholder={t("ratholeServiceToken")}
                        value={s.token}
                        onChange={(e) => {
                          const n = [...rathole.services];
                          n[i] = { ...s, token: e.target.value };
                          setRathole({ ...rathole, services: n });
                        }}
                        dir="ltr"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => setRathole({ ...rathole, services: rathole.services.filter((_, j) => j !== i) })}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {method === "HYSTERIA2" && (
              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label={t("hysteria2Password")} hint={t("hysteria2PasswordHint")}>
                    <Input
                      type="password"
                      value={hysteria2.password}
                      onChange={(e) => setHysteria2({ ...hysteria2, password: e.target.value })}
                      className="font-mono"
                      dir="ltr"
                    />
                  </Field>
                  <Field label={t("hysteria2ListenPort")}>
                    <Input type="number" value={hysteria2.listenPort} onChange={(e) => setHysteria2({ ...hysteria2, listenPort: Number(e.target.value) })} />
                  </Field>
                  <Field label={t("hysteria2Obfs")}>
                    <div className="flex h-9 items-center">
                      <Switch checked={hysteria2.obfsEnabled} onCheckedChange={(c) => setHysteria2({ ...hysteria2, obfsEnabled: c })} />
                    </div>
                  </Field>
                  <Field label={t("hysteria2CertPath")} hint={t("hysteria2CertHint")}>
                    <Input
                      value={hysteria2.certPath}
                      onChange={(e) => setHysteria2({ ...hysteria2, certPath: e.target.value })}
                      className="font-mono"
                      dir="ltr"
                      placeholder="/etc/xistance/hysteria/fullchain.pem"
                    />
                  </Field>
                  <Field label={t("hysteria2KeyPath")} hint={t("hysteria2CertHint")}>
                    <Input
                      value={hysteria2.keyPath}
                      onChange={(e) => setHysteria2({ ...hysteria2, keyPath: e.target.value })}
                      className="font-mono"
                      dir="ltr"
                      placeholder="/etc/xistance/hysteria/privkey.pem"
                    />
                  </Field>
                </div>
                {/* the obfs password is only meaningful with salamander on */}
                {hysteria2.obfsEnabled && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label={t("hysteria2ObfsPassword")}>
                      <Input
                        type="password"
                        value={hysteria2.obfsPassword}
                        onChange={(e) => setHysteria2({ ...hysteria2, obfsPassword: e.target.value })}
                        className="font-mono"
                        dir="ltr"
                      />
                    </Field>
                  </div>
                )}
                <div className="grid gap-4 sm:grid-cols-4">
                  <Field label={t("hysteria2BandwidthUp")}>
                    <Input type="number" value={hysteria2.bandwidthUp} onChange={(e) => setHysteria2({ ...hysteria2, bandwidthUp: Number(e.target.value) })} />
                  </Field>
                  <Field label={t("hysteria2BandwidthDown")}>
                    <Input type="number" value={hysteria2.bandwidthDown} onChange={(e) => setHysteria2({ ...hysteria2, bandwidthDown: Number(e.target.value) })} />
                  </Field>
                  <Field label={t("hysteria2ClientLocalPort")}>
                    <Input type="number" value={hysteria2.clientLocalPort} onChange={(e) => setHysteria2({ ...hysteria2, clientLocalPort: Number(e.target.value) })} />
                  </Field>
                  <Field label={t("hysteria2RemoteAddr")}>
                    <Input
                      value={hysteria2.remoteAddr}
                      onChange={(e) => setHysteria2({ ...hysteria2, remoteAddr: e.target.value })}
                      dir="ltr"
                      placeholder="127.0.0.1:22"
                    />
                  </Field>
                </div>
                <Field label={t("hysteria2Insecure")} hint={t("hysteria2CertHint")}>
                  <div className="flex h-9 items-center">
                    <Switch checked={hysteria2.insecure} onCheckedChange={(c) => setHysteria2({ ...hysteria2, insecure: c })} />
                  </div>
                </Field>
              </div>
            )}

            {method === "TUIC" && (
              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label={t("tuicUuid")} hint={t("tuicUuidHint")}>
                    <Input
                      value={tuic.uuid}
                      onChange={(e) => setTuic({ ...tuic, uuid: e.target.value })}
                      className="font-mono"
                      dir="ltr"
                    />
                  </Field>
                  <Field label={t("tuicPassword")} hint={t("hysteria2PasswordHint")}>
                    <Input
                      type="password"
                      value={tuic.password}
                      onChange={(e) => setTuic({ ...tuic, password: e.target.value })}
                      className="font-mono"
                      dir="ltr"
                    />
                  </Field>
                  <Field label={t("tuicListenPort")}>
                    <Input type="number" value={tuic.listenPort} onChange={(e) => setTuic({ ...tuic, listenPort: Number(e.target.value) })} />
                  </Field>
                  <Field label={t("tuicCertPath")} hint={t("hysteria2CertHint")}>
                    <Input
                      value={tuic.certPath}
                      onChange={(e) => setTuic({ ...tuic, certPath: e.target.value })}
                      className="font-mono"
                      dir="ltr"
                      placeholder="/etc/xistance/tuic/fullchain.pem"
                    />
                  </Field>
                  <Field label={t("tuicKeyPath")} hint={t("hysteria2CertHint")}>
                    <Input
                      value={tuic.keyPath}
                      onChange={(e) => setTuic({ ...tuic, keyPath: e.target.value })}
                      className="font-mono"
                      dir="ltr"
                      placeholder="/etc/xistance/tuic/privkey.pem"
                    />
                  </Field>
                  <Field label={t("tuicClientLocalPort")}>
                    <Input type="number" value={tuic.clientLocalPort} onChange={(e) => setTuic({ ...tuic, clientLocalPort: Number(e.target.value) })} />
                  </Field>
                </div>
              </div>
            )}

            {method === "XRAY" && (
              <div className="space-y-4">
                <p className="text-xs text-muted-foreground">{t("xrayHint")}</p>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label={t("listenPort")}>
                    <Input type="number" value={xray.listenPort} onChange={(e) => setXray({ ...xray, listenPort: Number(e.target.value) })} />
                  </Field>
                  <Field label={t("protocol")}>
                    <Select value={xray.protocol} onValueChange={(v) => setXray({ ...xray, protocol: v })}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="vless">VLESS</SelectItem>
                        <SelectItem value="vmess">VMess</SelectItem>
                        <SelectItem value="trojan">Trojan</SelectItem>
                        <SelectItem value="shadowsocks">Shadowsocks</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label={t("network")}>
                    <Select value={xray.network} onValueChange={(v) => setXray({ ...xray, network: v })}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="tcp">TCP</SelectItem>
                        <SelectItem value="ws">WebSocket</SelectItem>
                        <SelectItem value="grpc">gRPC</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={t("host")}>
                    <Input value={xray.address} onChange={(e) => setXray({ ...xray, address: e.target.value })} placeholder="vpn.example.com" />
                  </Field>
                  <Field label={t("remotePort")}>
                    <Input type="number" value={xray.port} onChange={(e) => setXray({ ...xray, port: Number(e.target.value) })} />
                  </Field>
                </div>
                <Field label="UUID / password" hint={t("xrayUuidHint")}>
                  <Input value={xray.uuid} onChange={(e) => setXray({ ...xray, uuid: e.target.value })} className="font-mono" placeholder="paste from 3X-UI inbound" />
                </Field>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label={t("security")}>
                    <Select value={xray.security} onValueChange={(v) => setXray({ ...xray, security: v })}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">None</SelectItem>
                        <SelectItem value="tls">TLS</SelectItem>
                        <SelectItem value="reality">Reality</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="SNI">
                    <Input value={xray.sni} onChange={(e) => setXray({ ...xray, sni: e.target.value })} placeholder="vpn.example.com" />
                  </Field>
                  <Field label={t("path")}>
                    <Input value={xray.path} onChange={(e) => setXray({ ...xray, path: e.target.value })} placeholder="/ or serviceName" />
                  </Field>
                </div>
              </div>
            )}

            {method === "XUI" && (
              <div className="space-y-4">
                <p className="text-xs text-muted-foreground">{t("xuiHint")}</p>
                <Field label={t("xuiPanelUrl")}>
                  <Input value={xui.panelUrl} onChange={(e) => { setXui({ ...xui, panelUrl: e.target.value }); setXuiCheck(null); }} placeholder="http://203.0.113.10:2053" dir="ltr" />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={t("username")}>
                    <Input value={xui.username} onChange={(e) => setXui({ ...xui, username: e.target.value })} />
                  </Field>
                  <Field label={t("password")}>
                    <Input type="password" value={xui.password} onChange={(e) => setXui({ ...xui, password: e.target.value })} />
                  </Field>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={t("xuiInboundId")} hint={tCommon("optional")}>
                    <Input type="number" value={xui.inboundId} onChange={(e) => setXui({ ...xui, inboundId: e.target.value })} placeholder="1" />
                  </Field>
                  <Field label={t("xuiRemark")} hint={tCommon("optional")}>
                    <Input value={xui.remark} onChange={(e) => setXui({ ...xui, remark: e.target.value })} />
                  </Field>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={xuiChecking || !xui.panelUrl || !xui.username || !xui.password}
                    onClick={async () => {
                      setXuiChecking(true);
                      setXuiCheck(null);
                      try {
                        const res = await apiFetch("/api/xui/test", {
                          method: "POST",
                          body: JSON.stringify({ panelUrl: xui.panelUrl, username: xui.username, password: xui.password }),
                        });
                        const r = (res.data as { result?: { reachable: boolean; loginPath: string | null } })?.result;
                        setXuiCheck(r ?? { reachable: false, loginPath: null });
                        if (res.ok && r?.reachable) toast.success(t("xuiReachable"));
                        else toast.error(t("xuiUnreachable"));
                      } catch {
                        toast.error(tCommon("networkError"));
                      } finally {
                        setXuiChecking(false);
                      }
                    }}
                  >
                    {xuiChecking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                    {t("xuiTest")}
                  </Button>
                  {xuiCheck && (
                    <span className="text-xs text-muted-foreground">
                      {xuiCheck.reachable ? `${t("xuiReachable")} (${xuiCheck.loginPath})` : t("xuiUnreachable")}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {step === 3 && method && (
          <div className="space-y-4">
            <h2 className="min-w-0 break-words text-lg font-semibold">{t("step4Title")}</h2>
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">{t("name")}</dt>
                <dd className="font-medium">{name || "—"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Method</dt>
                <dd className="font-medium">{tMethods(method)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{t("iranNode")}</dt>
                <dd className="font-medium">
                  {nodes.find((n) => n.id === clientNodeId)?.name ?? "—"}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{t("foreignNode")}</dt>
                <dd className="font-medium">
                  {nodes.find((n) => n.id === serverNodeId)?.name ?? "—"}
                </dd>
              </div>
            </dl>
            <pre className="max-h-80 overflow-auto rounded-md border bg-muted/40 p-4 text-xs">
              {JSON.stringify(maskSecrets(buildConfig()), null, 2)}
            </pre>
            <p className="text-xs text-muted-foreground">{t("reviewNote")}</p>
          </div>
        )}
      </Card>

      <div className="flex items-center justify-between">
        <Button
          type="button"
          variant="outline"
          onClick={() => setStep((s) => Math.max(s - 1, 0))}
          disabled={step === 0 || deploying}
        >
          <ArrowLeft className="h-4 w-4" />
          {tCommon("back")}
        </Button>
        {step < 3 ? (
          <Button type="button" onClick={nextStep}>
            {tCommon("next")}
            <ArrowRight className="h-4 w-4" />
          </Button>
        ) : (
          <Button type="button" onClick={deploy} disabled={deploying}>
            {deploying ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Check className="h-4 w-4" />
            )}
            {deploying ? t("deploying") : t("deploy")}
          </Button>
        )}
      </div>
    </div>
  );
}

function maskSecrets(config: TunnelConfig | null): unknown {
  if (!config) return config;
  const copy = JSON.parse(JSON.stringify(config)) as Record<string, Record<string, unknown>>;
  const masked = "••••••••";
  if (copy.backhaul) {
    copy.backhaul.token = masked;
  }
  if (copy.frp) {
    copy.frp.token = masked;
    const dash = copy.frp.dashboard as Record<string, unknown> | undefined;
    if (dash?.password) dash.password = masked;
  }
  if (copy.ssh) {
    if (copy.ssh.key) copy.ssh.key = masked;
    if (copy.ssh.password) copy.ssh.password = masked;
  }
  if (copy.rathole) {
    const noise = copy.rathole.noise as Record<string, unknown> | undefined;
    if (noise?.localPrivateKey) noise.localPrivateKey = masked;
    const services = copy.rathole.services as Array<Record<string, unknown>> | undefined;
    if (Array.isArray(services)) {
      for (const s of services) if (s.token) s.token = masked;
    }
  }
  if (copy.xray) copy.xray.uuid = masked;
  if (copy.xui) {
    if (copy.xui.password) copy.xui.password = masked;
    if (copy.xui.username) copy.xui.username = masked;
  }
  if (copy.reverse) {
    const r = copy.reverse as Record<string, unknown>;
    if (r.key) r.key = masked;
    if (r.password) r.password = masked;
  }
  if (copy.hysteria2) {
    const server = copy.hysteria2.server as Record<string, unknown> | undefined;
    const auth = server?.auth as Record<string, unknown> | undefined;
    if (auth?.password) auth.password = masked;
    const obfs = server?.obfs as Record<string, unknown> | undefined;
    if (obfs?.password) obfs.password = masked;
    const cert = server as Record<string, unknown> | undefined;
    if (cert?.keyPath) cert.keyPath = "••• ";
  }
  if (copy.tuic) {
    const server = copy.tuic.server as Record<string, unknown> | undefined;
    if (server?.private_key) server.private_key = masked;
    const users = server?.users as Record<string, unknown> | undefined;
    if (users) {
      for (const k of Object.keys(users)) users[k] = masked;
    }
    const client = copy.tuic.client as Record<string, unknown> | undefined;
    if (client?.password) client.password = masked;
    const local = client?.local as Record<string, unknown> | undefined;
    if (local?.password) local.password = masked;
  }
  return copy;
}
