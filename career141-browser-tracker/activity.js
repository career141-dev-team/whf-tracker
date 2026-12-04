(() => {
  // Counts, plus the label of a clicked link or button. Never input values or typed text.
  let clicks = 0, scrolls = 0, typed = false;
  let events = [];
  let movement = new Set();
  let lastScroll = 0;
  let lastSection = '';
  const CONTEXT_HOSTS = /(^|\.)(career141\.com|linkedin\.com|facebook\.com|web\.whatsapp\.com|chatgpt\.com|chat\.openai\.com|claude\.ai|gemini\.google\.com|perplexity\.ai|docs\.google\.com|excel\.office\.com|onedrive\.live\.com)$|^localhost$/;
  const clean = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  function sectionOf(el) {
    if (!(el instanceof Element)) return '';
    const box = el.closest('fieldset, section, [role="tabpanel"], [role="dialog"], form, .card, .panel');
    const heading = box?.querySelector('legend, h1, h2, h3, h4, .modal-title, .card-title, .section-title');
    return clean(heading?.textContent || el.getAttribute('aria-label') || '');
  }
  function detectContext() {
    if (!CONTEXT_HOSTS.test(location.hostname)) return '';
    const modal = document.querySelector('[role="dialog"] h1, [role="dialog"] h2, [role="dialog"] .modal-title, .modal.show .modal-title');
    const tab = document.querySelector('[role="tab"][aria-selected="true"], .nav-link.active, .tab.active');
    const focused = sectionOf(document.activeElement);
    return [clean(modal?.textContent), clean(tab?.textContent), focused || lastSection].filter(Boolean).join(' | ').slice(0, 200);
  }
  const visible = () => document.visibilityState === 'visible' && document.hasFocus();
  document.addEventListener('click', event => {
    if (!event.isTrusted || !visible()) return;
    clicks++;
    const target = event.target instanceof Element ? event.target : null;
    const sec = sectionOf(target);
    if (sec) lastSection = sec;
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
    const payload = { type: 'activity', clicks, scrolls, movementSeconds: movement.size, typed, events, context: detectContext() };
    clicks = scrolls = 0;
    typed = false;
    events = [];
    movement.clear();
    if (!visible()) return;
    try { await chrome.runtime.sendMessage(payload); } catch { /* Reload after extension updates. */ }
  }
  setInterval(flush, 15000);
})();
