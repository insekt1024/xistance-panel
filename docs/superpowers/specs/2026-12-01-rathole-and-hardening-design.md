# Design: RATHOLE tunnel method + hardening pass for v1.4.0

Date: 2026-12-01
Author: Hermes Agent (from /goal planning pass)
Target: xistance-panel 1.3.8 -> 1.4.0

## Intent and why

Xistance Panel carries 10 tunnel methods. Two gaps drove this update:

1. **Method coverage.** Every existing multi-service method is either Go (frp),
   Go+TOML (backhaul), or SSH-based. `rathole` (Rust, Apache-2.0, ~12K stars) is
   the highest-performing low-resource reverse-tunnel alternative in the
   2026 open-source landscape (see awesome-tunneling, ossalt Cloudflare-tunnel
   comparison). Its config format mirrors frp's split server/client model, so it
   slots into the existing layer stack with no new abstractions: one TOML file
   per role, token in the file (never argv), systemd unit per role. It gives
   low-RAM Iran/Foreign VPSes a materially lighter second option than frp.

2. **Honesty and hygiene of the gates.** 82/83 suites pass; the one failure
   (`test-target-runs-shipped-payload.ts`) reports FAIL when the two docker
   target containers are simply not running on this host, instead of SKIP for an
   unavailable environment. That is a false red that erodes trust in the green.
   Separately `npm run lint` reports 29 warnings (unused vars / dead eslint
   directives), including one unused local in engine.ts, which CI currently
   tolerates but which hides future real findings.

### What this update is NOT

- Not a new protocol baseline: no WireGuard/EasyTier/hysteria2 mesh or QUIC
  method. Rationale: WebSocket and QUIC transports already exist (backhaul
  `websocket`/`quic`, xray `ws`/`grpc`), a mesh method needs TUN/IP management
  the panel does not have, and each added method multiplies the binary/checksum/
  test surface. Deferred deliberately, one line each in the PRD non-goals.
- Not a UX redesign. The wizard gains exactly one new method card and forms.

## Goals

- G1: `RATHOLE` works end-to-end through the real layer stack: schema accepts
  valid configs and refuses malformed ones; generated TOML and argv are what the
  runtime receives; deploy/stop/remove lifecycle is clean.
- G2: Secrets (the per-service token) live only in the 0600 TOML file and in the
  redaction set; never in argv, units, or logs.
- G3: Installer installs `rathole` for amd64+arm64 with pinned SHA-256, same
  policy as backhaul/gost/xray.
- G4: Bilingual UI: en + fa catalogs gain RATHOLE strings together; wizard
  builds a payload that the API accepts.
- G5: Gates honest: `npm run lint` exits with 0 warnings; the target-payload
  suite distinguishes "target unreachable" (SKIP) from "tree differs" (FAIL).
- G6: Full gate order passes: version:check, lint, typecheck, unit suites
  (83/83 ok or skipped-with-reason), build.

## Non-goals

- No new method beyond RATHOLE in 1.4.0.
- No new npm dependency (TOML emission uses the same `smol-toml` already used
  by backhaul/frp builders; argv via existing builders).
- No schema/API break: existing TunnelConfig rows unaffected (discriminated
  union gains one member).
- No VPS-only claims (real-VPS evidence tasks remain open as before).

## Constraints (verbatim from AGENTS.md)

- All npm commands from `xistance-panel/`; build only with `TURBO_DISABLE=true`.
- Bump versions only via `node scripts/version.mjs minor` (no `--commit` in this pass; commit happens once, after gates).
- Update `en` and `fa` catalogs in the same edit.
- New tunnel inputs go through the security funnels; secrets never in argv;
  config files 0600.
- `.github/workflows/release.yml` stays LF.
- Never commit `tunnels/` runtime data, `.data/`, or generated Prisma client.

## Approaches considered

| Approach | Trade-off | Verdict |
|---|---|---|
| A. RATHOLE as a first-class method (TOML builder + engine plan + wizard) | Adds one binary to install.sh; full 8-layer stack per layer order | **Chosen** — mirrors frp exactly, perf/LRAM gap is real, smallest new surface for the value |
| B. Skip new methods; only fix bugs + cleanup lint | Cheapest, but leaves the perf gap the user asked to close | Rejected — user asked for new methods |
| C. Add RATHOLE + wstunnel + hysteria2 in one pass | 3x binary pinning, 3x checksum surface, 3x test evidence, deadline risk, and WS/QUIC transports already exist | Rejected for 1.4.0; wstunnel/hysteria2 named as 1.5.0 candidates |
| D. Replace frp with rathole (migrate existing FRP tunnels) | Breaking change to stored configs + live tunnels | Rejected — additive only, no migration |

## The design (how)

### Layer stack (fixed order, from xistance-tunnel-method-implementation skill)

1. `packages/types/src/index.ts`: add `RATHOLE: "RATHOLE"` to `TunnelMethod`,
   `TunnelMethodSchema`, a `RatholeConfigSchema`, and a `TunnelConfigSchema`
   discriminated-union member `{ method: z.literal(TunnelMethod.RATHOLE),
   rathole: RatholeConfigSchema }`.

   Schema shape (frp-like split, so one tunnel drives both processes):
   - `serverBindAddr` hostLikeAddress default `0.0.0.0` (control port listen)
   - `bindPort` int 1..65535 (control port; clients connect here)
   - `nodelay` boolean default true
   - `transport`: enum `notls` | `noise` default `noise` (Noise protocol;
     self-contained, no certs). Noise needs no cert fields.
   - `services`: non-empty array of:
     - `name` `/^[a-zA-Z0-9._-]{1,64}$/` (TOML key, also used in systemd unit
       suffix safety)
     - `bindAddr` hostLikeAddress default `0.0.0.0` (foreign exposure port host)
     - `bindPort` int 1..65535
     - `localAddr`: bare `host:port` token validated by a listen-address regex
       (same shape as IcmpConfigSchema.listenAddr: `:PORT`, `IP:PORT`,
       `HOST:PORT`) — rathole takes it as ONE token
     - `token` string min 1 max 256, printable ASCII only
   - Rationale for the same required-pair lessons already applied to
     GOST/SSH/DIRECT: reject addresses that silently change meaning. Every
     address field uses `hostLikeAddress`; `localAddr` is one token.

2. `packages/tunnel-core/src/config/rathole.ts`: pure builders
   `buildRatholeServerConfig(c: RatholeConfig): string` and
   `buildRatholeClientConfig(c: RatholeConfig, serverHost: string): string`
   emitting TOML via `smol-toml` (already a devDependency; backhaul/frp use it).
   Server: `[server] bind_addr`, `[server.services.<name>] token, bind_addr`.
   Client: `[client] remote_addr`, `[client.services.<name>] token, local_addr`,
   `nodelay`. No I/O. No tokens in the return of any argv builder: argv is
   `["rathole", "<cfgPath>"]` — the planner drops the leading token and
   substitutes the resolved binary path, like other methods.

3. `packages/tunnel-core/src/engine.ts`: `ensureBinaries` adds
   `add(spec.serverNode, "rathole"); add(spec.clientNode, "rathole")` (skip a
   node that has no service role? both always participate: server exposes,
   client dials). `buildPlan` gains `case "RATHOLE": return this.planRathole(...)`
   writing `<cfgDir>/rathole-server.toml` and `rathole-client.toml` with mode
   0o600, processes named by role, same unit naming. Exhaustiveness switch keeps
   the compile-time guarantee.

4. `apps/web/src/lib/tunnels.ts`: `extractPort` gains `case "RATHOLE": return
   config.rathole.services[0]?.bindPort ?? config.rathole.bindPort` — wait,
   primary exposure = first service bindPort; fall back null. Add `"token"`
   coverage already present via `CONFIG_SECRET_FIELDS` (name-based, verified by
   `test-secret-redaction.ts` — add a rathole case there instead of expanding
   the set).

5. `apps/web/app/[locale]/(app)/tunnels/new/tunnel-wizard.tsx`: RATHOLE branch in
   method selection (icon/desc from `methods.RATHOLE*`), a services editor
   (add/remove rows: name, bindAddr, bindPort, localAddr, token) reusing the
   existing form-row patterns, payload builder producing
   `{ method: "RATHOLE", rathole: {...} }`, and validation messages keyed
   `tunnels.rathole.*`.

6. `packages/i18n/messages/en.json` + `fa.json`: all new keys, same edit.

7. `scripts/test-rathole.ts` (new focused suite: schema accept/refuse, generated
   TOML exact-content assertions, lifecycle through a real engine with injected
   process handle, secret-never-in-argv assertion, no leaked temp files) and
   register it in `scripts/run-all-tests.ts`; extend
   `scripts/test-method-matrix.ts` with a RATHOLE row; extend
   `scripts/test-secret-redaction.ts`, `scripts/test-icmp-wizard-contract.ts`-style
   wizard/import contract test if one exists for other methods (check
   `scripts/lib/method-contract.ts` usage).

8. `scripts/install.sh`: install rathole for `$GO_ARCH` with pinned
   `RATHOLE_VERSION` + `BIN_SHA256[rathole_${GO_ARCH}]` entries (verify the real
   published digests before pinning; if a digest cannot be verified on this
   host, the entry is left with a placeholder and the task stays open — never
   invent a hash), same bilingual info/ok/warn log lines and mirror override
   policy as backhaul.

9. Docs: `README.md` + `README_FA.md` method table + install binary list;
   `tunnels/examples/` gets `rathole-server.toml`/`rathole-client.toml` generated
   only if other methods ship samples there (check dir). Method count in
   AGENTS.md files ("10 methods" -> "11 methods") is a doc-truth fix.

### Hardening pass (independent of RATHOLE, parallelizable)

- H1 `scripts/run-all-tests.ts` / `test-target-runs-shipped-payload.ts`: when a
  target container is unreachable or has no `/opt/xistance/current`, report
  SKIP with the reason ("target not reachable on this host"), keeping FAIL for a
  real tree mismatch. Skips stay visible in the run summary count.
- H2 lint: remove the 29 warnings (dead `eslint-disable` directives, unused
  locals/imports incl. `engine.ts:834` `now`), keeping `@typescript-eslint`
  rules untouched otherwise. No behavior change.
- H3 confirm no other suite reports FAIL-for-environment; record evidence.

## What's left to the builder

- Exact TOML key names above; test names per suite; precise wizard form layout
  (reuse existing frp/backhaul service-row component if one exists).
- Real rathole binary verification (download, sha256, run `rathole --help`)
  belongs to the real-binary evidence track, marked as not-run in 1.4.0 if the
  host cannot execute it (mirrors `realBinary: false` honesty in
  test-method-matrix.ts).
- Version bump to 1.4.0 via `node scripts/version.mjs minor` (no --commit).

## File map

| File | Change |
|---|---|
| `packages/types/src/index.ts` | +RATHOLE enum/schema/union |
| `packages/tunnel-core/src/config/rathole.ts` | new: pure TOML builders |
| `packages/tunnel-core/src/index.ts` | export builders |
| `packages/tunnel-core/src/engine.ts` | ensureBinaries + planRathole + dispatch |
| `apps/web/src/lib/tunnels.ts` | extractPort case |
| `apps/web/app/[locale]/(app)/tunnels/new/tunnel-wizard.tsx` | RATHOLE UI + payload |
| `apps/web/app/[locale]/(app)/tunnels/[id]/*` (if per-method detail view exists) | RATHOLE read-only config display, if the pattern exists |
| `packages/i18n/messages/en.json`, `fa.json` | keys together |
| `scripts/test-rathole.ts` | new suite |
| `scripts/run-all-tests.ts` | register suite |
| `scripts/test-method-matrix.ts` | RATHOLE row |
| `scripts/test-secret-redaction.ts` | rathole token case |
| `scripts/install.sh` | pinned binary install |
| `scripts/test-target-runs-shipped-payload.ts` | SKIP semantics (H1) |
| lint-affected files (~15, H2) | remove warnings |
| `README.md`, `README_FA.md` | method list, binary list |
| `xistance-panel/AGENTS.md`, `packages/tunnel-core/AGENTS.md` | method counts |
| `docs/superpowers/specs/2026-12-01-rathole-and-hardening-design.md` | this file |

## Acceptance evidence

- `node scripts/version.mjs minor` then version:check green.
- lint: 0 errors, 0 warnings.
- typecheck green; build green with `TURBO_DISABLE=true`.
- `TURBO_DISABLE=true npx tsx scripts/test-rathole.ts` green with mutation check
  (one mutation run: break the TOML builder, confirm failure, restore).
- run-all-tests: 83 pre-existing suites keep their status + new suite ok +
  target-payload suite returns SKIP-with-reason instead of false FAIL.
- Redaction test proves the rathole token is masked in backup export.
- `ps`-style check: no rathole argv contains the token.