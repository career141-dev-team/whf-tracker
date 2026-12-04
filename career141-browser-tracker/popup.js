import { TASK_CATALOG } from './core.js';

const $ = id => document.getElementById(id);
const ALL_SITES = { origins: ['http://*/*', 'https://*/*'] };

// Populate the optional manual task override dropdown grouped by category.
const taskSelect = $('active-task');
const byGroup = new Map();
for (const [id, meta] of Object.entries(TASK_CATALOG)) {
  const list = byGroup.get(meta.group) || [];
  list.push([id, meta.label]);
  byGroup.set(meta.group, list);
}
for (const [group, items] of byGroup) {
  const optgroup = document.createElement('optgroup');
  optgroup.label = group;
  for (const [id, label] of items) {
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = label;
    optgroup.appendChild(opt);
  }
  taskSelect.appendChild(optgroup);
}

async function send(payload) {
  $('error').textContent = '';
  try {
    const response = await chrome.runtime.sendMessage(payload);
    if (!response?.ok) throw new Error(response?.error || 'Could not reach tracker.');
    const state = response.state;
    const { pairing } = await chrome.storage.local.get('pairing');
    const connected = Boolean(pairing?.email && pairing.token);
    const tracking = connected && state.enabled;
    const onBreak = tracking && Boolean(state.breakMode);

    const stopped = connected && !tracking && Boolean(state.stoppedAt);

    $('status-pill').dataset.state = onBreak ? 'paused' : tracking ? 'on' : stopped ? 'stopped' : connected ? 'paused' : 'signed-out';
    $('status').textContent = onBreak
      ? `${state.breakMode === 'lunch' ? 'Lunch' : 'Break'} · ${state.name}`
      : tracking ? `Active · ${state.name}` : stopped ? 'Stopped for the day' : connected ? 'Paused' : 'Signed out';

    $('account').hidden = !connected;
    $('account').textContent = connected ? pairing.email : '';

    $('origin').value = pairing?.origin || $('origin').value;
    $('email').value = pairing?.email || $('email').value;
    $('email').disabled = tracking;
    $('origin').disabled = tracking;
    $('email-group').hidden = tracking;

    // The notice changed with task-level tracking (version 4), so it must be ticked again.
    // Only ever ticks: a late reply must not undo a box the person has just ticked.
    if (state.consentVersion >= 4) $('consent').checked = true;
    const needsConsent = !connected || state.consentVersion < 4;
    $('consent-group').hidden = !needsConsent;
    $('upgrade').hidden = !(tracking && state.consentVersion < 4);
    $('accept').disabled = !$('consent').checked;

    $('task-group').hidden = !tracking;
    $('active-task').value = state.manualTask || '';
    $('start').textContent = connected ? (stopped ? 'Start' : 'Continue') : 'Start';
    $('start').disabled = tracking;
    $('pause').disabled = !tracking;
    $('stop').disabled = !tracking && !connected;
    $('stop').hidden = !connected || stopped;

    $('break-actions').hidden = !tracking;
    $('lunch').hidden = onBreak;
    $('short-break').hidden = onBreak;
    $('end-break').hidden = !onBreak;
    $('destination').textContent = `Syncing to ${$('origin').value}`;

    let access = true;
    try { access = await chrome.permissions?.contains(ALL_SITES) ?? true; } catch { /* Not supported: assume granted. */ }
    $('access').hidden = access;

    const skew = Math.round((pairing?.clockSkewMs ?? 0) / 60000);
    $('clock').hidden = Math.abs(pairing?.clockSkewMs ?? 0) <= 60000;
    $('clock').textContent = `Clock is ${Math.abs(skew)} min ${skew > 0 ? 'behind' : 'ahead'}. Enable automatic time so activity isn't lost.`;

    $('sync').textContent = pairing?.error || (stopped && state.stoppedAt ? `Stopped at ${new Date(state.stoppedAt).toLocaleTimeString()}` : pairing?.lastSyncAt ? `Last sync: ${new Date(pairing.lastSyncAt).toLocaleTimeString()}` : 'Not synced yet.');
  } catch (error) {
    $('error').textContent = error.message;
    $('start').disabled = false;
    $('accept').disabled = !$('consent').checked;
  }
}

$('start').onclick = async () => {
  $('start').disabled = true;
  await send({ type: 'sign-in', origin: $('origin').value, email: $('email').value, consent: $('consent').checked });
};

// The request must come from this click; Safari may instead ask the person to allow access in its settings.
$('allow').onclick = async () => {
  try { await chrome.permissions.request(ALL_SITES); } catch (error) { $('error').textContent = error.message; }
  await send({ type: 'status' });
};

$('pause').onclick = () => send({ type: 'pause' });
$('stop').onclick = () => send({ type: 'stop' });
$('active-task').onchange = () => send({ type: 'set-task', task: $('active-task').value });
$('lunch').onclick = () => send({ type: 'start-break', breakType: 'lunch' });
$('short-break').onclick = () => send({ type: 'start-break', breakType: 'break' });
$('end-break').onclick = () => send({ type: 'end-break' });
$('accept').onclick = () => { $('accept').disabled = true; return send({ type: 'accept-page-detail', consent: $('consent').checked }); };
$('consent').onchange = () => { $('accept').disabled = !$('consent').checked; };
$('origin').oninput = () => { $('destination').textContent = `Syncing to ${$('origin').value}`; };
send({ type: 'status' });
