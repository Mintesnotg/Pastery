# GoDaddy Deluxe PaaS deploy (MySQL + two apps)

This monorepo deploys as **two** Node.js apps. GoDaddy PaaS allows one root `package.json` per app.

| App | Folder | Existing app hint |
|---|---|---|
| API | [`backend/`](../backend/) | Reuse `e9nvsq1ao9` or create new |
| Frontend | [`frontend/`](../frontend/) | Create second published app |

## Prerequisites

1. MySQL Workbench can connect to `localhost:3306`.
2. Create empty database `house_of_bread` in Workbench.
3. Set local [`backend/.env`](../backend/.env) `DATABASE_URL` with your MySQL user/password (replace `YOUR_PASSWORD`).

## Local MySQL migrate (run after approving)

From `backend/`:

```bash
# 1) Confirm DATABASE_URL in .env points at MySQL house_of_bread
npx prisma migrate deploy
# or for first apply of the baseline folder:
npx prisma migrate resolve --applied 0_mysql_baseline
# only if you applied SQL manually; otherwise prefer:
npx prisma migrate dev --name mysql_baseline

npx prisma db seed
npx prisma generate
npm run build
```

Recommended first-time local apply (empty DB):

```bash
cd backend
npx prisma migrate deploy
npx prisma db seed
```

## API app env (GoDaddy UI)

Platform injects MySQL:

- `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`

Also set:

| Variable | Example |
|---|---|
| `JWT_SECRET` | random, at least 32 characters (the API refuses to start in production otherwise) |
| `TRUST_PROXY` | proxy hops in front of the API (e.g. `1`), so rate limits see the real client IP |
| `ADMIN_BOOTSTRAP_EMAIL` | admin@… |
| `ADMIN_BOOTSTRAP_PASSWORD` | strong password |
| `CORS_ORIGIN` | `https://houseofbreadlondon.co.uk` (exact site origin; comma-separated if multiple) |
| `FRONTEND_URL` | same as frontend URL |
| `EMAIL_TRANSPORT` | `godaddy` |
| `GOOGLE_CLIENT_ID` | if using Google sign-in |
| `NODE_ENV` | `production` |

Do **not** upload `.env`. `start` runs `prisma migrate deploy` then `node dist/server.js`.

This repo is a monorepo. GoDaddy runs one app per upload, and `package.json` has to sit at the root of that upload. The GitHub Action zips **`backend/`** only (no `node_modules`, no `.env`) and publishes that zip. Connecting the whole GitHub repository in the hosting UI would build the workspace root, which is not this API.

## GitHub CI/CD

Workflow: [`.github/workflows/backend-godaddy.yml`](../.github/workflows/backend-godaddy.yml).

- Every push and pull request that touches `backend/` installs, builds, and runs tests.
- A push to `main`, or a manual **Run workflow**, uploads the backend and publishes it.

One-time setup in GoDaddy (CLI or hosting UI):

1. Create a Node.js app and attach managed MySQL. Note the app id (`NODEJS-…`).
2. Attach the app to the Web Hosting plan, then publish once so later deploys have a plan.
3. In the hosting UI, set the variables below for **publish** (and preview, if you use it). The platform sets `PORT` and the five `DB_*` values itself.
4. Create a Personal Access Token with `hosting.source:read`, `hosting.source:write`, and `hosting.deployment:execute`.
5. In the GitHub repo, add secrets:
   - `GDDY_PAT` — that token
   - `GODADDY_APP_ID` — the `NODEJS-…` id

After that, merging to `main` builds the API and publishes it. Preview and production share one MySQL database, so a publish runs `prisma migrate deploy` against that database.

Deploy settings if you upload a zip by hand:

- Zip the **`backend`** folder so `package.json` is at the top of the zip
- Exclude `node_modules`, `dist`, and `.env`
- Runtime: Node.js 22
- Attach managed MySQL to this app

## Frontend app

The storefront is a separate Node.js app. It does not use managed MySQL. It calls the API with `NEXT_PUBLIC_BACKEND_URL`. Giving this app its own database would create an empty MySQL that the pages never read.

Workflow: [`.github/workflows/frontend-godaddy.yml`](../.github/workflows/frontend-godaddy.yml).

- A push or pull request that touches `frontend/` installs and builds the Next.js app.
- A push to `main`, or a manual **Run workflow**, zips **`frontend/`** only and publishes that zip.
- The backend app is not updated by this workflow.

The frontend app id is `NODEJS-593mi86dhz`. This workflow publishes only that app. It does not use `GODADDY_APP_ID`, so the API app stays unchanged.

`next build` runs in GitHub and bakes `NEXT_PUBLIC_BACKEND_URL` into the pages. The workflow sets that to `https://qxcqywgrw1.c40.airoapp.ai`. The zip then tells GoDaddy to start the already built app with `next start -H 0.0.0.0`. Local `frontend/.env` still points at `http://localhost:5000`.

After the frontend URL is known, set the API app’s `CORS_ORIGIN` and `FRONTEND_URL` to that origin.

Deploy settings:

- Root: **`frontend`**
- `build` → `next build`, `start` → `next start -H 0.0.0.0`
- `main` stays `server.js` so the package file exists before GoDaddy starts the app

## Email

On PaaS, mail uses the loopback gateway (`127.0.0.1:2525`). Office365 SMTP will not work from the container. Attach/verify your domain in GoDaddy if you need a custom From address; otherwise the platform canonical sender is used.

To send as `info@houseofbreadlondon.co.uk` via Microsoft 365, set `EMAIL_TRANSPORT=graph` with `MS_GRAPH_TENANT_ID`, `MS_GRAPH_CLIENT_ID`, `MS_GRAPH_CLIENT_SECRET` and `MS_GRAPH_SENDER` (Microsoft Graph over HTTPS; SMTP basic auth is disabled by Microsoft).

Locally, `EMAIL_TRANSPORT=graph` uses the same Microsoft Graph settings.

## Google OAuth

In Google Cloud Console, add the **production frontend origin** (and any redirect URIs you use).

## Cookies / CORS

Production session cookies use `SameSite=None; Secure` so the browser sends them on cross-origin `credentials: "include"` calls from the frontend host to the API host. Set `CORS_ORIGIN` exactly to the frontend origin (scheme + host, no path).

## Email links (registration / email change)

Confirmation links carry only an opaque, single-use token in the URL fragment (`/verify#token=…`, `/verify-email-change#token=…`). Registration details and token hashes are stored in MySQL (`pending_registrations`, `email_tokens`). Links expire after 30 minutes, and a resend invalidates earlier links. Rate-limit counters live in `rate_limit_buckets`, so all instances share them.

Expired rows are cleaned up automatically during auth requests. For a scheduled job, run `npm run auth:cleanup` in the backend after the build.

Rolling out the opaque-token change:

1. Run `prisma migrate deploy` (additive tables only).
2. Deploy the frontend.
3. Deploy the backend to every instance, and at the same time rotate `JWT_SECRET`:
   `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`
   Old JWT registration links stop working, and **every user must sign in again**.

## Smoke checklist

1. API health / login works against GoDaddy MySQL.
2. Register → verification email arrives.
3. Frontend calls API via `NEXT_PUBLIC_BACKEND_URL` (CORS + cookies).
4. Google sign-in (if enabled).

## Notes

- Postgres is no longer used for this deploy path.
- SQL Server Express is unsupported.
- Do not deploy the workspace root as a single app.
