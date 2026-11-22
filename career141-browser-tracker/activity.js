(() => {
  // Counts, plus the label of a clicked link or button. Never input values or typed text.
  let clicks = 0, scrolls = 0, typed = false;
  let events = [];
  let movement = new Set();
  let lastScroll = 0;
  const visible = () => document.visibilityState === 'visible' && document.hasFocus();
  document.addEventListener('click', event => {
    if (!event.isTrusted || !visible()) return;
    clicks++;
    const target = event.target instanceof Element ? event.target : null;
    // Clicks in form fields or editable areas keep no label: the text there is what the person typed.
    const field = target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
    const control = !field && target?.closest('a[href], button, summary, [role=button], [role=link], [role=tab], [role=menuitem], [role=option]');
    if (events.length < 50) events.push({
      at: Date.now(),
      label: control ? (control.getAttribute('aria-label') || control.innerText || control.title || '').slice(0, 200) : '',
      href: control?.closest('a[href]')?.href || ''
    });
  }, { passive: true, capture: true });
  document.addEventListener('scroll', event => {
    if (event.isTrusted && visible() && Date.now() - lastScroll > 250) {
      scrolls++;
      lastScroll = Date.now();
    }
  }, { passive: true, capture: true });
  // Only that a key was pressed, for browsers without an idle API (Safari). Never which key.
  document.addEventListener('keydown', event => { if (event.isTrusted && visible()) typed = true; }, { passive: true, capture: true });
  document.addEventListener('mousemove', event => {
    if (event.isTrusted && visible()) movement.add(Math.floor(Date.now() / 1000));
  }, { passive: true });
  async function flush() {
    const payload = { type: 'activity', clicks, scrolls, movementSeconds: movement.size, typed, events };
    clicks = scrolls = 0;
    typed = false;
    events = [];
    movement.clear();
    if (!visible()) return;
    try { await chrome.runtime.sendMessage(payload); } catch { /* Reload after extension updates. */ }
  }
  setInterval(flush, 15000);
})();
