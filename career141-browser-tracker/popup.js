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
    let access = true;
    try { access = await chrome.permissions?.contains(ALL_SITES) ?? true; } catch { /* Not supported: assume granted. */ }
    $('access').hidden = access;
    const skew = Math.round((pairing?.clockSkewMs ?? 0) / 60000);
    $('clock').hidden = Math.abs(pairing?.clockSkewMs ?? 0) <= 60000;
    $('clock').textContent = `Your computer clock is ${Math.abs(skew)} min ${skew > 0 ? 'behind' : 'ahead'}. Set the clock to update automatically, or activity is lost.`;
    $('sync').textContent = pairing?.error || (pairing?.lastSyncAt ? `Last upload: ${new Date(pairing.lastSyncAt).toLocaleTimeString()}` : 'No activity uploaded yet.');
  } catch (error) { $('error').textContent = error.message; $('start').disabled = false; $('accept').disabled = !$('consent').checked; }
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
$('accept').onclick = () => { $('accept').disabled = true; return send({ type: 'accept-page-detail', consent: $('consent').checked }); };
$('consent').onchange = () => { $('accept').disabled = !$('consent').checked; };
$('origin').oninput = () => { $('destination').textContent = `Reports go to: ${$('origin').value}`; };
send({ type: 'status' });
