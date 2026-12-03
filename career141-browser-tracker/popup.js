const $ = id => document.getElementById(id);
const ALL_SITES = { origins: ['http://*/*', 'https://*/*'] };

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

    $('status-pill').dataset.state = onBreak ? 'paused' : tracking ? 'on' : connected ? 'paused' : 'signed-out';
    $('status').textContent = onBreak
      ? `On ${state.breakMode === 'lunch' ? 'Lunch' : 'Break'} · ${state.name}`
      : tracking ? `Tracking ON · ${state.name}` : connected ? 'Paused' : 'Not signed in';

    $('account').hidden = !connected;
    $('account').textContent = connected ? `Signed in as ${pairing.email}` : '';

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

    $('start').textContent = connected ? 'Resume' : 'Start tracking';
    $('start').disabled = tracking;
    $('pause').disabled = !tracking;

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

    $('sync').textContent = pairing?.error || (pairing?.lastSyncAt ? `Last upload: ${new Date(pairing.lastSyncAt).toLocaleTimeString()}` : 'No uploads yet.');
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
$('lunch').onclick = () => send({ type: 'start-break', breakType: 'lunch' });
$('short-break').onclick = () => send({ type: 'start-break', breakType: 'break' });
$('end-break').onclick = () => send({ type: 'end-break' });
$('accept').onclick = () => { $('accept').disabled = true; return send({ type: 'accept-page-detail', consent: $('consent').checked }); };
$('consent').onchange = () => { $('accept').disabled = !$('consent').checked; };
$('origin').oninput = () => { $('destination').textContent = `Syncing to ${$('origin').value}`; };
send({ type: 'status' });
