# Work From Home Tracker

A browser extension (`career141-browser-tracker/`) records website activity, and this web app
shows it. Admins and leads see everyone; a user sees only their own activity. Self-contained:
its own Convex backend, separate from the TA System.

What is collected: website domain, and under each domain the pages visited (path and page title),
with foreground/idle time, click counts, scroll bursts and seconds with mouse movement.
The report groups by website; each row expands into a paginated list of its pages.
Never collected: typed text, messages, screenshots, `#fragments`, or query strings (search terms,
tokens) other than an allowlist that names the page itself (YouTube's `v`). Long id-like path
segments (share links, reset tokens) are masked as `*`. Webmail, sign-in and password sites
are recorded as time only, with no pages or titles. The rules are in
`career141-browser-tracker/core.js`, and the server re-checks every page it receives with the same code.

Page-level tracking needs the version 2 notice. An install from before it keeps sending
website totals only until its user ticks the new notice and chooses Accept in the extension.
Data is kept for 30 days. Dates use Asia/Colombo.

## Run it locally

Needs Docker Desktop and Node 22.

    npm install
    npm run backend:up        # Convex + Postgres + dashboard (127.0.0.1:3610, 6891)
    npm run convex:deploy     # push functions to that local backend
    npm run dev               # app on http://localhost:3700

First run: create `deploy/local/.env.backend.local` (`LOCAL_POSTGRES_PASSWORD`, `LOCAL_INSTANCE_SECRET`,
each from `openssl rand -hex 32`), start the backend, then make the admin key and put it in
`.env.local` with the other values:

    docker exec wfh-local-convex ./generate_admin_key.sh

    CONVEX_SELF_HOSTED_URL=http://127.0.0.1:3610
    CONVEX_SELF_HOSTED_ADMIN_KEY=<the key>
    SESSION_SECRET=<openssl rand -hex 32>
    BOOTSTRAP_ADMIN_EMAIL=you@career141.com   # becomes the first admin

Sign in at `/signin` (local sign-in, no password). Add people under **Users**.

## Try the extension

1. chrome://extensions → Developer mode → Load unpacked → `career141-browser-tracker/`.
2. Keep `http://localhost:3700` open and signed in as that person.
3. In the extension enter the same email, accept the notice, choose Start tracking.

## Checks

    npm test            # backend rules + extension logic
    npm run typecheck

## Not done yet

- Production sign-in: `src/lib/session.ts` uses a local cookie that is refused when
  `NODE_ENV=production`. Swap that one file for Clerk before deploying.
- Production deployment (domains, second Convex backend on the server). See the plan.
