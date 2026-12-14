# Dispatch Hub

[![CI](https://github.com/REALDADY/dispatch-hub/actions/workflows/ci.yml/badge.svg)](https://github.com/REALDADY/dispatch-hub/actions/workflows/ci.yml)
![Node 22](https://img.shields.io/badge/node-22-3c873a)
![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178c6)
![License: MIT](https://img.shields.io/badge/license-MIT-lightgrey)

Order and delivery dispatch for a water-delivery business. Dispatchers create orders and assign
drivers. Drivers see only their own deliveries and move them forward. Every change is recorded
in an audit trail.

It's a full-stack TypeScript project: a **React** frontend, a **Node.js (Fastify)** REST API and
**PostgreSQL**, with real authentication, role-based access control, integration tests against a
real database, and CI on every push.

**Live demo:** coming soon

| Dispatcher dashboard                               | Orders                                                                                 |
| -------------------------------------------------- | -------------------------------------------------------------------------------------- |
| ![Dashboard](docs/screenshots/dashboard.png)       | ![Orders list](docs/screenshots/orders.png)                                            |
| **Order detail with history and actions**          | **Driver view on a phone**                                                             |
| ![Order detail](docs/screenshots/order-detail.png) | <img src="docs/screenshots/driver-mobile.png" alt="Driver view on mobile" width="260"> |

## Features

- **Roles:** `admin`, `dispatcher` and `driver`, enforced on the server for every endpoint.
- **Order lifecycle:** a status machine with validated transitions:
  `pending → assigned → out_for_delivery → delivered`, plus `cancelled` with a required reason.
- **Driver isolation:** drivers can list, open and update only orders assigned to them. Other
  orders return `404`, so the API never confirms they exist.
- **Audit trail:** every create, assignment and status change is written to `order_events` with
  who did it and when.
- **Dashboard:** counts by status, today's progress and open orders per driver.
- **Filtering and pagination** on every list endpoint, plus generated **OpenAPI docs** at `/docs`.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    W["React SPA<br/>TanStack Query · React Router"]
  end
  subgraph API["Fastify API (Node 22)"]
    R["Routes<br/>zod-validated"] --> G["Auth guards<br/>JWT + RBAC"]
    R --> D["Domain<br/>order status machine"]
    R --> Q["SQL via pg<br/>transactions, row locks"]
  end
  DB[("PostgreSQL<br/>users · refresh_tokens · customers<br/>orders · order_events")]

  W -- "Bearer access token" --> R
  W -- "httpOnly refresh cookie<br/>(/api/auth only)" --> R
  Q --> DB
```

```text
apps/
  api/                Fastify REST API
    migrations/       Versioned plain-SQL migrations
    src/
      auth/           Tokens, password hashing, refresh rotation, guards
      domain/         Order status machine and roles (pure, unit-tested)
      routes/         auth, users, customers, orders, dashboard, health
      db/             Pool, transaction helper, migration runner, seed
    test/             Integration tests against a real PostgreSQL
  web/                React + Vite SPA
    src/api/          Fetch client with silent token refresh
    src/pages/        Dashboard, orders, order detail, new order, customers, login
.github/workflows/    CI: lint, typecheck, tests with Postgres, build, Docker
render.yaml           Render Blueprint (API + static site)
```

## Tech decisions and tradeoffs

| Decision                                      | Why                                                                                                                                                                                         |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Plain SQL with `pg`** instead of an ORM     | The queries are visible and reviewable: window-function pagination, `FOR UPDATE` locks, filtered aggregates. The tradeoff is more mapping code; response schemas keep it honest.            |
| **Own migration runner** (~60 lines)          | Numbered `.sql` files, each in a transaction, recorded in `schema_migrations`, behind a Postgres advisory lock so two instances booting at once can't race.                                 |
| **zod + `fastify-type-provider-zod`**         | One schema gives runtime validation, TypeScript types and the OpenAPI document. Response schemas also stop fields like `password_hash` from leaking.                                        |
| **Short JWT + rotating opaque refresh token** | Access tokens live 15 minutes, in memory only (not `localStorage`). The refresh token is an httpOnly cookie scoped to `/api/auth`, stored only as a SHA-256 hash, and rotated on every use. |
| **Status machine as a pure module**           | `domain/order-status.ts` has no I/O, so the rules are unit-tested directly. The API returns `allowedTransitions` per user, so the UI never duplicates the rules.                            |
| **Real Postgres in tests**                    | Mocks would hide the parts most likely to break: constraints, locking and SQL. Tests rebuild the schema from migrations once per run and reset data before each test.                       |
| **No global state library on the web**        | Server state lives in TanStack Query. The only client state is the session, which sits in a small React context.                                                                            |

## Security

- Passwords hashed with **bcrypt** (cost 12). A dummy hash runs for unknown emails, so response
  time doesn't reveal which accounts exist, and both cases return the same error.
- **Refresh-token reuse detection:** if an already-rotated token is presented, the whole token
  family is revoked, so a stolen token logs out both the attacker and the user.
- **Login rate limiting** per client IP and account (5/min by default), so one attacker cannot
  lock out every user.
- `helmet` security headers, a CORS allow-list, `Secure`/`HttpOnly`/`SameSite` cookies in
  production, parameterised SQL everywhere, and request ids in every error response.
- Row-level locking (`SELECT … FOR UPDATE`) prevents two concurrent updates from skipping a
  status.

## API overview

Full interactive docs: `GET /docs` (OpenAPI 3 JSON at `/docs/json`).

| Method | Path                     | Who                     | Purpose                                                      |
| ------ | ------------------------ | ----------------------- | ------------------------------------------------------------ |
| POST   | `/api/auth/login`        | anyone                  | Email/password → access token + cookie                       |
| POST   | `/api/auth/refresh`      | cookie                  | Rotate the refresh token, new access token                   |
| POST   | `/api/auth/logout`       | cookie                  | Revoke the session                                           |
| GET    | `/api/auth/me`           | any role                | Current user                                                 |
| GET    | `/api/orders`            | any role (drivers: own) | Filter by `status`, `driverId`, `q`, `from`, `to`; paginated |
| POST   | `/api/orders`            | admin, dispatcher       | Create (optionally assign straight away)                     |
| GET    | `/api/orders/:id`        | any role (drivers: own) | Detail, history, `allowedTransitions`                        |
| POST   | `/api/orders/:id/assign` | admin, dispatcher       | Assign or reassign a driver                                  |
| POST   | `/api/orders/:id/status` | role-dependent          | Move to the next status                                      |
| GET    | `/api/customers`         | admin, dispatcher       | Search + paginate                                            |
| POST   | `/api/customers`         | admin, dispatcher       | Create                                                       |
| GET    | `/api/users?role=driver` | admin, dispatcher       | List users                                                   |
| POST   | `/api/users`             | admin                   | Create a user                                                |
| GET    | `/api/dashboard`         | any role (drivers: own) | Counts and driver workload                                   |
| GET    | `/health`                | anyone                  | Liveness + database check                                    |

Errors always use one shape:

```json
{
  "error": {
    "code": "INVALID_TRANSITION",
    "message": "An order cannot move from pending to delivered",
    "requestId": "8f0c…"
  }
}
```

## Run it locally

Requirements: Node 22+, and PostgreSQL 14+ (or Docker).

```bash
# 1. Postgres (skip if you already have one)
docker run -d --name dispatch-hub-pg -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=dispatch_hub -p 5432:5432 postgres:16-alpine

# 2. Install and configure
npm install
cp apps/api/.env.example apps/api/.env   # adjust DATABASE_URL / JWT_SECRET if needed

# 3. Create the schema and demo data, then start both apps
npm run seed --workspace @dispatch-hub/api
npm run dev
```

The web app runs at <http://localhost:5173> (it proxies `/api` to the API on port 4000) and the
API docs at <http://localhost:4000/docs>.

### Demo accounts

All demo accounts use the password `DispatchDemo2026`.

| Role       | Email                        |
| ---------- | ---------------------------- |
| Admin      | `admin@dispatchhub.dev`      |
| Dispatcher | `dispatcher@dispatchhub.dev` |
| Driver     | `driver1@dispatchhub.dev`    |
| Driver     | `driver2@dispatchhub.dev`    |

## Tests

```bash
# API integration tests need a database they are allowed to wipe:
export TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/dispatch_hub_test
npm test            # API (vitest + real Postgres) and web (vitest + Testing Library)
npm run lint        # ESLint + Prettier
npm run typecheck   # tsc --noEmit, strict mode, both apps
npm run build
```

- **API:** 45 tests. Auth flow, refresh rotation and reuse detection, rate limiting, RBAC denials,
  driver isolation, the status machine, validation errors, pagination, dashboard, OpenAPI and
  security headers.
- **Web:** 13 tests. Silent token refresh and retry, de-duplicated concurrent refreshes, session
  expiry, error parsing, role-driven action buttons, required cancellation reason, login errors.

CI runs all of this on every push and pull request against a PostgreSQL 16 service container,
then builds both apps and the API Docker image.

## Deploy (Render + Neon)

`render.yaml` describes two services: the API as a Node web service, and the SPA as a static site
that proxies `/api/*` to the API. The proxy keeps the browser on one origin, so the refresh cookie
stays first-party.

1. Create a Neon project and copy its connection string (`…?sslmode=require`).
2. In Render choose **New → Blueprint** and select this repository.
3. Set `DATABASE_URL` to the Neon string, and `CORS_ORIGINS` to the static site URL
   (for example `https://dispatch-hub-web.onrender.com`). `JWT_SECRET` is generated automatically.
4. If Render gives the API a URL other than `https://dispatch-hub-api.onrender.com`, update the
   `/api/*` rewrite in `render.yaml` (or in the static site's Redirects/Rewrites settings).

The API applies migrations on boot (under an advisory lock) and loads the demo data only when
`SEED_DEMO_DATA=true`. A Docker image is also available: `docker build -f apps/api/Dockerfile .`

## License

MIT © Mohamed Amin (real3adi)
