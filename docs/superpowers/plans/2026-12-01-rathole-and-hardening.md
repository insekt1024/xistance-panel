# Implementation Plan — RATHOLE + gate hardening (1.4.0)

Design: `docs/superpowers/specs/2026-12-01-rathole-and-hardening-design.md`
PRD: `.agent/prd/PRD-1.4-tunnel-methods-and-hardening.md`
Date: 2026-12-01 · Status: ready to execute

## Global builder rules (every phase)

- Run all npm from `E:\codes\Projects\Xistance-Tunnel\xistance-panel`. Always
  `TURBO_DISABLE=true` for builds/tests. Never `git commit` — the orchestrator
  commits once after all gates pass.
- EOL quirk: this host re-emits CRLF on edit. After editing a file, verify with
  `python -c "print(open(p,'rb').read().count(b'\r\n'))"`; restore the file's
  own EOL byte-wise if the count changed.
- Never put a secret in argv, a systemd unit, or a log. Tokens live only in the
  0600 TOML file inside the TunnelConfig.
- No new npm dependency; reuse `smol-toml` for TOML emission.
- i18n: `en` and `fa` catalogs are edited in the SAME step.
- Existing 10 methods: no behavior change. Existing task files stay as they are.

## Phase 0 — Version (do first, no commit)

- 0.1 `node scripts/version.mjs minor` (1.3.8 → 1.4.0, syncs the 7 version
  files, no --commit). Verify: `npm run version:check` green.

## Phase 1 — Types (leaf, unblocks all others)

File: `packages/types/src/index.ts`

- 1.1 Add `RATHOLE: "RATHOLE"` to `TunnelMethod` and to `TunnelMethodSchema`.
- 1.2 Add `const localAddrToken = z.string().regex(/^\[?[0-9a-zA-Z._-]+\]?:[0-9]{1,5}$/, ...)` — a bare `host:port` token (IPV4/IPV6-brackets/host + port). Reuse the exact regex style of `IcmpConfigSchema.listenAddr`.
- 1.3 `const RatholeServiceSchema = z.object({ name: z.string().regex(/^[a-zA-Z0-9._-]{1,64}$/), bindAddr: hostLikeAddress.default("0.0.0.0"), bindPort: z.coerce.number().int().min(1).max(65535), localAddr: localAddrToken, token: z.string().min(1).max(256).regex(/^[\x20-\x7e]+$/) })`.
- 1.4 `export const RatholeConfigSchema = z.object({ serverBindAddr: hostLikeAddress.default("0.0.0.0"), bindPort: z.coerce.number().int().min(1).max(65535), services: z.array(RatholeServiceSchema).min(1).max(32), nodelay: z.boolean().default(true), transport: z.enum(["noise","notls"]).default("noise") })`; export the inferred type.
- 1.5 Union member in `TunnelConfigSchema` right after XUI:
  `z.object({ method: z.literal(TunnelMethod.RATHOLE), rathole: RatholeConfigSchema })`.
- Verify: `npm run typecheck --workspace @xistance/tunnel-core` and
  `npm run typecheck` green.

## Phase 2 — Pure builders, i18n, wizard (parallel after Phase 1)

### 2A Config builder

- New `packages/tunnel-core/src/config/rathole.ts`. Two pure functions:
  - `buildRatholeServerConfig(c: RatholeConfig): string` → TOML:
    `[server] bind_addr = "0.0.0.0:2333"`, per service `[server.services.<name>] token, bind_addr = "<bindAddr>:<bindPort>"`.
  - `buildRatholeClientConfig(c: RatholeConfig, serverHost: string): string` → TOML:
    `[client] remote_addr = "<serverHost>:<bindPort>"`, per service `[client.services.<name>] token, local_addr`, `nodelay`.
  - Emit with `smol-toml` stringify (same import style as frp.ts/backhaul.ts).
  - No argv builder with the token. No secrets in comments.
- Export both from `packages/tunnel-core/src/index.ts` next to the existing
  builder exports.
- Verify: one runnable self-check inside
  `packages/tunnel-core/test/rathole-config.test.ts`-style plan? — no; the
  focused test suite comes in Phase 4. Do a direct assertion:
  `npx tsx -e "import {...} from './packages/tunnel-core/src/config/rathole.ts'; ..."` printing exact TOML and diffing against an expected string.
- Layer test: `npm run build --workspace @xistance/tunnel-core` green.

### 2B i18n (key names fixed here so Phase 2C does not wait)

Files `packages/i18n/messages/en.json` + `fa.json`, same edit:

```json
"methods": {
  "RATHOLE_title": "Rathole — high-performance reverse tunnel",
  "RATHOLE_desc": "Rust tunnel with per-service tokens; low RAM, higher throughput than frp."
}
"tunnels": {
  "rathole_bindPort": "Control port (clients connect here)",
  "rathole_serviceName": "Service name",
  "rathole_serviceBind": "Public address:port",
  "rathole_serviceLocal": "Local address:port",
  "rathole_token": "Service token",
  "rathole_transport": "Encryption",
  "rathole_nodelay": "Low latency (TCP_NODELAY)",
  "rathole_errors": {
    "nameFormat": "Service name must use letters, digits, dot, dash or underscore (max 64).",
    "localFormat": "Local address must look like 127.0.0.1:8000.",
    "duplicateName": "Service names must be unique.",
    "tokenFormat": "Token must be printable characters only."
  }
}
```

fa translations in the same shape (Persian).
- Verify: `npx tsx scripts/test-locale-parity.ts`-style parity suite passes
  (`scripts/test-locale-parity.ts` exists; also `test-readme-fa-parity.ts`).
- Layer test: `npm run build --workspace @xistance/i18n` green.

### 2C Wizard (needs Phase 1 only)

File `apps/web/app/[locale]/(app)/tunnels/new/tunnel-wizard.tsx`.

- Add RATHOLE to method selection (title/desc from `methods.RATHOLE_*`).
- A services editor: add/remove rows for name, bindAddr, bindPort, localAddr,
  token; duplicate-name + token-format validation using `tunnels.rathole_errors.*`.
- Payload builder emits
  `{ method: "RATHOLE", rathole: { serverBindAddr, bindPort, services, nodelay, transport } }` matching `RatholeConfigSchema` exactly (no extra keys).
- Verify: `npm run build --workspace @xistance/web` with TURBO_DISABLE=true green;
  the existing wizard/api contract suite (any of
  `scripts/test-*-wizard*.ts`) stays green; the new method appears in the
  wizard when a method-count assertion exists.

## Phase 3 — Engine + web config access

File `packages/tunnel-core/src/engine.ts`:

- `ensureBinaries`: `add(spec.serverNode, "rathole"); add(spec.clientNode, "rathole")`.
- `buildPlan` dispatch: `case "RATHOLE": return this.planRathole(json);`
- `planRathole`: writes `<cfgDir>/rathole-server.toml` (mode 0o600) from
  `buildRatholeServerConfig`, `<cfgDir>/rathole-client.toml` (0o600) from
  `buildRatholeClientConfig(c, serverHost from spec)`; processes
  `xt-<id>-rathole-server` / `xt-<id>-rathole-client`, argv `[rathole, cfgPath]`
  ONLY; unit text via `sanitizeUnitText`; same lifecycle/stop/remove code paths
  as the other methods; exhaustiveness of the switch preserved.

File `apps/web/src/lib/tunnels.ts`:

- `extractPort`: `case "RATHOLE": return config.rathole.services[0]?.bindPort ?? null;`
- `describeIssue`: no new paths (Zod defaults are handled already). Confirm the
  rathole ZodError messages render as the existing operator-sentence mapping.

- Verify: `npm run typecheck` green + `npx tsx scripts/test-optimizations.ts` green.

## Phase 4 — Tests + matrix + registration

- New `scripts/test-rathole.ts` (pattern: copy an existing multi-method suite
  such as `scripts/test-backhaul.ts` or `scripts/test-frp.ts`, minimal):
  1. schema accepts a valid rathole tunnel config (server + 3 services).
  2. schema rejects: services empty, duplicate-name without app error but schema level: bad `localAddr`, non-ASCII token, port 0/65536.
  3. builders produce exact TOML (golden string) for a fixed config.
  4. builders contain the token ONLY in the file output; argv never.
  5. engine lifecycle: deploy on an injected process handle with a fake binary
  → creates both config files 0600, both unit files sanitized; stop kills both.
  6. `extractPort` returns the first service bindPort.
- Register in `scripts/run-all-tests.ts`.
- `scripts/test-method-matrix.ts`: RATHOLE row with plan lines + `realBinary: false`
  (same honesty convention as the other rows) and a rathole config-file line.
- `scripts/test-secret-redaction.ts`: rathole token masked in backup export.
- Mutation check: temporarily break `buildRatholeClientConfig` (swap local_addr
  for bind_addr), confirm `test-rathole.ts` FAILS, restore, confirm green.
- Verify: `TURBO_DISABLE=true npx tsx scripts/test-rathole.ts` green.

## Phase 5 — Installer

File `scripts/install.sh` (and any `scripts/stage-*` mirror that lists binaries):

- Read the pinned version and per-arch SHA-256 for rathole from the upstream
  release manifest with `curl` (check both `x86_64-unknown-linux-gnu` and
  `aarch64-unknown-linux-gnu`). If a digest cannot be verified on this host,
  leave a `# TODO: verify` placeholder and report it — inventing a hash is a
  hard failure.
- Install into the panel bin dir like backhaul/gost, bilingual ok/warn lines,
  mirror override preserved.
- Verify: `npx tsx scripts/test-foreign-native-bins.ts` and
  `bash scripts/test-release-installer.sh` green (or unmodified-fail explained).

## Phase 6 — Gate hardening

- `scripts/test-target-runs-shipped-payload.ts`: when a target container is
  unreachable or `/opt/xistance/current` cannot be read, print
  `SKIP ... (target not reachable on this host)` and count as skip, keeping FAIL
  for an actual tree mismatch. Skips visible in the summary line.
- Lint: clear all 29 warnings in `npm run lint` output (dead eslint-disable
  directives in 6 config files, unused imports/locals in engine.ts:834,
  run-all-tests.ts:311, and the script suite). No rule changes, no behavior
  changes.
- Verify: `npm run lint` → 0 errors, 0 warnings.

## Phase 7 — Docs

- `README.md` + `README_FA.md`: add RATHOLE to the methods table + the
  installer binary list, same edit.
- `tunnels/examples/`: add `rathole-server.toml` and `rathole-client.toml`
  copies of the builder output (check the dir's existing naming convention).
- Method count in `xistance-panel/AGENTS.md` and
  `packages/tunnel-core/AGENTS.md` headers: 10 → 11.
- Verify: `npx tsx scripts/test-readme-fa-parity.ts`,
  `scripts/test-release-docs.ts` green.

## Phase 8 — Full gates (orchestrator runs, not delegated)

1. `npm run version:check`
2. `npm run lint`
3. `npm run typecheck`
4. `TURBO_DISABLE=true npx tsx scripts/run-all-tests.ts` (83 pre-existing suites keep status; rathole suite ok; target-payload SKIP)
5. `TURBO_DISABLE=true npm run build`
6. On all green: single Conventional Commits commit
   `feat(tunnels): add RATHOLE method and harden verification gates for 1.4.0`
   (user's hard gate: nothing is committed before this point).

## Done means

- All phases above carry their own verification output pasted in the report.
- Un-passed items: any rathole install.sh digest that could not be verified, and
  the real-binary evidence (`realBinary: false` until a rathole binary is run).