# Work From Home Tracker

A browser extension (`career141-browser-tracker/`) records website activity, and this web app
shows it. Admins and leads see everyone; a user sees only their own activity. Self-contained:
its own Convex backend, separate from the TA System.

What is collected: website domain, and under each domain the pages visited (path and page title),
with foreground/idle time, click counts, scroll bursts and seconds with mouse movement.
The report has three views. **By website** groups by website (with mouse moving and resting time);
each row expands into a paginated list of its pages. **Real-time** shows one person's day as it
happened, newest first: each stretch on a page, time outside the browser ("outside" while the
computer is in use, "away" after 10 minutes with no keyboard or mouse, or when locked; the app used is not known), and each click with
the clicked link or button label and the link's page address. Clicks in form fields, and on
Gmail, Yahoo Mail, Outlook and password sites, keep no label. Above the log, **TA System by job**
groups the person's TA System pages by opening (by opening ID, since TA page titles are all the same),
each with its pages, time and clicks.

One person can track in several browsers or browser profiles (for example Chrome and Safari, or two
Chrome profiles), each connected with the same email. Each is a separate "browser" under that person:
the log names the browser on each row when there is more than one, and analytics counts each moment
once (time on a page in one browser beats "outside" or "away" logged by another).
**Analytics** charts one person's day, week or 30 days: hours worked (keyboard or mouse in use,
in or out of the browser), time inside and outside the browser, time away, time by website category
(the list is `CATEGORIES` in `src/lib/tracking.ts`), top websites, and clicks, scrolls and mouse movement per day.
Never collected: typed text, messages, screenshots, `#fragments`, or query strings (search terms,
tokens) other than an allowlist that names the page itself (YouTube's `v`). Long id-like path
segments (share links, reset tokens) are masked as `*`, except on Google Docs/Sheets/Drive,
LinkedIn and the TA System (`ta-system.career141.com`, `aura.career141.com`), where the id is the
file, profile, opening or candidate application. Outlook is recorded by folder only (inbox, sent,
calendar), with no message ids or titles. Gmail, Yahoo Mail, sign-in and password sites are
recorded as time only, with no pages or titles. The rules are in
`career141-browser-tracker/core.js`, and the server re-checks every page it receives with the same code.

Page-level tracking needs the version 2 notice. An install from before it keeps sending
website totals only until its user ticks the new notice and chooses Accept in the extension.
Until then the extension badge shows `!` and the report marks the person "Pages off".
The real-time timeline (click labels, outside-browser time) needs the version 3 notice; until it
is accepted the badge shows `!` and no timeline is sent.
Data is kept for 30 days. Dates use Asia/Colombo.

The team dashboard and group totals read `trackingDaily`, one row per person and day that a cron
(`rollup-tracking`, every 5 minutes) rebuilds for each person and day whose data changed since the last run (uploads mark the date dirty),
so they lag by up to 5 minutes. After deploying, build the earlier days once with
`npx convex run tracking:backfillDaily`. One person's analytics stay live.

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

## Other browsers

The same `career141-browser-tracker/` folder works in each browser:

- **Chrome, Edge, Brave, Opera, Arc** (Windows or macOS): Load unpacked, as above.
- **Firefox** 121+: about:debugging → This Firefox → Load Temporary Add-on → `manifest.json`.
  To hand it out, sign it as unlisted with `npx web-ext sign --channel unlisted` (needs AMO API keys).
- **Safari** 16.4+ on macOS: on a Mac with Xcode, run
  `xcrun safari-web-extension-converter career141-browser-tracker --macos-only --bundle-identifier com.career141.wfhtracker`,
  build and run the app, then enable the extension in Safari → Settings → Extensions and choose
  **Always Allow on Every Website**. Handing it to staff needs an Apple Developer account (Developer ID
  and notarization, or TestFlight); otherwise Safari runs it only with Develop → Allow Unsigned
  Extensions, which resets when Safari restarts.

Differences in Safari: it has no idle API, so active/idle comes from keyboard and mouse use on
websites, and time outside the browser is not recorded. In Safari and Firefox people can withhold
access to websites; the extension then tracks nothing, shows `!` with an **Allow access** button, and
the report marks the person "Website access off in a browser". The popup also warns when the
computer clock is more than a minute off, since the server refuses activity stamped in the future.

Deploy the web app before handing out extension 1.4.0: an older server masks TA opening IDs and
would drop the new extension's TA pages. Copying a browser profile to another computer copies its
connection too; the two then overwrite each other's totals, so connect each computer separately.

## Checks

    npm test            # backend rules + extension logic
    npm run typecheck

## Not done yet

- Production sign-in: `src/lib/session.ts` uses a local cookie that is refused when
  `NODE_ENV=production`. Swap that one file for Clerk before deploying.
- Production deployment (domains, second Convex backend on the server). See the plan.
