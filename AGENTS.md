# AGENTS.md

Guidance for AI coding agents working in this repository.

## Project overview

React 19 + TypeScript + Vite single-page client for a warehouse management system. It talks to a separate backend REST API.

Key libraries: MUI (`@mui/material`, `@mui/x-data-grid`), PrimeReact, Redux Toolkit, React Router 7, Formik + Yup, Chart.js, `@react-google-maps/api`, jsPDF.

## Commands

| Task | Command |
|------|---------|
| Install deps | `npm install` |
| Dev server | `npm run dev` (Vite, default http://localhost:5173) |
| Build (type-check + bundle) | `npm run build` |
| Lint | `npm run lint` |
| Unit tests | `npm test` (Vitest, single run) |
| Single test file | `npx vitest run src/path/to/File.test.tsx` |
| Coverage | `npm run test:coverage` |

Before finishing a change, run the relevant tests, `npm run lint`, and `npm run build`.

## Environment

Configured via `.env` (git-ignored, never commit it or its values):

- `VITE_BACKEND_API_URL` – base URL of the backend API
- `VITE_GOOGLE_MAPS_API_KEY` – Google Maps key
- `VITE_GUEST_APP_BASE_URL` – optional, base URL put into SpotPointer guest QR links (e.g. `http://192.168.0.103:5173`; machine-specific, put it in git-ignored `.env.local`). Must not be a loopback host. The native mobile app parses the link (path + `#token=` fragment); falls back to the current page origin when unset.

Tests inject `VITE_BACKEND_API_URL=http://test.local/api` via `vite.config.ts`; tests that depend on `VITE_GUEST_APP_BASE_URL` set it with `vi.stubEnv` (a local `.env.local` is otherwise loaded by Vitest).

## CI/CD (Laboratory Work 4)

- CI: `.github/workflows/ci.yml` (lint `--max-warnings 0`, `tsc -b`, Vitest + coverage, build). Its `dist` artifact is built with a placeholder API URL and is never deployed.
- CD: Railway project `wms-lab4-test` (environment `production`), service `warehouse-web-test` → https://warehouse-web-test-production.up.railway.app. Railway's GitHub integration (branch `master`, **Wait for CI**) builds the `Dockerfile` from the commit with the service variables `VITE_BACKEND_API_URL=https://warehouse-backend-test-production.up.railway.app/api` and `VITE_GUEST_APP_BASE_URL=https://warehouse-web-test-production.up.railway.app`. No deploy tokens; PR deploys off. The TEST backend's `CORS_ALLOWED_ORIGINS` contains the web origin.
- `.github/workflows/web-smoke-test.yml` runs on Railway's `deployment_status`: waits until `/version.json` (written by the Dockerfile from `RAILWAY_GIT_COMMIT_SHA`) reports the deployed commit, then runs read-only checks (`.github/scripts/web-smoke-test.sh`).
- Never touch the `spotpointer-poc` project (`warehouse-web`, deployed manually with `railway up`).

## Project structure

```
src/
  api/          HTTP helpers (apiUrl, requestJson, HttpError) and API calls
  components/   UI grouped by kind: auth, buttons, cards, charts, data-pages,
                home-pages, lists, maps, navigation-menu, pop-ups, sections,
                tables, top-bar
  router/       createBrowserRouter config, layouts, ErrorPage
  store/        Redux store and slices (store/slices/*Slice.ts)
  test/         Vitest setup and shared fixtures
  utils/        Pure helpers (PDF generation, date operators, ...)
  typing.ts     Shared TypeScript types
```

## Conventions

- Components are function components in `.tsx`, one per file, PascalCase file names.
- Styles use CSS Modules co-located with the component (`Component.module.css`).
- Build backend URLs with `apiUrl()` / `requestJson()` from `src/api/http.ts`; don't hardcode hosts.
- Global state lives in Redux Toolkit slices registered in `src/store/store.ts`; use the exported `RootState` / `AppDispatch` types.
- Routes and role-based access are defined in `src/router/router.tsx` using `RequireAuth` (`allowedRoles`: `Warehouse Manager`, `Operator`, `Logistics Coordinator`). The logged-in user is persisted in `localStorage` under `user`.
- User-facing text is in Ukrainian; keep new UI strings consistent with it.

## SpotPointer integration (POC)

Backend contract lives in the backend repo (`warehouse-backend/.agent/POC_PROGRESS.md`). SpotPointer endpoints return RFC 9457 `ProblemDetail` errors with English `detail`; call them via `requestProblemJson()` / `jsonInit()` from `src/api/http.ts`, which surface `detail` in `HttpError.message`.

- **Floorplan editor (FE-1 / MAP-1)** — `/warehouse/:warehouseNumber/map` (Warehouse Manager; opened via the map button in the TopBar of `/warehouse/:n`). The grid floorplan is the **only** warehouse map model: the legacy node/edge map (`GET`/`PUT /map`, nav edges, background image, graph conversion) no longer exists in the backend or here — don't reintroduce it. API: `src/api/warehouseMap.ts`; UI: `src/components/maps/FloorplanEditor.tsx` (orchestrator) + `Floorplan*Panel`, `FloorplanInspector`, `ShelfInspector`, `BeaconInspector`, `FloorplanCanvas` (SVG grid); shared types `floorplanEditorTypes.ts`, undo/redo `useSnapshotHistory.ts`; pure draft logic + validation (mirrors backend rules): `src/utils/floorplanDraft.ts`.
  - Load: `GET /floorplan` + `GET /beacons`. A 404 from `GET /floorplan` means the warehouse has no map → blank 20×20 plan with `version: null` (not an error; `/beacons` is not read). An existing floorplan whose `GET /beacons` fails is a load error (never treated as an empty beacon set — saving it would delete the beacons). Storage places from `GET /rooms/{n}/storage-places` per WMS room.
  - Modes: Будівля (tiles `.FCWID`, entrance, grid size), Кімнати (room keys → WMS rooms), Стелажі та місця (shelves, slots `{place, x, y, level}`, create place via `POST /rooms/{n}/storage-places`), Маяки (ROUTING on walkable non-shelf cells; TARGET derived from its slot).
  - Save = one `PUT /floorplan` with `version` (`null` creates the map) and always the full `beacons` set; blocked while validation shows issues or beacon problems. 409 (stale version) → backend detail + reload hint. Unsaved changes are guarded (`useBlocker` in `WarehouseMapPage`, `beforeunload`).
- **FE-2 Start placement / FE-3 Start shipment** — `SpotTaskPanel` (`src/components/cards/`, prop `type: "PLACEMENT" | "SHIPMENT"`) is rendered in the "Отримання" and "Відвантаження" sections of `OrderProductLogisticsCard` on `/operations` (Operator). API: `src/api/spotTasks.ts`.
  - Shared flow: booking (legacy `GET /lot-bookings/warehouse`, required for both types) + quantity → `GET /spot-tasks?employeeId&status=IN_PROGRESS` pre-check (one IN_PROGRESS task per employee; blocks creation instead of leaving an orphan task) → `POST /spot-tasks` (assigned to the operator) → `POST /spot-tasks/{n}/start {employeeId}`. A PENDING own/unassigned task gets "Почати завдання" (retries start only).
  - PLACEMENT body: `warehouseNumber`, `lotBookingNumber`, `orderNumber`, `product` = concrete product name, `quantity`, `assignedEmployeeId`; no room/place.
  - SHIPMENT body adds explicit `sourcePlacementNumber` + `roomNumber` + `storagePlaceCode` of the source batch. Source candidates come from `src/utils/spotShipmentSources.ts`: COMPLETED PLACEMENT SpotTasks of the order line with `placementNumber`, `storagePlaceCode`, `targetNodeCode` (only SpotPointer-placed stock has a storage place; the legacy placement DTO exposes none). Available = task qty − SHIPMENT tasks from that batch (open, or completed with `shipmentNumber`). No candidate → no SpotPointer shipment (message shown). Backend stays authoritative (409 if unmapped/insufficient).
  - Identity = `state.auth.employeeId` / `state.auth.warehouseNumber` (from `/auth/login`). If missing, the panel shows an error and makes no calls.
  - Loads `GET /spot-tasks?warehouseNumber` (all types, filtered to the order line) and polls it every 5 s while an open task of the panel's type is shown; on COMPLETED it reloads legacy placements/shipments for the line and bumps `orderLogistics.refreshKey` (`triggerLogisticsRefresh`).
  - The Web never completes tasks (the mobile app does, for employees and guests). Legacy "+ Додати" placement/shipment forms are unchanged and are not used for SpotPointer.
- **FE-4 Guest delegation & QR** (BE-5) — same `SpotTaskPanel`. The create form has "Виконавець": "Співробітник (я)" (default, FE-2/FE-3 flow unchanged) or "Гість (QR-код)" (+ "Імʼя гостя" ≤ 100 chars, "Дійсний, хв" 15/30/60/120/240, default 30).
  - Guest flow: `POST /spot-tasks` **without** `assignedEmployeeId` (BE-5 delegates only unassigned tasks; no IN_PROGRESS pre-check — guest tasks don't count) → `POST /spot-tasks/{n}/guest-access {employeeId, guestName, ttlMinutes}` → `GET /spot-tasks/{n}`. The task stays PENDING until the guest starts it. If delegation fails the unassigned PENDING task stays with "Передати гостю" / "Почати завдання".
  - Task row actions: unassigned non-guest PENDING → "Почати завдання" + "Передати гостю"; guest PENDING → "Перевипустити QR" + "Відкликати доступ" (`DELETE /spot-tasks/{n}/guest-access?employeeId=`); guest IN_PROGRESS → "Перевипустити QR" only, name locked (backend: same guest only). Operator start/complete of delegated tasks is never offered (backend 409).
  - Link = phone-accessible base + backend `guestPath` (`/guest/spot-tasks/{n}#token=…`), built by `src/utils/guestLink.ts`. Base = `VITE_GUEST_APP_BASE_URL`, else `window.location.origin`; loopback hosts (localhost, 127.x, ::1, 0.0.0.0, *.localhost) are refused with a config hint, so no link is generated. Token only in the fragment; `buildGuestLink` throws on any other `guestPath` shape. QR: `qrcode.react` (`SpotGuestAccessView`).
  - Token handling: plaintext token lives only in the panel's React state (per mounted panel); never logged, never in Redux/localStorage/sessionStorage. It is dropped when the task completes, the delegation is revoked/re-issued elsewhere or it expires; after a reload/tab switch only "Перевипустити QR" can show a QR again (re-issue invalidates the previous token). Expired access → warning + re-issue.
  - Guest execution happens in the native SpotPointer Mobile app (not in this repo): it scans the QR and parses the link directly, so keep the payload format `<base>/guest/spot-tasks/{taskNumber}#token={accessToken}` unchanged. This frontend has **no** `/guest/...` route and no guest-execution UI.


## Testing

- Vitest + jsdom + React Testing Library + `@testing-library/user-event`; setup in `src/test/setup.ts`.
- Tests are co-located as `*.test.ts(x)` next to the code under test.
- Mock network with `vi.stubGlobal("fetch", ...)`; wrap routed components in `MemoryRouter`.
- Prefer accessible queries (`getByRole`, `getByLabelText`).

## Working with the UI — use Playwright

**Whenever a task touches the UI (new/changed components, styles, layouts, routing, forms, or UI bug investigation), use Playwright to verify it in a real browser.** Unit tests alone are not sufficient for visual or interaction changes.

- Use the `playwright-cli` skill (`.agents/skills/playwright-cli/SKILL.md`) for browser automation.
- Start the app with `npm run dev`, then open it with `playwright-cli`, log in, navigate to the affected page, and interact with it.
- Check behaviour for each relevant role, since pages and menus differ per role.
- Prefer accessibility snapshots for verification; take screenshots when visual layout matters.
- Playwright CLI output goes to `.playwright-cli/` (git-ignored, may contain credentials). Don't commit screenshots or session artifacts, and clean up temporary files when done.
- Warehouse manager: login: jsmith, password: password
- Operator: login: rjohnson, password: password (Robert Johnson, employee 9, warehouse MA575 — the SpotPointer test warehouse). `msmith2` (Mary Smith, employee 10, MA575) is also an Operator.
- Note: `msmith` logs in as **Logistics Coordinator** (employee 2, MA224), not Operator.
- Logistics Coordinator: login: rsmith, password: password