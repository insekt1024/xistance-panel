# PRD-1.7 — Next-method research (2026-12-05) — NAIVEPROXY recommended, WSTUNNEL alternate

Status: Research record only · Owner: maintainer · Target: next feature cycle after TUIC lands
Nothing in this PRD is wired; it exists so the next cycle starts from fetched facts, not guesses.

## Candidate A — NAIVEPROXY (RECOMMENDED)

- Canonical repo: `klzgrad/naiveproxy`. Latest release: **v154.0.8037.49-5**, published 2026-10-22
  (release page + `api.github.com/repos/klzgrad/naiveproxy/releases/latest` both observed).
- Asset naming: `naiveproxy-<version>-linux-x64.tar.xz`, `-linux-arm64.tar.xz`, `-linux-arm.tar.xz`.
- Upstream-published SHA-256 (release assets, verbatim):
  - linux-x64 (amd64): `80214dfea1767f6ecf63a3a79dc9f48b203460f51abc609357fff48dd5844c7d`
  - linux-arm64: `8f4d917fa39a5d8cf1c17fc12ffd99ba84c015b62b43461d09cc074ca4114d8d`
  - linux-arm (armv7): `3a331f94bee43e220bb6124a7419ca61defdd3ac92954ee1af3b0dcbb3d9cc17`
- One binary both roles (Chromium-pattern proxy: client and server).
- Config model fits the panel invariant exactly: JSON config passed **positionally**
  (`naive /path/config.json`; `config.json` is the default name). Every config field
  maps 1:1 to a CLI flag but has string/array JSON values — credentials live in the
  file, never argv:
  - client: `{"listen": "socks://127.0.0.1:1080", "proxy": "https://user:pass@host"}`
    (also `quic://…`, and optional `--listen` userinfo auth on the local port)
  - server: `{"listen": "https://0.0.0.0:443", …}` with probe-resist/cert options;
    TLS cert source for the server role must be decided (bring-your-own cert paths,
    as HYSTERIA2 does) — operator-owned certs, no ACME in v1.
- Selection criteria from PRD-1.4 §4: one binary, secrets in 0600 file only, maintained
  upstream (Chromium-lineage, releases track Chromium minor versions), published
  per-asset checksums, no TUN management needed (socks/http/redir listen modes;
  `redir` needs iptables rules — OUT of scope, document only).

## Candidate B — WSTUNNEL (ALTERNATE, one unverified item)

- Canonical repo: `erebe/wstunnel` (NOT `wwqgtxx/wstunnel` — stale fork, last release v0.1.35).
- Latest release: **v11.1.0** (2026-10-19), GPG-verified, `checksums.txt` + per-asset digests.
- Assets: `wstunnel_11.1.0_linux_amd64.tar.gz` sha256
  `512edf4e7bb64fc133522220123514868fae75b5bae4124b53e396787276aa23`;
  `wstunnel_11.1.0_linux_arm64.tar.gz` sha256
  `148895f957a68be39e2b65d28c5f2065b9c58c4a0cfd48c560b2b3267f398464` (tar.gz archive,
  unlike rathole/hysteria/tuic — install path is extract-and-find).
- Value: tunnels TCP/UDP over WebSocket/HTTP2/WebTransport — camouflage behind a CDN
  that QUIC tunnels can't use.
- BLOCKER to resolve before any wiring: wstunnel's authentication model historically
  rides URLs/CLI (`ws://user:pass@…`, path-prefix restriction). The panel bans secrets in
  argv/URL. Unverified: whether v11 has a config-file path that holds credentials. If
  not, wstunnel is REJECTED under the existing security funnel and stays unwired.

## Rejected / parked (carried from PRD-1.4 §4, PRD-1.5 §7)

- chisel — credentials in URL/argv (banned pattern). easytier — needs TUN management.
- Itsusinn/tuic fork — dev-tag risk; canonical `tuic-protocol/tuic` 1.0.0 used instead.

## Next cycle scope (once TASK-91 closes)

Wire NAIVEPROXY through the fixed layer stack (types → config → engine → web → wizard →
i18n → tests → installer → docs) exactly as HYSTERIA2/TUIC were, with the caveats above.
wstunnel wiring only if its auth-in-file question resolves affirmatively.