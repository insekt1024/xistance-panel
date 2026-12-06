# PRD-1.5 — HYSTERIA2 tunnel method + release-parity close-out + optimizations

Status: Active (planning started 2026-12-02) · Owner: maintainer · Target: 1.5.0
Supersedes nothing; sibling feature PRDs: `PRD-1.4-tunnel-methods-and-hardening.md`
Research input: Hysteria2 release facts (delegated task, facts recorded below when confirmed)

## 1. Objective

Add `HYSTERIA2` as the 12th tunnel method of Xistance Panel following the fixed
layer stack (types → config → engine → web → wizard → i18n → tests → installer →
docs), close out the remaining 1.4 gate items (Docker-SKIP semantics, full green
run), and land a bounded optimization/bugfix pass with mutation-proven tests.

## 2. Audience

Operators crossing heavily throttled and lossy links (Iran↔Foreign on congested
routes) where TCP-based tunnels (frp, gost, xray) collapse but a QUIC-based,
BRUTAL-congestion-control proxy stays usable. Existing panel users must lose
nothing: every current method keeps its exact behavior.

## 3. Success metrics

- HYSTERIA2 deploys as a systemd unit pair on Linux and as child processes on WSL,
  reusing engine invariants (stop/remove/reconcile).
- The auth password, obfs password, and TLS key exist only in a 0600 YAML file;
  they appear in no argv, unit file, log line, or backup export (redaction
  masks them by field name, including nested arrays).
- `scripts/test-hysteria2.ts` passes and is registered in `run-all-tests.ts`.
- `scripts/test-method-matrix.ts` lists HYSTERIA2 with expected suite.
- Target-container suites SKIP with a printed reason when Docker is unavailable
  (was a false FAIL; closes 1.4 task T11).
- Full gate run: `version:check` → `lint` (0 problems) → `typecheck` →
  `run-all-tests` → `build` all exit 0 (closes 1.4 task T12), excluding the
  release-parity suites that are BLOCKED on a user-authorized release cut.
- Bilingual: every new string exists in both `en.json` and `fa.json`.

## 4. Competitive landscape (to confirm from research, never invent)

QUIC-based candidates: hysteria2 (apernet), tuic, naiveproxy. Selection criteria
from PRD-1.4 §4: one binary serving both roles, config-file-only secrets
(never argv), small binary, maintained upstream with published checksums.
Record confirmed facts here; mark anything unconfirmed as `unconfirmed`.

## 5. Core features

- F1 Types: `Hysteria2ConfigSchema` (server: listen host/port, TLS mode
  {selfsigned, cert_files, acme}, obfs type/password, auth password, bandwidth
  up/down, masquerade; client: server host/port, auth, obfs, bandwidth, outbound
  {socks5, http}).
- F2 Config builders: pure, no I/O, YAML per role written 0600; argv is the
  binary plus `-c <path>` only (same invariant as rathole).
- F3 Engine: `planHysteria2` + preflight + `HYSTERIA2` dispatch wiring + exports.
- F4 Web: wizard create/edit for HYSTERIA2, `extractPort`, secret-field redaction
  additions to `CONFIG_SECRET_FIELDS`.
- F5 i18n en + fa, same edit.
- F6 Tests: focused suite (config exactness, control-char rejection,
  secrets-never-in-argv plan, redaction of nested YAML structures),
  method-matrix row, secret-redaction case, `run-all-tests` registration.
- F7 Installer: pinned hysteria2 binary, amd64 + arm64, SHA-256 from upstream
  published checksums only, bilingual installer output, `XT_ALLOW_UNVERIFIED_BIN`
  refusal behavior unchanged.
- F8 Docs: README.md + README_FA.md method tables, `tunnels/examples/` sample,
  AGENTS.md method counts (11 → 12).
- F9 Release parity close-out (BLOCKED on user authority): rebuild amd64/arm64
  artifacts at the worktree version, regenerate release manifest, commit version
  bump. Not to be started inside an unauthorized cycle.
- F10 Optimization pass (bounded): findings-driven bugfixes from the gate run,
  each with one mutation-proven check; no speculative refactors.

## 6. Security

- Secrets never in argv; 0600 config files; `SSHPASS`-class env handling unchanged.
- Redaction by field NAME at any depth (existing `redactTunnelConfig` recursion
  already covers nested arrays; new YAML fields still produce nested objects, so
  new field names must be added to `CONFIG_SECRET_FIELDS`).
- TLS: support file-based cert/key (bring-your-own) and self-signed generation
  off by default; ACME (alias) documented as opt-in with the operator's own certs.
- Binary trust: upstream-pinned SHA-256 only; refuse download without a pin
  unless `XT_ALLOW_UNVERIFIED_BIN=1`.

## 7. Out of scope

- NaiveProxy/Tuic/wstunnel (recorded as future candidates).
- TUN/TPROXY modes (panel has no TUN management).
- Release publication (user-authorized separate action).

## 8. Verification plan

Per-method gate: `npm run version:check` → `npm run lint` → `npm run typecheck`
→ `TURBO_DISABLE=true npx tsx scripts/test-hysteria2.ts` → `scripts/test-secret-redaction.ts`
→ `scripts/test-method-matrix.ts` → `TURBO_DISABLE=true npm run build`.
Mutation check: temporarily break one assertion per changed invariant
(config content, redaction, matrix row) and confirm the suite fails, then restore.

## 10. Confirmed Hysteria2 release facts (TASK-84; source URLs recorded, no invented values)

- Upstream repository: `HyNetworks/hysteria`.
- Latest release tag at time of research: `app/v2.14.0` (published 2026-11-15),
  retrieved from `https://api.github.com/repos/HyNetworks/hysteria/releases/latest`.
- Release assets are raw, uncompressed binaries; the Linux ones are named
  `hysteria-linux-amd64` and `hysteria-linux-arm64` (asset URL:
  `https://github.com/HyNetworks/hysteria/releases/download/app/v2.14.0/hysteria-linux-amd64`).
  This naming is why the installer cannot reuse the extract-and-find path and
  copies the binary directly, then renames it to `$BIN_DIR/hysteria`.
- Upstream-published SHA-256 digests (as pinned in `scripts/install.sh`
  `BIN_SHA256`, fail-closed):
  - `hysteria_amd64 = fc25edff9948708cb00a4ff01f3bccde677660aca050133bb1ad46c6860362d2`
  - `hysteria_arm64 = e7c52241299fe85aba11e9d36e85d8d88ddbb5799ac0e33d272219d20e313bab`
- Config schema source: upstream config reference at `https://hysteria.network/docs/`
  (server `listen/tls/auth/obfs/bandwidth/masquerade/ignoreClientBandwidth/speedTest`,
  client `server/auth/forward`); server YAML keys confirmed against the panel's
  own `Hysteria2ConfigSchema` and round-tripped in `scripts/test-hysteria2.ts`.
- Same `hysteria` binary serves both sides: `hysteria server -c <path>` and
  `hysteria client -c <path>`; no secret ever enters argv.
- Other install channels exist (`bash <(curl -fsSL https://get.hy2.sh/)`, docker
  image `tobyxdd/hysteria`); the panel pins digests instead of trusting them.

## 11. Acceptance criteria (task-level)

1. All layers F1–F8 merged; suites green; mutation checks pass.
2. No secret value appears in any argv/unit/log/export surface (proven by test).
3. Docker-unavailable target suites SKIP with reason (T11 closed).
4. `npm run lint` reports 0 problems; `typecheck` exit 0.
5. Bilingual docs rows present; AGENTS.md counts correct.
6. Release parity left explicitly BLOCKED with a user decision pending (F9).
## 12. Status log (2026-12-04)

- HYSTERIA2 fully wired: core, engine, wizard, import dialog, installer, docs,
  i18n, tests, method matrix, redaction. Per-method suites green
  (test-hysteria2 38/38, secret-redaction 65/65, method-matrix 66/66,
  locale-parity 15/15).
- Bug fixed: 16 wizard HYSTERIA2 i18n keys sat in the method-description
  namespace and rendered as raw key paths on wizard step 3; relocated into
  `wizard` in en.json + fa.json; embedded served catalog re-verified
  (`.agent/evidence/i18n-hysteria2-fix.md`).
- Gates: version:check 7/7, lint 0 problems, typecheck rc=0, docs:check passed,
  build rc=0 (standalone), full `run-all-tests` re-running in background.
- Open: interactive wizard walk steps 2-4 at mobile width is environment-blocked
  (browser tab visibilityState flips to hidden, layout collapses); release-cut
  suites (F9) await the user's authorization decision.

## 13. Unit-suite regression fixes (2026-12-04, later pass)

Three of the five `run-all-tests` failures were real regressions, not release
gating, and are fixed (`.agent/evidence/unit-regressions-fixed.md`):

- `test-forward-reconcile.ts` — TDZ `ReferenceError: cannot access 'statuses' before
  initialization` from a stray `void statuses;` left by an earlier mutation probe;
  deleted, `26 passed 0 failed`.
- `test-ssrf-guard.ts` — environment, not product: this host resolves
  `example.com` to 198.18.0.121 (benchmark range) which the guard must block.
  The FQDN case now resolves first and SKIPs (with the observed reason) when
  the resolver is the cause; `116 passed 0 failed 1 skipped`.
- `test-real-binary-evidence.ts` — ledger partition gap: `RATHOLE` and
  `HYSTERIA2` were in neither list. Both recorded as not-proved-with-real-binary
  (honest, config asserted only); `157 passed 0 failed`.

Remaining two failures (`test-release-manifest-freshness.ts`,
`test-release-version-commit-parity.ts`) are release-cut readiness findings
requiring a fresh one-build release of every arch; user authorization pending.
Gates re-run after fixes: version:check 7/7, lint 0 problems, typecheck rc=0,
docs:check green.

## 14. Served-surface UI verification (2026-12-04, browser)

Verified on standalone build (`apps/web/.next/standalone`, port 3210, desktop 1280+ and mobile 375x667 emulation):

- HYSTERIA2 wizard: all steps render; review preview masks password (`***`); no plaintext password in DOM (redaction holds on served surface).
- Import dialog: `deriveMethod` accepts `{name, method, config}` shape with HYSTERIA2; failed deploy (missing binary) correctly yields fail-closed message and autostart-off row.
- Mobile 375px horizontal overflow on `/en/tunnels/new` (`scrollWidth 504 > clientWidth 375`) traced to the 4-step wizard indicator (fixed `w-6` steps, no responsive labels). Fix: step label span now `hidden text-sm sm:inline` — labels collapse below sm, numbered circles remain. Re-measure after rebuild: TASK-90 (blocked on EBUSY rebuild, pid 17036).
- Dev-server (`next dev`) cannot verify on this host: Turbopack font module resolution fails offline (`Can't resolve '@vercel/turbopack-next/internal/font/google/font'`), returns 500 on every page. Use the standalone build for served-surface checks.

## 15. TUIC research — next-method candidate (2026-12-04, upstream facts)

Source: github.com/tuic-protocol/tuic releases (canonical continuation of EAimTY/tuic,
formerly apernet/tuic, whose release page now 404s) + fork github.com/Itsusinn/tuic.

- Canonical latest stable: `tuic-server-1.0.0` / `tuic-client-1.0.0`, released
  2023-06-08 (commit a299ef0 server, 640ae7d client). Rust rewrite, TUIC protocol v5,
  "not compatible with the old version" (0.8.5 was the old YAML-era release).
- Breaking changes vs tuic v4: new TOML config file format (v4 used YAML), CLI config
  input dropped, new keys `send_window`, `receive_window`, `task_negotiation_timeout`.
- Asset naming: `<crate>-1.0.0-<target-triple>` (+`.sha256sum` sidecar asset). Checksums
  published per asset; the sidecar files are the verifiable source (copied verbatim below).
- Fork candidate (actively developed): Itsusinn/tuic `v2.0.0-dev10`, 2026-10-29, 42
  assets incl. android + musl variants. dev-tag risk noted; not chosen as canonical pin.

Pins verified 2026-12-04 (sha256sum sidecars, tuic-protocol/tuic, tag tuic-server-1.0.0 /
tuic-client-1.0.0):

tuic-server-1.0.0:
- x86_64-unknown-linux-gnu   7cd85d8857cef7990ce067d8b48595e6532f0440522529d796d3a8b2f29e7b9f
- x86_64-unknown-linux-musl  adb808944ca829857bf408d2ee438a156e8171543dbbed3e94964b66b4135393
- aarch64-unknown-linux-gnu  0403ba2a5f3e463f000b5db897baad9f5d077ef304e0f8d537334b6e4c324f4a
- aarch64-unknown-linux-musl 6ac43186b5197afaf0bc707c1241f2b3931d61356fc8354807884b68861a4892

tuic-client-1.0.0:
- x86_64-unknown-linux-gnu   8224772f1f363ee94870ca7b341845096dc1a0c99916fe9319e330c2d32ed0e7
- x86_64-unknown-linux-musl  180c562691247a7feddf553706bc8fd5b5b9de3027154f94a767ea907a45e2de
- aarch64-unknown-linux-gnu  acc1490cc27e6cb770595a5ec344d09c8e0e72ee3ffdeb8546bf066533656020
- aarch64-unknown-linux-musl c29eaaf3bc05115acc7453ac26bacf9aff65211b1e8ca7f771b818248bec8601

Decision needed before wiring (next session): pin canonical 1.0.0 (2023, TOML, protocol
v5) vs Itsusinn v2.0.0-dev10 fork (active). Wiring itself is TASK-91; delegation research
for the wiring checklist died twice on delegation-server capacity (Bonsai-27B-Q1_0
rejected requests at ~30K tokens) — rerun checklist inline instead.

## 16. TUIC wiring checklist (HYSTERIA2 reference sites, grepped 2026-12-04)

Ordered sites; every edit must keep en+fa in sync and preserve fail-closed pin checks.

1. packages/types/src/index.ts:49 — add `TUIC: "TUIC"` to TunnelMethod enum; :65 — add to
   method tuple/list; ~:780 — add doc comment; ~:950 — add `method: z.literal(TunnelMethod.TUIC)`
   member + TUIC zod config schema (fields from pinned-tag example TOML, PRD §15).
2. packages/tunnel-core/src/config/tuic.ts (NEW) — TOML builders for server + client,
   mirroring config/hysteria2.ts (line 4 doc header).
3. packages/tunnel-core/src/binary.ts:128 — binary descriptor (name, url per arch, sha256
   fallback site). TUIC needs TWO binaries (tuic-server + tuic-client) — decide if descriptor
   array supports that or extend.
4. packages/tunnel-core/src/engine.ts:1062 + :1118 — the two switch sites (spec build +
   deploy path); add `case "TUIC":`.
5. apps/web/src/lib/tunnels.ts:289 — redaction/secret-field switch (config.tuic.users[].password,
   certificate paths).
6. tunnel-wizard.tsx — 5 anchor lines: 39 (method tuple), 176 (step/method state), 399 (form
   fields), 620 (buildConfig/local validation), 1749 (review preview) + ~51 adjacent hysteria2
   mentions spread across steps 1–4.
7. import-dialog.tsx:43 — method tuple in deriveMethod list.
8. packages/i18n/messages/en.json + fa.json — 18 wizard-namespace keys each for HYSTERIA2;
   mirror for TUIC under same namespace.
9. scripts/test-tuic.ts (NEW) — mirror scripts/test-hysteria2.ts (3 hy2 refs).
10. scripts/test-method-matrix.ts:50 (SUITE_FOR map), :166 (row entry), :201 (list).
11. scripts/run-all-tests.ts — register the new suite.
12. scripts/install.sh:73 (HYSTERIA2_VERSION default), :701-742 (per-arch download + pinned
    digest check) — TUIC version pins + 8 sha256 from PRD §15; fail-closed XT_ALLOW_UNVERIFIED_BIN
    behavior must match hysteria path.
13. tunnels/examples/tuic-server.toml + tuic-client.toml (NEW) — sample conventions from
    hysteria2-server.yaml / hysteria2-client.yaml.
14. README.md + README_FA.md — method table rows.
15. scripts/test-secret-redaction.ts — add TUIC secret fields (6 hy2 refs include redaction cases).

Gate order (unchanged): version:check → lint → typecheck → test-tuic.ts →
test-secret-redaction.ts → test-method-matrix.ts → TURBO_DISABLE=true npm run build.

## 17. TUIC 1.0.0 schema — source-verified, supersedes §15 format note

**Format correction (2026-12-05):** §15 recorded "TOML config" from the 0.8.x→1.0.0
release notes. The pinned source proves otherwise: `tuic-server/src/config.rs` and
`tuic-client/src/config.rs` (tags `tuic-server-1.0.0` / `tuic-client-1.0.0`) parse the
`-c` file with `serde_json::from_reader` and carry `#[serde(deny_unknown_fields)]` on
every struct. Therefore:

- The config is **strict JSON** — no `//` comments, no unknown keys, even though the
  tag README prints annotated JSON-with-comments examples. `example.toml` assets are
  absent from the tag repos (verified: 404s ×4), matching a JSON-only config path.
- Every key is either required or has a `#[serde(default = ...)]` — the builder may
  omit defaulted keys but must never emit keys absent from the struct.

**Server keys (`deny_unknown_fields`, from `config.rs`):** `server` (SocketAddr,
parsed; upstream default `[::]:443`), `users` (`HashMap<Uuid, String>` — UUID key,
password bytes value), `certificate` (PathBuf, optional), `private_key` (PathBuf,
optional), `congestion_control` (default "cubic"; enum cubic|new_reno|bbr), `alpn`
(default empty), `udp_relay_ipv6` (default false), `dual_stack` (default false),
`zero_rtt_handshake` (default false; 0-RTT replay-attack warning in upstream docs),
`auth_timeout` (Duration, default 3s), `task_negotiation_timeout` (Duration, default
3s; new in v5), `max_idle_time` (Duration, default 10s), `max_external_packet_size`
(usize, default 1500), `send_window` (u64, default 16777216), `receive_window` (u32,
default 8388608), `gc_interval` (Duration, default 3s), `gc_lifetime` (Duration,
default 15s), `log_level` (default "warn"; enum off|error|warn|info|debug|trace).

Note the struct defaults contradict the tag README text for `udp_relay_ipv6` and
`dual_stack` (README says true, struct says false): the builder writes explicit
values, so the panel's defaults (true/true) are what land on disk either way.

**Client keys (`relay` section):** `server` (String -> (host, port), required),
`uuid` (Uuid, required), `password` (bytes, required), `ip` (Option<IpAddr>, DNS
override), `certificates` (default empty), `udp_relay_mode` (default "native";
native|quic), `congestion_control` (default "cubic"), `alpn` (default empty),
`zero_rtt_handshake` (default false), `disable_sni` (default false), `timeout`
(default 8s), `heartbeat` (default 3s), `disable_native_certs` (default false),
`send_window` (u64), `receive_window` (u32), `gc_interval`, `gc_lifetime`. `local`
section: `server` (SocketAddr, default "[::]:1080"), `username`/`password`
(optional bytes), `dual_stack` (Option<bool>), `max_packet_size` (default 1500).
Top level: `relay`, `local`, `log_level`.

**Panel decision (TASK-91):** the schema collects ONE user pair (UUID + password,
min 8 chars) and the emitted configs duplicate it across `users` (server) and
`relay` (client), with `client.uuid === server.uuid` and matching passwords enforced
by a superRefine. Single user per tunnel: a multi-user TUIC install is a station-
class deployment, not this panel's scope (ponytail; revisit only if requested).

**§16 checklist correction:** item 13 changes from `tuic-*.toml` samples to
`tuic-server.json` + `tuic-client.json` (strict JSON); the emitted config file names
in the engine are `tuic-server.json` / `tuic-client.json`.
