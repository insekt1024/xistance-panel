# i18n namespace fix — HYSTERIA2 wizard labels (2026-12-04)

## Defect

16 HYSTERIA2 keys were added to `packages/i18n/messages/{en,fa}.json` inside the
method-description namespace (next to `HYSTERIA2` / `HYSTERIA2_DESC`) instead of
`wizard`. `tunnel-wizard.tsx` reads them with `useTranslations("wizard")`, so
next-intl's production fallback printed raw key paths for every HYSTERIA2 field
label on wizard step 3.

## Fix

- Relocated all 14 label/hint/error keys into `wizard` in BOTH catalogs.
- `wizard.hysteria2Password` .. `wizard.hysteria2ObfsPasswordRequired` (16 keys).
- `HYSTERIA2` / `HYSTERIA2_DESC` remain in the method-name namespace.

## Verification (observed)

- `node -e JSON.parse` both catalogs: valid; `wizard.hysteria2Password` = "Auth password" (en) / "گذرواژه احراز هویت" (fa); zero hysteria2 leftovers at top level.
- EN/FA wizard hysteria2 key sets identical (16 = 16, no en-only/fa-only).
- Keys used by `tunnel-wizard.tsx` (grep) == keys provided by catalogs.
- Served-surface: standalone server rebuild (TURBO_DISABLE=true npm run build, rc=0) then
  `curl -s http://172.19.0.1:3210/en/login` — embedded client catalog contains
  `"wizard":{"title":"Create a tunnel",...,"hysteria2ListenPort":"Listen port","hysteria2Obfs":...}`
  (keys nested under `wizard` in the payload shipped to the browser).
- API login on the rebuilt server: `POST /api/auth/login` → `200 {"ok":true}`.

## Env notes (standalone serving, per AGENTS)

- Standalone needs env passed explicitly: `PORT` + `DATABASE_URL` are not enough —
  `JWT_SECRET` comes from `apps/web/.env.local`; source it when starting the
  standalone server, otherwise login returns 500 (`JWT_SECRET is not set`).
- `prisma generate` fails with EPERM while any process holds
  `query_engine-windows.dll.node` — stop old standalone servers before rebuilding
  (pids found via `Get-CimInstance Win32_Process -Filter "Name='node.exe'"`).

## Not verified (environment-blocked)

- Interactive served-surface walk of wizard steps 2-4 for HYSTERIA2 at desktop and
  mobile width: the browser harness tab intermittently reports
  `document.visibilityState === "hidden"` and collapses layout (all rects 0),
  which makes clicks hit hidden duplicate trees. Evidence pre-fix was captured in
  session history; re-run when the browser window is foregrounded.