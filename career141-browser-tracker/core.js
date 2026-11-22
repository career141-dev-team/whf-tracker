export const MAX_GAP_MS = 75000;
export const RETENTION_MS = 30 * 86400000;
// Page buckets are only needed until uploaded, so they are pruned sooner than domain rows.
export const PAGE_RETENTION_MS = 7 * 86400000;
export const MAX_PAGES_PER_DOMAIN = 200;
// Our own sites (career141.com and every subdomain: TA System, ops, ...) keep full page ids and up to 1000 pages a day.
export const OWN_DOMAINS = ['career141.com'];
export const TA_DOMAINS = ['ta-system.career141.com', 'aura.career141.com'];
const MAX_TA_PAGES = 1000;
export const OTHER_PAGES = '/*other*';
// Notice version that covers page addresses and titles.
export const PAGE_CONSENT_VERSION = 2;
// Notice version that adds the timeline: click labels and time outside the browser.
export const CONSENT_VERSION = 3;
export const MAX_TIMELINE = 5000;
export const MAX_CLICK_LOG = 5000;

// Domains where only the time is recorded, never page addresses or titles:
// webmail titles hold subjects, and the rest are sign-in or secret stores.
const NO_PAGE_DETAIL = ['mail.google.com', 'mail.yahoo.com',
  'accounts.google.com', 'login.microsoftonline.com', '1password.com', 'bitwarden.com', 'lastpass.com', 'dashlane.com'];
// Query parameters that name the page itself. Every other query string is dropped.
const QUERY_ALLOW = { 'youtube.com': ['v'] };
// Sites where the long id in the path is the page itself (a sheet, a file, a Recruiter profile, a TA opening), so it is kept.
const KEEP_IDS = ['docs.google.com', 'drive.google.com', 'linkedin.com', ...OWN_DOMAINS];
// Outlook is recorded by folder only (inbox, sent items, calendar): the path stops before a message id and titles are never kept.
const FOLDER_ONLY = ['outlook.office.com', 'outlook.office365.com', 'outlook.live.com'];
const onDomain = (domain, list) => list.find(d => domain === d || domain.endsWith('.' + d));

export function domainOf(url) {
  try {
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol)) return null;
    return parsed.hostname.toLowerCase().replace(/^www\./, '');
  } catch { return null; }
}

export const pageDetailAllowed = domain => !onDomain(domain, NO_PAGE_DETAIL);
export const titleAllowed = domain => !onDomain(domain, FOLDER_ONLY);

/**
 * The page a URL is recorded as: its path, plus any allowlisted query parameter.
 * Fragments and other query strings are never kept, and a long id-like path
 * segment (a share link, a reset token) is masked as `*`, except on KEEP_IDS sites,
 * and Outlook keeps only the folder. The server runs the
 * same function over what it receives and refuses anything it would change.
 * shortcut: the mask is a length-and-digit heuristic, tighten if real ids slip through.
 */
export function pageOf(url) {
  const domain = domainOf(url);
  if (!domain || !pageDetailAllowed(domain)) return null;
  const parsed = new URL(url);
  const keepIds = onDomain(domain, KEEP_IDS);
  let parts = parsed.pathname.split('/').map(part => !keepIds && /^[A-Za-z0-9_-]{28,}$/.test(part) && /\d/.test(part) ? '*' : part);
  if (onDomain(domain, FOLDER_ONLY)) {
    const cut = parts.findIndex(part => part === 'id' || part === '*');
    if (cut > 0) parts = parts.slice(0, cut);
  }
  const path = parts.join('/');
  const keys = QUERY_ALLOW[onDomain(domain, Object.keys(QUERY_ALLOW))] ?? [];
  const query = keys.filter(key => parsed.searchParams.has(key)).map(key => `${key}=${encodeURIComponent(parsed.searchParams.get(key))}`);
  return { domain, path: (path + (query.length ? '?' + query.join('&') : '')).slice(0, 300) };
}

export const cleanTitle = title => String(title ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200);
export const cleanLabel = label => String(label ?? '').replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 80);

export function dayKey(time) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date(time));
}

export function newState() {
  return { enabled: false, name: '', consent: false, consentVersion: 0, cursor: null, rows: {}, pages: {}, timeline: [], clickLog: [], gapsMs: 0, updatedAt: 0 };
}

/** The bucket for one page on one day. Past the per-domain cap, pages fold into one row so sums still add up. */
export function pageRow(state, date, domain, path, title, lastSeen) {
  const pages = state.pages ||= {};
  let key = JSON.stringify([date, state.name, domain, path]);
  if (!pages[key]) {
    let count = 0;
    for (const row of Object.values(pages)) if (row.date === date && row.domain === domain) count++;
    if (count >= (onDomain(domain, OWN_DOMAINS) ? MAX_TA_PAGES : MAX_PAGES_PER_DOMAIN)) { path = OTHER_PAGES; key = JSON.stringify([date, state.name, domain, path]); }
  }
  return pages[key] ||= {
    date, name: state.name, domain, path, title: path === OTHER_PAGES ? '' : title,
    foregroundMs: 0, activeMs: 0, idleMs: 0, clicks: 0, scrolls: 0, movementSeconds: 0, lastSeen
  };
}

/**
 * Extends the timeline with one checkpointed interval. A cursor with no domain is time outside the browser:
 * 'outside' while the computer is in use, 'away' when idle or locked. A segment grows while nothing changes.
 */
export function addTimeline(state, cursor, start, end) {
  const timeline = state.timeline ||= [];
  const kind = cursor.domain ? 'page' : cursor.active ? 'outside' : 'away';
  const domain = cursor.domain || '', path = cursor.page?.path || '', date = dayKey(start);
  const last = timeline.at(-1);
  let segment = last && last.end === start && last.date === date && last.kind === kind && last.domain === domain && last.path === path ? last : null;
  if (!segment) timeline.push(segment = { date, start, end: start, kind, domain, path, title: '', activeMs: 0, idleMs: 0, movementSeconds: 0, clicks: 0 });
  segment.end = end;
  segment[cursor.active ? 'activeMs' : 'idleMs'] += end - start;
  if (cursor.title) segment.title = cursor.title;
  if (timeline.length > MAX_TIMELINE) timeline.splice(0, timeline.length - MAX_TIMELINE);
}

// Only checkpointed intervals are credited. Long sleep/crash gaps are never
// silently assigned to the last website. Buckets split at Colombo midnight.
export function settle(state, now) {
  const cursor = state.cursor;
  if (!cursor) return;
  const elapsed = now - cursor.at;
  if (elapsed <= 0) { state.cursor = null; return; }
  if (elapsed > MAX_GAP_MS) {
    state.gapsMs += elapsed;
    state.cursor = null;
    return;
  }
  let start = cursor.at;
  while (start < now) {
    const date = dayKey(start);
    const nextMidnight = Date.parse(date + 'T00:00:00+05:30') + 86400000;
    const end = Math.min(now, nextMidnight);
    if (state.consentVersion >= CONSENT_VERSION) addTimeline(state, cursor, start, end);
    // Outside-browser time is on the timeline only, never in website totals.
    if (!cursor.domain) { start = end; continue; }
    const key = JSON.stringify([date, state.name, cursor.domain]);
    const row = state.rows[key] ||= {
      date, name: state.name, domain: cursor.domain,
      foregroundMs: 0, activeMs: 0, idleMs: 0,
      clicks: 0, scrolls: 0, movementSeconds: 0, lastSeen: end
    };
    const targets = [row];
    if (cursor.page) {
      const page = pageRow(state, date, cursor.domain, cursor.page.path, cursor.title, end);
      if (cursor.title && page.path !== OTHER_PAGES) page.title = cursor.title;
      targets.push(page);
    }
    for (const target of targets) {
      target.foregroundMs += end - start;
      target[cursor.active ? 'activeMs' : 'idleMs'] += end - start;
      target.lastSeen = end;
    }
    start = end;
  }
  state.cursor = null;
}

export function prune(state, now) {
  for (const [key, row] of Object.entries(state.rows)) {
    if (row.lastSeen < now - RETENTION_MS) delete state.rows[key];
  }
  for (const [key, row] of Object.entries(state.pages ||= {})) {
    if (row.lastSeen < now - PAGE_RETENTION_MS) delete state.pages[key];
  }
  state.timeline = (state.timeline || []).filter(segment => segment.end >= now - PAGE_RETENTION_MS);
  state.clickLog = (state.clickLog || []).filter(click => click.at >= now - PAGE_RETENTION_MS);
}
