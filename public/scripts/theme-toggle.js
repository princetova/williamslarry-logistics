(() => {
  'use strict';
  const storageKey = 'wll-theme';
  const valid = value => value === 'light' || value === 'dark';
  const readTheme = () => {
    try { return valid(localStorage.getItem(storageKey)) ? localStorage.getItem(storageKey) : 'dark'; } catch { return 'dark'; }
  };
  const setTheme = theme => {
    const next = valid(theme) ? theme : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem(storageKey, next); } catch { /* Preference remains session-local. */ }
    const toggle = document.querySelector('.wll-theme-toggle');
    if (toggle) {
      toggle.setAttribute('aria-pressed', String(next === 'light'));
      toggle.setAttribute('aria-label', `Switch to ${next === 'dark' ? 'light' : 'dark'} theme`);
      toggle.innerHTML = next === 'dark'
        ? '<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"></path></svg>'
        : '<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24"><path d="M20.7 15.2A8.5 8.5 0 0 1 8.8 3.3 8.5 8.5 0 1 0 20.7 15.2Z"></path></svg>';
    }
  };
  setTheme(readTheme());
  const mount = () => {
    const host = document.querySelector('.top-actions') || document.querySelector('.ceo-account') || document.querySelector('.vendor-top') || document.querySelector('.portal-header') || document.querySelector('.topbar');
    if (!host) return;
    const existing = document.querySelector('.wll-theme-toggle');
    if (existing) { if (existing.parentElement !== host) host.append(existing); return; }
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'wll-theme-toggle';
    toggle.setAttribute('aria-pressed', String(document.documentElement.dataset.theme === 'light'));
    toggle.setAttribute('aria-label', 'Switch theme');
    toggle.title = 'Switch theme';
    toggle.addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
      window.dispatchEvent(new CustomEvent('wll:popup-open', {detail: {element: toggle}}));
      setTheme(next);
    });
    host.append(toggle);
    setTheme(document.documentElement.dataset.theme);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, {once:true}); else mount();
  new MutationObserver(mount).observe(document.documentElement, {childList:true, subtree:true});
  setTimeout(mount, 250); setTimeout(mount, 1000);
  let relocationAttempts = 0; const relocationTimer = setInterval(() => { mount(); relocationAttempts += 1; if (relocationAttempts > 12) clearInterval(relocationTimer); }, 250);
})();
