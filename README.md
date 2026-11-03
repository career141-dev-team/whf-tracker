# Work From Home Tracker

A browser extension (`career141-browser-tracker/`) records website activity, and this web app
shows it. Admins and leads see everyone; a user sees only their own activity. Self-contained:
its own Convex backend, separate from the TA System.

What is collected: website domain, and under each domain the pages visited (path and page title),
with foreground/idle time, click counts, scroll bursts and seconds with mouse movement.
The report has three views. **By website** groups by website (with mouse moving and resting time);
each row expands into a paginated list of its pages. **Real-time** shows one person's day as it
happened, newest first: each stretch on a page, time outside the browser ("outside" while the
computer is in use, "away" when idle or locked; the app used is not known), and each click with
the clicked link or button label and the link's page address. Clicks in form fields, and on
Gmail, Yahoo Mail, Outlook and password sites, keep no label.
**Analytics** charts one person's day, week or 30 days: hours worked (keyboard or mouse in use,
in or out of the browser), time inside and outside the browser, time away, time by website category
(the list is `CATEGORIES` in `src/lib/tracking.ts`), top websites, and clicks, scrolls and mouse movement per day.
Never collected: typed text, messages, screenshots, `#fragments`, or query strings (search terms,
tokens) other than an allowlist that names the page itself (YouTube's `v`). Long id-like path
segments (share links, reset tokens) are masked as `*`, except on Google Docs/Sheets/Drive and
LinkedIn, where the id is the file or profile. Outlook is recorded by folder only (inbox, sent,
calendar), with no message ids or titles. Gmail, Yahoo Mail, sign-in and password sites are
recorded as time only, with no pages or titles. The rules are in
`career141-browser-tracker/core.js`, and the server re-checks every page it receives with the same code.

Page-level tracking needs the version 2 notice. An install from before it keeps sending
website totals only until its user ticks the new notice and chooses Accept in the extension.
Until then the extension badge shows `!` and the report marks the person "Pages off".
The real-time timeline (click labels, outside-browser time) needs the version 3 notice; until it
is accepted the badge shows `!` and no timeline is sent.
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
