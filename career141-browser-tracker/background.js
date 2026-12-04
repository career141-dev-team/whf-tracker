import { newState, domainOf, dayKey, settle, prune, pageOf, cleanTitle, pageRow, taskRow, taskOf, titleAllowed, cleanLabel, PAGE_CONSENT_VERSION, TIMELINE_CONSENT_VERSION, CONSENT_VERSION, TASK_IDS, MAX_CLICK_LOG } from './core.js';

let queue = Promise.resolve();
let lastUploadAttempt = 0;
let signingIn = false;
// Safari and Firefox let people withhold access to websites; without it no tab address is visible and nothing is tracked.
const ALL_SITES = { origins: ['http://*/*', 'https://*/*'] };
let hostAccess = true;
// Safari has no idle API, so the last keyboard or mouse use a website reported stands in for it.
let lastInputAt = 0;
// Away only after 10 minutes with no keyboard or mouse: calls and reading leave the laptop untouched for a while.
const IDLE_SECONDS = 600;

// Browser and system, so the report can tell one person's browsers apart.
function clientName() {
  const ua = globalThis.navigator?.userAgent ?? '';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Macintosh|Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${browser} · ${os}` : browser;
}
const CLIENT = clientName();

async function idleState(now) {
  if (chrome.idle) return chrome.idle.queryState(IDLE_SECONDS);
  return now - lastInputAt < IDLE_SECONDS * 1000 ? 'active' : 'idle';
}

async function signIn(message) {
  if (message.consent !== true) throw new Error('Accept the tracking notice before starting.');
  const email = String(message.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@career141\.com$/.test(email)) throw new Error('Use your Career141 email address.');
  const origin = systemOrigin(message.origin);
  const { pairing: existing } = await chrome.storage.local.get('pairing');
  if (existing?.email === email && existing.origin === origin && !existing.needsSignIn) return serial(() => checkpoint({ type: 'start', consent: true }));
  if ((await read()).enabled) throw new Error('Pause tracking before signing in to a different account.');
  if (signingIn) throw new Error('Connecting your account. Please wait.');
  signingIn = true;
  try {
    // Verify the existing TA website session without opening another window.
    // Only the hash leaves the extension; the private credential stays here.
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const token = btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
    const tokenHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    const tabs = await chrome.tabs.query({ url: `${origin}/*` });
    const tab = tabs.find(tab => !tab.incognito && tab.id && tab.url && new URL(tab.url).origin === origin);
    if (!tab) throw new Error(`Open ${origin} and sign in with ${email}, then choose Start tracking here.`);
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: async (request) => {
        try {
          const response = await fetch('/api/track', {
            method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(request), signal: AbortSignal.timeout(15000)
          });
          const data = await response.json();
          return { ok: response.ok && data.ok === true, error: data.error };
        } catch { return { ok: false, error: 'Could not connect to the Work From Home Tracker. Check the website and try again.' }; }
      },
      args: [{ email, tokenHash }]
    });
    if (!results[0]?.result?.ok) throw new Error(results[0]?.result?.error || 'Sign in to the Work From Home Tracker website with this email, then choose Start tracking.');
    const pairing = { origin, email, token, sent: {}, lastSyncAt: 0, error: '' };
    const account = await upload(pairing, [], false);
    if (account.email !== email) throw new Error('The signed-in account does not match your Career141 email.');
    return await serial(async () => {
      const previous = await read();
      if (previous.enabled) throw new Error('Pause tracking before changing the account connection.');
      const tracker = newState(); tracker.name = account.name;
      await chrome.storage.local.set({ pairing, tracker, previousTracker: previous });
      return checkpoint({ type: 'start', consent: true });
    });
  } finally { signingIn = false; }
}

function systemOrigin(value) {
  const url = new URL(value);
  if (url.username || url.password || (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)))) throw new Error('Use an HTTPS Work From Home Tracker address, or localhost for development.');
  return url.origin;
}

async function upload(pairing, rows, enabled, pages = [], pageDetail = false, timeline = {}, stoppedAt = 0) {
  const response = await fetch(`${pairing.origin}/api/track/upload`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pairing.token}` },
    body: JSON.stringify({ rows, pages, enabled, pageDetail, client: CLIENT, hostAccess, ...(stoppedAt ? { stoppedAt } : {}), ...timeline }), signal: AbortSignal.timeout(10000), credentials: 'omit', redirect: 'error'
  });
  const data = await response.json();
  if (!response.ok || !data.ok) {
    const error = new Error(data.error || 'Could not upload tracking data.');
    error.status = response.status;
    throw error;
  }
  // The server drops activity stamped over a minute ahead of its clock, so the popup warns about a wrong clock.
  if (Number.isSafeInteger(data.now)) pairing.clockSkewMs = data.now - Date.now();
  return data;
}

async function sync(state, force = false) {
  const { pairing } = await chrome.storage.local.get('pairing');
  if (!pairing || (!force && Date.now() - lastUploadAttempt < 30000)) return;
  lastUploadAttempt = Date.now();
  const { previousTracker } = await chrome.storage.local.get('previousTracker');
  if (previousTracker) {
    prune(previousTracker, Date.now());
    await chrome.storage.local.set({ previousTracker });
  }
  try {
    const sent = pairing.sent || {};
    const entries = Object.entries(state.rows).filter(([key, row]) => sent[key] !== row.lastSeen);
    // Tells the report whether this browser shares pages yet, so admins can see who still has to accept the notice.
    const pageDetail = state.consentVersion >= PAGE_CONSENT_VERSION;
    // An empty upload still reports pause/start and confirms the connection.
    for (let offset = 0; offset < Math.max(entries.length, 1); offset += 200) {
      const batch = entries.slice(offset, offset + 200);
      await upload(pairing, batch.map(([, { name, ...row }]) => row), state.enabled, [], pageDetail, {}, state.stoppedAt || 0);
      for (const [key, row] of batch) sent[key] = row.lastSeen;
    }
    pairing.sent = Object.fromEntries(Object.keys(state.rows).filter(key => sent[key] !== undefined).map(key => [key, sent[key]]));
    const sentPages = pairing.sentPages || {};
    const pageEntries = Object.entries(state.pages || {}).filter(([key, row]) => sentPages[key] !== row.lastSeen);
    for (let offset = 0; offset < pageEntries.length; offset += 100) {
      const batch = pageEntries.slice(offset, offset + 100);
      await upload(pairing, [], state.enabled, batch.map(([, { name, ...row }]) => row), pageDetail);
      for (const [key, row] of batch) sentPages[key] = row.lastSeen;
    }
    pairing.sentPages = Object.fromEntries(Object.keys(state.pages || {}).filter(key => sentPages[key] !== undefined).map(key => [key, sentPages[key]]));
    const sentTasks = pairing.sentTasks || {};
    const taskEntries = Object.entries(state.tasks || {}).filter(([key, row]) => sentTasks[key] !== row.lastSeen);
    for (let offset = 0; offset < taskEntries.length; offset += 100) {
      const batch = taskEntries.slice(offset, offset + 100);
      await upload(pairing, [], state.enabled, [], pageDetail, { tasks: batch.map(([, { name, ...row }]) => row) });
      for (const [key, row] of batch) sentTasks[key] = row.lastSeen;
    }
    pairing.sentTasks = Object.fromEntries(Object.keys(state.tasks || {}).filter(key => sentTasks[key] !== undefined).map(key => [key, sentTasks[key]]));
    // A segment is re-sent whenever it grows; the server keeps the latest copy by its start time.
    const sentTimeline = pairing.sentTimeline || {};
    const version = segment => `${segment.end}/${segment.clicks}/${segment.movementSeconds}`;
    const segments = state.timeline.filter(segment => sentTimeline[segment.start] !== version(segment));
    for (let offset = 0; offset < segments.length; offset += 100) {
      const batch = segments.slice(offset, offset + 100);
      await upload(pairing, [], state.enabled, [], pageDetail, { timeline: batch });
      for (const segment of batch) sentTimeline[segment.start] = version(segment);
    }
    pairing.sentTimeline = Object.fromEntries(state.timeline.filter(segment => sentTimeline[segment.start]).map(segment => [segment.start, sentTimeline[segment.start]]));
    // Clicks are sent once, then dropped from this browser.
    while (state.clickLog.length) {
      const batch = state.clickLog.slice(0, 100);
      await upload(pairing, [], state.enabled, [], pageDetail, { clicks: batch });
      state.clickLog = state.clickLog.slice(batch.length);
      await chrome.storage.local.set({ tracker: state });
    }
    pairing.lastSyncAt = Date.now(); pairing.error = ''; pairing.needsSignIn = false;
  } catch (error) {
    pairing.error = error.message || 'Upload failed. Will retry automatically.';
    if (error.status === 401) pairing.needsSignIn = true;
  }
  await chrome.storage.local.set({ pairing });
}
function serial(task) {
  const result = queue.then(task);
  queue = result.catch(error => console.error('Tracker:', error));
  return result;
}

async function read() {
  const state = (await chrome.storage.local.get('tracker')).tracker || newState();
  // Older versions stored neither: they keep recording domains only until the new notice is accepted.
  state.pages ||= {};
  state.tasks ||= {};
  state.breakMode ||= '';
  state.stoppedAt ||= 0;
  state.manualTask ||= '';
  state.consentVersion ||= 0;
  state.timeline ||= [];
  state.clickLog ||= [];
  const { pairing } = await chrome.storage.local.get('pairing');
  // Older local-pilot versions could be ON with only a typed name. Updating
  // must unlock email sign-in without deleting their existing activity.
  if (state.enabled && (!pairing?.email || !pairing.token)) {
    state.enabled = false;
    state.consent = false;
    state.cursor = null;
    await chrome.storage.local.set({ tracker: state });
  }
  return state;
}

async function selected() {
  const windows = await chrome.windows.getAll({ windowTypes: ['normal'] });
  const win = windows.find(item => item.focused);
  // false: no Chrome window has focus, so the person is in another app. null: Chrome has focus but no website.
  if (!win) return false;
  if (win.incognito) return null;
  const [tab] = await chrome.tabs.query({ active: true, windowId: win.id });
  const domain = tab && !tab.incognito && domainOf(tab.url);
  return domain ? { tabId: tab.id, domain, url: tab.url, title: tab.title } : null;
}

async function badge(state) {
  // Tracking without the page notice accepted sends totals only, so it asks for attention.
  const needsNotice = state.enabled && (state.consentVersion < CONSENT_VERSION || !hostAccess);
  const onBreak = state.enabled && Boolean(state.breakMode);
  await chrome.action.setBadgeText({ text: needsNotice ? '!' : onBreak ? 'BRK' : state.enabled ? 'ON' : '' });
  await chrome.action.setBadgeBackgroundColor({ color: needsNotice ? '#b35c00' : onBreak ? '#b45309' : '#157347' });
  await chrome.action.setTitle({ title: needsNotice ? !hostAccess ? 'TA tracking ON — open to allow access to websites' : 'TA tracking ON — open to accept the new tracking notice' : onBreak ? `On ${state.breakMode} — open to resume` : state.enabled ? 'TA tracking ON — click to pause' : 'TA tracking paused' });
}

async function checkpoint(command, sender) {
  const state = await read();
  const now = Date.now();
  settle(state, now);
  prune(state, now);
  try { hostAccess = await chrome.permissions?.contains(ALL_SITES) ?? true; } catch { hostAccess = true; }
  if (command?.type === 'activity' && (command.clicks > 0 || command.scrolls > 0 || command.movementSeconds > 0 || command.typed === true)) lastInputAt = now;
  let tab = await selected();

  if (command?.type === 'start') {
    const { pairing } = await chrome.storage.local.get('pairing');
    if (!pairing?.email || !pairing.token || !state.name || command.consent !== true) throw new Error('Connect your account and accept the tracking notice.');
    state.consent = true;
    state.consentVersion = CONSENT_VERSION;
    state.enabled = true;
    state.stoppedAt = 0;
  }
  if (command?.type === 'accept-page-detail') {
    if (command.consent !== true) throw new Error('Tick the notice box before accepting.');
    state.consentVersion = CONSENT_VERSION;
  }
  if (command?.type === 'pause') { state.enabled = false; state.breakMode = ''; }
  if (command?.type === 'stop') { state.enabled = false; state.breakMode = ''; state.stoppedAt = now; state.manualTask = ''; }
  if (command?.type === 'set-task') { state.manualTask = TASK_IDS.has(command.task) ? command.task : ''; }
  if (command?.type === 'start-break' && state.enabled) { state.breakMode = command.breakType === 'lunch' ? 'lunch' : 'break'; }
  if (command?.type === 'end-break') { state.breakMode = ''; }
  if (command?.type === 'clear') {
    Object.assign(state, newState());
  }

  const idle = await idleState(now);
  if (state.enabled && state.breakMode && state.consentVersion >= TIMELINE_CONSENT_VERSION) {
    state.cursor = { at: now, active: false, breakType: state.breakMode };
  } else if (state.enabled && tab) {
    // Page and title are kept only under the current notice; the full URL is never stored.
    const page = state.consentVersion >= PAGE_CONSENT_VERSION ? pageOf(tab.url) : null;
    const recentContext = state.lastContext && state.lastContext.domain === tab.domain && now - state.lastContext.at < 60000 ? state.lastContext.context : '';
    const context = command?.type === 'activity' && typeof command.context === 'string' && sender?.tab?.id === tab.tabId ? command.context.slice(0, 200) : recentContext;
    if (command?.type === 'activity' && sender?.tab?.id === tab.tabId) state.lastContext = { domain: tab.domain, context, at: now };
    const autoTask = state.consentVersion >= CONSENT_VERSION ? taskOf(tab.domain, page?.path || '', context, tab.title) : '';
    const task = state.manualTask && TASK_IDS.has(state.manualTask) ? state.manualTask : autoTask;
    state.cursor = { tabId: tab.tabId, domain: tab.domain, page, title: page && titleAllowed(page.domain) ? cleanTitle(tab.title) : '', task, at: now, active: idle === 'active' };
    // Validate sender and foreground tab; never trust page-provided URLs.
    if (command?.type === 'activity' && idle === 'active' && sender?.tab?.id === tab.tabId && !sender.tab.incognito && domainOf(sender.url) === tab.domain) {
      const key = JSON.stringify([dayKey(now), state.name, tab.domain]);
      const row = state.rows[key] ||= {
        date: dayKey(now), name: state.name, domain: tab.domain,
        foregroundMs: 0, activeMs: 0, idleMs: 0,
        clicks: 0, scrolls: 0, movementSeconds: 0, lastSeen: now
      };
      const pageBucket = page && pageRow(state, dayKey(now), tab.domain, page.path, state.cursor.title, now);
      const taskBucket = task && TASK_IDS.has(task) ? taskRow(state, dayKey(now), task, tab.domain, now) : null;
      // settle() just ended the current timeline segment at now, so it is the last one.
      const segment = state.timeline.at(-1);
      const current = segment?.end === now && segment.kind === 'page' && segment.domain === tab.domain && segment.path === (page?.path || '') ? segment : null;
      for (const field of ['clicks', 'scrolls', 'movementSeconds']) {
        const value = Number(command[field]);
        const amount = Number.isFinite(value) ? Math.max(0, Math.min(field === 'movementSeconds' ? 30 : 1000, Math.floor(value))) : 0;
        row[field] += amount;
        if (pageBucket) pageBucket[field] += amount;
        if (taskBucket && field === 'clicks') taskBucket.clicks += amount;
        if (current && field !== 'scrolls') current[field] += amount;
      }
      row.lastSeen = now;
      if (pageBucket) pageBucket.lastSeen = now;
      if (taskBucket) taskBucket.lastSeen = now;
      if (state.consentVersion >= TIMELINE_CONSENT_VERSION && Array.isArray(command.events)) {
        // Labels and link targets only where page detail and titles are allowed (not webmail or Outlook).
        const detail = Boolean(page) && titleAllowed(tab.domain);
        for (const event of command.events.slice(0, 50)) {
          const at = Number.isSafeInteger(event?.at) && event.at <= now && event.at > now - 30000 ? event.at : now;
          const link = detail && typeof event?.href === 'string' ? pageOf(event.href) : null;
          state.clickLog.push({ date: dayKey(at), at, domain: tab.domain, path: page?.path || '', label: detail ? cleanLabel(event?.label) : '', link: link ? link.domain + link.path : '' });
        }
        if (state.clickLog.length > MAX_CLICK_LOG) state.clickLog.splice(0, state.clickLog.length - MAX_CLICK_LOG);
      }
    }
  } else if (state.enabled && tab === false && state.consentVersion >= TIMELINE_CONSENT_VERSION && chrome.idle) {
    // Without an idle API (Safari) use outside the browser cannot be told from being away, so that time is left out.
    const task = state.manualTask && TASK_IDS.has(state.manualTask) ? state.manualTask : '';
    state.cursor = { at: now, active: idle === 'active', ...(task ? { task } : {}) };
  }
  state.updatedAt = now;
  await chrome.storage.local.set({ tracker: state });
  // Some browsers support the badge only in part; a failure there must not stop saving and uploading.
  await badge(state).catch(() => {});
  await sync(state, command?.type === 'start' || command?.type === 'pause' || command?.type === 'stop');
  return state;
}

function tick() { serial(() => checkpoint()).catch(() => {}); }
chrome.tabs.onActivated.addListener(tick);
// A single-page site (YouTube, LinkedIn) changes the URL first and the title a moment later, and
// some titles change constantly. So a title change checkpoints at most once every 3 seconds.
let titleTimer = null;
chrome.tabs.onUpdated.addListener((_id, change) => {
  if (change.url || change.status === 'complete') tick();
  else if (change.title && !titleTimer) titleTimer = setTimeout(() => { titleTimer = null; tick(); }, 3000);
});
chrome.tabs.onRemoved.addListener(tick);
chrome.windows.onFocusChanged.addListener(tick);
chrome.idle?.onStateChanged.addListener(tick);
chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === 'checkpoint') tick(); });

async function initialize() {
  await chrome.idle?.setDetectionInterval(IDLE_SECONDS);
  await chrome.alarms.create('checkpoint', { periodInMinutes: 0.5 });
  // Across browser restarts the previous foreground state is unknown.
  const state = await read();
  state.cursor = null;
  await chrome.storage.local.set({ tracker: state });
  return checkpoint();
}
chrome.runtime.onInstalled.addListener(() => { serial(initialize).catch(() => {}); });
chrome.runtime.onStartup.addListener(() => { serial(initialize).catch(() => {}); });

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const page = sender.url || '';
  const trustedUI = page === chrome.runtime.getURL('popup.html');
  if (!message || (message.type !== 'activity' && !trustedUI)) return false;
  if (message.type === 'sign-in' && trustedUI) {
    signIn(message).then(state => sendResponse({ ok: true, state })).catch(error => sendResponse({ ok: false, error: error.message }));
    return true;
  }
  if (!['activity', 'start', 'pause', 'stop', 'set-task', 'status', 'accept-page-detail', 'start-break', 'end-break'].includes(message.type)) return false;
  serial(() => checkpoint(message, sender))
    .then(state => sendResponse({ ok: true, ...(message.type === 'activity' ? {} : { state }) }))
    .catch(error => sendResponse({ ok: false, error: error.message }));
  return true;
});
