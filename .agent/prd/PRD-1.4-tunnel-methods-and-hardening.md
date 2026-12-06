# PRD-1.4 — RATHOLE tunnel method + gate hardening

Status: Active (planning complete 2026-12-01) · Owner: maintainer · Target: 1.4.0
Design: `docs/superpowers/specs/2026-12-01-rathole-and-hardening-design.md`

## 1. Objective

Add `RATHOLE` as the 11th tunnel method of Xistance Panel, following the fixed
layer stack (types → config → engine → web config access → wizard → i18n →
tests → installer → docs), and harden the verification gates so a green run is
an honest green.

## 2. Audience

Operators of Iran↔Foreign reverse tunnels on small VPSes (1 GB RAM class) who
need a lighter, faster multi-service reverse tunnel than frp; existing panel
users who must lose nothing.

## 3. Success metrics

- RATHOLE deploys as a systemd unit pair on Linux and as child processes on WSL;
  stop/remove reconcile cleanly (existing engine invariants hold).
- A malformed RATHOLE config returns ONE operator-actionable sentence (naming
  method + field + remedy) at the API layer, never a raw ZodError dump.
- The per-service token appears in no argv, unit file, log line, or backup
  export; it exists only in the 0600 TOML file.
- `npm run lint`: 0 warnings (from 29).
- run-all-tests: target-payload suite SKIPs with a reason when target
  containers are unavailable (was a false FAIL).
- 83 pre-existing suites keep their status; new suite green; mutation check
  fails as intended.

## 4. Competitive landscape (research 2026-12-01, awesome-tunneling + ossalt)

Candidates considered: rathole (Rust, TOML split config, low RAM, Noise
protocol), wstunnel (WS/HTTP2 camouflage), chisel (HTTP), easytier (mesh
SD-WAN), hysteria2/hysteria (QUIC), sish. WS/QUIC transports already exist in
backhaul/xray; mesh needs TUN management the panel lacks; chisel passes secrets
via URL/argv (banned pattern). rathole is the only candidate whose config model
(one TOML per role, token in file) matches the panel's existing builders with
zero new abstractions. wstunnel/hysteria2 recorded as 1.5.0 candidates.

## 5. Core features

- F1 Schema: `RatholeConfigSchema` (server/control, one or more services with
  name/bindAddr/bindPort/localAddr/token, nodelay, transport ∈ {noise, notls}).
- F2 TOML builders, pure, no I/O.
- F3 Engine: binaries preflight, planRathole, deploy/status/stop/remove.
- F4 Web: wizard create/edit for RATHOLE (services table), extractPort,
  redaction by field name.
- F5 i18n en + fa, same edit.
- F6 Installer: pinned rathole binary, amd64 + arm64, SHA-256 per arch, bilingual
  installer output.
- F7 Tests: focused suite + method-matrix row + secret-redaction case +
  registered in run-all-tests.
- F8 Docs: README/README_FA tables, examples, AGENTS.md method counts.
- F9 Hardening: SKIP-vs-FAIL semantics, lint 0 warnings.

## 6. Security

- Same security funnels: `filterExtraArgs` allowlist untouched (no new argv
  args at all for this method), `sanitizeUnitText` for unit text, config file
  0600, tokens in `enc`-wrapped TunnelConfig rows + masked on every export path.
- No secrets in argv: process argv is `[rathole, <cfgPath>]` only.
- Rate limit / SSRF funnel untouched (no URL fetch in this method).

## 7. Prerequisites

- repo at HEAD, `npm run build:packages` current, Docker optional (target-payload
  suite must SKIP when unavailable), real-binary check `realBinary: false` until
  a rathole binary is executed on the host.

## 8. Assumptions & dependencies

- rathole release tags and published SHA-256 remain fetchable; if not, the
  install.sh pin is left open as a placeholder and the task stays unpassed
  (never invent a hash).
- Users re-create tunnels; no automatic FRP→RATHOLE migration.

## 9. Non-goals (explicit)

- No wstunnel/hysteria2/mesh method in 1.4.0.
- No frp removal, no stored-config migration.
- No UI redesign; no new npm dependency.

## 10. Loop pre-launch record (OMH ulw-loop)

- Start SHA: `9d5869b` (working tree carries in-progress rathole layers 1-6, preserved untouched).
- Finish line: one command — `cd xistance-panel && npm run version:check && npm run lint && npm run typecheck && TURBO_DISABLE=true npx tsx scripts/run-all-tests.ts && TURBO_DISABLE=true npm run build` — exits 0, and every task in `.agent/tasks-1.4.json` has `passes: true`.
- Fence (may not be weakened): `scripts/run-all-tests.ts` runner, `scripts/lib/`, all existing `scripts/test-*` suites and helpers, eslint config, `scripts/version.mjs`, CI workflows. Adding a new suite under `scripts/` is allowed; modifying an existing suite's assertions is not.
- Judge: a delegated reviewer subagent (not the builder) reruns the gates and the fence steps and reads the diff.
- Retry cap: 3 judged failures per task, then re-plan once from the ledger alone.
- Self-modifying: none (no gate/instruction files in the edit set).
- Failure check: all items clear (finish line is a command; judge assigned; fence listed; no mid-run questions — the rathole hash question resolves in T6 by evidence or leaves T7 unpassed).

## 11. Risks

- smol-toml output shape surprises → mitigated by exact-content assertions in
  the focused suite.
- Real-binary drift (upstream config change) → version pinned in install.sh;
  upgrade path documented.