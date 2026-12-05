# Sentinel Frontend

Web interface for Sentinel, built with React, TypeScript (strict mode), Vite and Tailwind CSS.

## Requirements

- Node.js 22.12 or newer
- npm (bundled with Node.js)
- A running Sentinel backend for live data (see the root `README.md`)

## Setup

```bash
cd frontend
npm install
cp .env.example .env.local   # then adjust values if needed
npm run dev
```

The dev server prints its URL (by default http://localhost:5173).

## Environment variables

| Variable            | Description                                | Default                 |
| ------------------- | ------------------------------------------ | ----------------------- |
| `VITE_API_BASE_URL` | Base URL of the backend API, no trailing / | `http://localhost:8000` |
| `VITE_API_MOCKING`  | `true` serves API calls from mock handlers | `false`                 |

Variables are read at build time. Only variables prefixed with `VITE_` are exposed to the
browser, so never put secrets in them.

## Scripts

| Command                | What it does                                  |
| ---------------------- | --------------------------------------------- |
| `npm run dev`          | Start the dev server with hot reload          |
| `npm run dev:mock`     | Dev server using the mock API (no backend)    |
| `npm run build`        | Type-check and build for production (`dist/`) |
| `npm run preview`      | Serve the production build locally            |
| `npm run lint`         | Run ESLint                                    |
| `npm run lint:fix`     | Run ESLint and fix what it can                |
| `npm run format`       | Format all files with Prettier                |
| `npm run format:check` | Check formatting without writing              |
| `npm run typecheck`    | Run the TypeScript compiler without emitting  |
| `npm run test`         | Run the test suite once                       |
| `npm run test:watch`   | Run tests in watch mode                       |
| `npm run generate:api` | Regenerate API types from the backend         |
| `npm run check:api`    | Fail if the API types are out of date         |

## Tooling

- **Styling:** Tailwind CSS v4 via `@tailwindcss/vite`; class order is kept consistent by
  `prettier-plugin-tailwindcss`.
- **Linting:** ESLint flat config (`eslint.config.js`) with `typescript-eslint` strict
  type-checked rules, React Hooks and React Refresh rules. Formatting rules are left to
  Prettier.
- **Testing:** Vitest with jsdom and React Testing Library. Test files live next to the code
  as `*.test.ts(x)`; shared setup is in `src/test/setup.ts`.
- **TypeScript** is pinned to 6.0.x because `typescript-eslint` does not support 7.x yet.

## Continuous integration

`.github/workflows/frontend-ci.yml` runs install, lint, format check, type-check, tests and
build on pull requests and pushes to `main` that change `frontend/**`.

## Project structure

```
src/
  components/   Shared UI: PageHeader, LoadingState, EmptyState, ErrorState
  layouts/      AppLayout (sidebar + mobile menu), AuthLayout, navigation items
  pages/        One component per route
  api/          Typed client, query hooks, errors, auth token, generated types
  mocks/        Mock Service Worker handlers and in-memory data
  theme/        ThemeProvider, useTheme, ThemeToggle
  test/         Test setup, renderAt() and renderQueryHook() helpers
  routes.tsx    Route tree shared by the app and tests
```

## Routes

| Path                   | Page           |
| ---------------------- | -------------- |
| `/`                    | Dashboard      |
| `/targets`             | Targets        |
| `/scans`               | Scans          |
| `/findings`            | Findings       |
| `/findings/:findingId` | Finding detail |
| `/login`               | Login          |
| anything else          | 404            |

Add new pages to `src/routes.tsx` and, if they belong in the sidebar, to
`src/layouts/navigation.ts`. In tests, `renderAt('/path')` renders the whole app at a route
using an in-memory router.

## Theming

Colors are defined as semantic tokens in `src/index.css` (`bg`, `surface`, `surface-muted`,
`fg`, `muted`, `border`, `accent`, `accent-fg`, `accent-soft`, `danger`, `danger-soft`) and
used as Tailwind utilities such as `bg-surface` or `text-muted`. Each token has a light and a
dark value; use the tokens instead of raw palette colors so both themes stay consistent.

The theme follows the operating system by default. Users can override it with the theme
selector; the choice is saved in `localStorage` under `sentinel.theme`.

## API types

TypeScript types for the backend API are generated from the backend's OpenAPI document
with [`openapi-typescript`](https://openapi-ts.dev/) and committed to
`src/api/schema.d.ts`. Do not edit that file by hand.

Import API types from `src/api/types.ts`, which gives them friendly names
(`Finding`, `Scan`, `RepositoryTarget`, ...). If the backend renames or removes something the
frontend uses, `npm run typecheck` and `npm run build` fail instead of the app breaking at
runtime.

### Regenerating after a backend change

Either generate from a running backend (default `http://localhost:8000/openapi.json`):

```bash
npm run generate:api
```

or export the document without starting the server (from the repository root), then generate
from the file:

```bash
uv run python -m backend.scripts.export_openapi frontend/openapi.json
cd frontend
npm run generate:api -- ./openapi.json
```

`openapi.json` is git-ignored; commit only `src/api/schema.d.ts`. You can also set the source
with the `OPENAPI_SOURCE` environment variable.

### Drift check

The `API Contract` workflow (`.github/workflows/api-contract.yml`) runs on changes to the
backend or to the frontend API files. It exports the OpenAPI document, runs
`npm run check:api`, and type-checks the frontend. If it fails, a backend change was made
without regenerating the types: run the commands above and commit `src/api/schema.d.ts`.

`openapi-typescript` declares TypeScript 5 as its peer dependency; `package.json` uses an
`overrides` entry to run it with the project's TypeScript 6, whose compiler API is
compatible.

## Calling the API

All backend calls go through the typed client in `src/api`:

- **`client.ts`**: an [`openapi-fetch`](https://openapi-ts.dev/openapi-fetch/) client built from
  the generated `paths` type. `unwrap(api.GET(...))` returns the data or throws an `ApiError`.
- **`queries.ts`**: [TanStack Query](https://tanstack.com/query) hooks for every endpoint
  (`useFindings`, `useFinding`, `useTargets`, `useRegisterTarget`, `useScans`, `useScan`,
  `useStartScan`, ...). Components use these hooks rather than calling the client directly.
  Mutations refresh the related lists automatically.
- **`errors.ts`**: every failure is an `ApiError` with a `kind` (`validation`, `unauthorized`,
  `forbidden`, `not_found`, `conflict`, `server`, `network`, `unknown`), a user-safe `message`
  and, for 422 responses, `fieldErrors` (use `error.fieldError('url')` to show a message next to
  a form field). Server (5xx) error text is never shown.
- **`auth.ts`**: the access token is kept in memory only. When set, it is sent as
  `Authorization: Bearer <token>`. Every 401 response (except a failed sign-in) is handled in
  one place: the token is cleared and the session ends (see "Signing in" below).

Only network errors and 5xx responses are retried (twice). To poll a scan until it finishes:

```ts
const { data } = useScan(scanId, {
  refetchInterval: (query) => (isScanFinished(query.state.data) ? false : 2000),
})
```

## Signing in

Every page except `/login` requires a signed-in user; the backend requires a bearer token for
all endpoints except sign-in, health and version.

- **`src/auth/SessionProvider.tsx`** holds the current user (`useSession()` gives `status`,
  `user`, `signIn`, `signOut`). Signing in calls `POST /api/v1/auth/login`, keeps the token in
  memory and loads the user from `GET /api/v1/auth/me`.
- **`RequireAuth`** wraps the app routes. Signed-out visitors go to `/login` and return to the
  page they asked for after signing in (only same-app paths are accepted as destinations).
- **Session end:** any 401 from the API, or the token's `expires_in` running out, signs the user
  out and shows "Your session has expired" on the login page. Signing out (sidebar) does the same
  without the message. Both clear all cached API data, so the next user never sees the previous
  user's results.
- **Token storage:** the token is never written to `localStorage` or cookies, so reloading the
  page or opening a new tab requires signing in again. This keeps the token away from other
  scripts on the page.
- The sidebar shows the signed-in user's email and role. Actions a role may not perform return
  403, which the page shows as "Insufficient permissions".

## Mock API

[Mock Service Worker](https://mswjs.io/) handlers in `src/mocks/handlers.ts` implement every
endpoint the frontend uses, with the same status codes and error shapes as the backend
(pagination limits, 404, 409 duplicate target, 422 validation errors, 202 for new scans). Data
lives in memory (`src/mocks/data.ts`) and is typed against the generated contract, so the mocks
stop compiling if the backend schema changes.

- **In the browser:** `npm run dev:mock` (or set `VITE_API_MOCKING=true`) runs the whole app
  without a backend. New scans move from `pending` to `running` to `completed` as they are
  polled. Reload the page to reset the data. Sign in with one of the demo accounts (mock mode
  only):

  | Email                  | Password           | Role                          |
  | ---------------------- | ------------------ | ----------------------------- |
  | `admin@sentinel.dev`   | `sentinel-admin`   | admin (everything)            |
  | `analyst@sentinel.dev` | `sentinel-analyst` | analyst (start scans, triage) |
  | `viewer@sentinel.dev`  | `sentinel-viewer`  | viewer (read only)            |

  The mocks enforce authentication and the same role permissions as the backend.

- **In tests:** the same handlers run for every test (`src/test/setup.ts`). Unhandled requests
  fail the test, and the data is reset after each test. Tests run signed in as an admin; use
  `renderAt(path, { as: 'viewer' })` for another role or `{ as: null }` to start signed out. Override a response for one test with
  `server.use(http.get('*/api/v1/...', () => HttpResponse.json(..., { status: 500 })))`.

Production builds leave the mocks out unless `VITE_API_MOCKING=true`.
`public/mockServiceWorker.js` is generated by MSW: if MSW is upgraded, regenerate it with
`npx msw init public --no-save`.
