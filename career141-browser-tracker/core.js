export const MAX_GAP_MS = 75000;
export const RETENTION_MS = 30 * 86400000;
// Page buckets are only needed until uploaded, so they are pruned sooner than domain rows.
export const PAGE_RETENTION_MS = 7 * 86400000;
export const MAX_PAGES_PER_DOMAIN = 200;
// Our own sites (career141.com and every subdomain: TA System, ops, ...) keep full page ids and up to 1000 pages a day.
export const OWN_DOMAINS = ['career141.com'];
export const TA_DOMAINS = ['ta-system.career141.com', 'tasystem.career141.com', 'new.career141.com', 'aura.career141.com'];
const MAX_TA_PAGES = 1000;
export const OTHER_PAGES = '/*other*';
// Notice version that covers page addresses and titles.
export const PAGE_CONSENT_VERSION = 2;
// Notice version that adds the timeline: click labels and time outside the browser.
export const TIMELINE_CONSENT_VERSION = 3;
// Notice version that adds task-level context detection (active tab/modal/section heading).
export const CONSENT_VERSION = 4;
export const MAX_TIMELINE = 5000;
export const MAX_CLICK_LOG = 5000;

export const TASK_CATALOG = {
  candidate_create: { label: 'New candidate profile creation', group: 'Candidate Profile' },
  candidate_update: { label: 'Existing profile update', group: 'Candidate Profile' },
  cv_upload: { label: 'CV uploading', group: 'Candidate Profile' },
  contact_update: { label: 'Contact detail updates', group: 'Candidate Profile' },
  employment_history: { label: 'Employment history', group: 'Candidate Profile' },
  qualification_update: { label: 'Qualification updates', group: 'Candidate Profile' },
  salary_details: { label: 'Salary details', group: 'Candidate Profile' },
  candidate_remarks: { label: 'Candidate remarks', group: 'Candidate Profile' },
  profile_categorisation: { label: 'Profile categorisation', group: 'Candidate Profile' },
  job_allocation: { label: 'Job allocation', group: 'Candidate Profile' },
  jd_prep: { label: 'Job Description preparation', group: 'Job & Sourcing' },
  job_post_create: { label: 'Job post creation', group: 'Job & Sourcing' },
  job_post_edit: { label: 'Job post editing', group: 'Job & Sourcing' },
  aura_job_create: { label: 'AURA job creation', group: 'Job & Sourcing' },
  linkedin_job_post: { label: 'LinkedIn job posting', group: 'Job & Sourcing' },
  linkedin_recruiter_post: { label: 'LinkedIn Recruiter post', group: 'Job & Sourcing' },
  snippet_create: { label: 'Snippet creation', group: 'Job & Sourcing' },
  snippet_edit: { label: 'Snippet editing', group: 'Job & Sourcing' },
  social_media_post: { label: 'Social media posting', group: 'Job & Sourcing' },
};
export const TASK_IDS = new Set(Object.keys(TASK_CATALOG));

/** Classify a website visit + DOM section/modal context into a standardized TA task ID, or "". */
export function taskOf(domain, path = '', context = '') {
  const d = String(domain || '').toLowerCase().replace(/^www\./, '');
  const p = String(path || '').toLowerCase();
  const c = String(context || '').toLowerCase();
  const text = `${p} ${c}`;

  if (d === 'linkedin.com' || d.endsWith('.linkedin.com')) {
    if (/\/(talent|recruiter)(\/|$)/.test(p) && /(post|publish|create|campaign|project|job)/.test(text)) return 'linkedin_recruiter_post';
    if (/\/(hiring|jobs\/(post|create)|job-posting)/.test(p) || /(post a job|create job|publish job)/.test(c)) return 'linkedin_job_post';
    return '';
  }
  if (d === 'facebook.com' || d.endsWith('.facebook.com')) {
    if (p.includes('/groups/') || /(group|post|vacancy|job)/.test(c)) return 'social_media_post';
    return '';
  }
  if (d === 'web.whatsapp.com') {
    if (/(channel|updates|post|vacancy|job|hiring)/.test(c)) return 'social_media_post';
    return '';
  }

  const isWorkApp = onDomain(d, OWN_DOMAINS) || d === 'localhost';
  if (!isWorkApp) return '';

  // Candidate profile sub-tasks (AURA & TA Systems)
  if (/(cv|resume)/.test(text) && /(upload|attach|file|drop|browse)/.test(text)) return 'cv_upload';
  if (/(contact|phone|mobile|email address)/.test(text) && /(update|edit|add|detail|info)/.test(text)) return 'contact_update';
  if (/(employment|work history|previous employment|career history|experience)/.test(text)) return 'employment_history';
  if (/(qualification|education|degree|academic)/.test(text)) return 'qualification_update';
  if (/(salary|compensation|expected pay|current pay|ctc)/.test(text)) return 'salary_details';
  if (/(remark|screening note|comment|feedback)/.test(text)) return 'candidate_remarks';
  if (/(categoris|categoriz|tag|classif|assign candidate)/.test(text)) return 'profile_categorisation';
  if (/(allocat|shortlist|associate.*vacanc|link.*job|assign.*job)/.test(text)) return 'job_allocation';

  // Job posting & snippet tasks
  if (/snippet/.test(text)) return /(edit|update|revise|customis|customiz|modify)/.test(text) ? 'snippet_edit' : 'snippet_create';
  if (/(\/jd\b|job description|prepare jd)/.test(text)) return 'jd_prep';
  if (/(job|opening|vacancy|advert)/.test(text)) {
    if (/(edit|update|modify)/.test(text)) return 'job_post_edit';
    if (d === 'aura.career141.com' && /(new|create|add)/.test(text)) return 'aura_job_create';
    if (/(new|create|add|publish|post)/.test(text)) return 'job_post_create';
  }
  if (/candidate/.test(text) && /(new|create|add)/.test(text)) return 'candidate_create';
  if (/(candidate|profile)/.test(text)) return 'candidate_update';
  return '';
}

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
  return { enabled: false, name: '', consent: false, consentVersion: 0, breakMode: '', cursor: null, rows: {}, pages: {}, tasks: {}, timeline: [], clickLog: [], gapsMs: 0, updatedAt: 0 };
}

/** The bucket for one standardized TA task on one day and domain. */
export function taskRow(state, date, task, domain, lastSeen) {
  const tasks = state.tasks ||= {};
  const key = JSON.stringify([date, state.name, task, domain]);
  return tasks[key] ||= {
    date, name: state.name, task, domain,
    foregroundMs: 0, activeMs: 0, idleMs: 0, clicks: 0, sessions: 0, lastSeen
  };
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
  const kind = cursor.breakType ? cursor.breakType : cursor.domain ? 'page' : cursor.active ? 'outside' : 'away';
  const domain = cursor.breakType ? '' : (cursor.domain || ''), path = cursor.breakType ? '' : (cursor.page?.path || ''), date = dayKey(start);
  const task = !cursor.breakType && cursor.domain ? (cursor.task || '') : '';
  const last = timeline.at(-1);
  let segment = last && last.end === start && last.date === date && last.kind === kind && last.domain === domain && last.path === path && (last.task || '') === task ? last : null;
  if (!segment) timeline.push(segment = { date, start, end: start, kind, domain, path, title: '', ...(task ? { task } : {}), activeMs: 0, idleMs: 0, movementSeconds: 0, clicks: 0 });
  segment.end = end;
  segment[cursor.active && !cursor.breakType ? 'activeMs' : 'idleMs'] += end - start;
  if (cursor.title && !cursor.breakType) segment.title = cursor.title;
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
    if (state.consentVersion >= TIMELINE_CONSENT_VERSION) addTimeline(state, cursor, start, end);
    // Outside-browser time and explicit breaks are on the timeline only, never in website totals.
    if (!cursor.domain || cursor.breakType) { start = end; continue; }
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
    if (cursor.task && TASK_IDS.has(cursor.task)) {
      const tRow = taskRow(state, date, cursor.task, cursor.domain, end);
      const prev = state.lastTask;
      if (!prev || prev.date !== date || prev.task !== cursor.task || prev.domain !== cursor.domain || start - prev.at > MAX_GAP_MS) {
        tRow.sessions += 1;
      }
      state.lastTask = { date, task: cursor.task, domain: cursor.domain, at: end };
      targets.push(tRow);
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
  for (const [key, row] of Object.entries(state.tasks ||= {})) {
    if (row.lastSeen < now - PAGE_RETENTION_MS) delete state.tasks[key];
  }
  state.timeline = (state.timeline || []).filter(segment => segment.end >= now - PAGE_RETENTION_MS);
  state.clickLog = (state.clickLog || []).filter(click => click.at >= now - PAGE_RETENTION_MS);
}
