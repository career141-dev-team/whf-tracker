const $ = id => document.getElementById(id);
async function send(payload) {
  $('error').textContent = '';
  try {
    const response = await chrome.runtime.sendMessage(payload);
    if (!response?.ok) throw new Error(response?.error || 'Could not reach tracker.');
    const state = response.state;
    const { pairing } = await chrome.storage.local.get('pairing');
    const connected = Boolean(pairing?.email && pairing.token);
    const tracking = connected && state.enabled;
    $('status').textContent = tracking ? `Tracking ON · ${state.name}` : connected ? 'Tracking paused' : 'Sign in to start tracking';
    $('account').textContent = connected ? `Signed in as ${pairing.email}` : 'Enter your Career141 email below.';
    $('origin').value = pairing?.origin || $('origin').value;
    $('email').value = pairing?.email || $('email').value;
    $('email').disabled = tracking;
    $('origin').disabled = tracking;
    // The notice changed with the activity timeline (version 3), so it must be ticked again.
    // Only ever ticks: a late reply must not undo a box the person has just ticked.
    if (state.consentVersion >= 3) $('consent').checked = true;
    $('upgrade').hidden = !(tracking && state.consentVersion < 3);
    $('accept').disabled = !$('consent').checked;
    $('start').disabled = tracking;
    $('pause').disabled = !tracking;
    $('destination').textContent = `Reports go to: ${$('origin').value}`;
    $('sync').textContent = pairing?.error || (pairing?.lastSyncAt ? `Last upload: ${new Date(pairing.lastSyncAt).toLocaleTimeString()}` : 'No activity uploaded yet.');
  } catch (error) { $('error').textContent = error.message; $('start').disabled = false; $('accept').disabled = !$('consent').checked; }
}
$('start').onclick = async () => {
  $('start').disabled = true;
  await send({ type: 'sign-in', origin: $('origin').value, email: $('email').value, consent: $('consent').checked });
};
$('pause').onclick = () => send({ type: 'pause' });
$('accept').onclick = () => { $('accept').disabled = true; return send({ type: 'accept-page-detail', consent: $('consent').checked }); };
$('consent').onchange = () => { $('accept').disabled = !$('consent').checked; };
$('origin').oninput = () => { $('destination').textContent = `Reports go to: ${$('origin').value}`; };
send({ type: 'status' });
