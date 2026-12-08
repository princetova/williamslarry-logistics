(() => {
  'use strict';
  const form = document.querySelector('#tracking-form');
  const input = document.querySelector('#track-input');
  const result = document.querySelector('#tracking-result');
  const submit = document.querySelector('#track-submit');
  if (!form || !input || !result || !submit) return;
  const style = document.createElement('style');
  style.textContent = '.review-invitation{display:grid;grid-template-columns:auto 1fr;gap:12px;align-items:center;margin-top:18px;padding:16px;border:1px solid rgba(0,123,255,.25);border-radius:16px;background:linear-gradient(135deg,rgba(255,255,255,.95),rgba(235,244,255,.9))}.review-invitation img{width:42px;height:42px;object-fit:contain;background:#fff;border-radius:12px;padding:5px}.review-invitation h4,.review-invitation p{grid-column:2;margin:0}.review-invitation h4{font-size:16px}.review-invitation p{font-size:13px;color:#455268}.review-dialog-actions{grid-column:2;display:flex;gap:8px;flex-wrap:wrap}.review-dialog-actions a,.review-dialog-actions button{min-height:40px;padding:0 14px;border-radius:999px;border:1px solid #007bff;background:#007bff;color:#fff;text-decoration:none;font-weight:700}.review-dialog-actions .secondary{background:#fff;color:#101114}.review-dialog-actions .is-disabled{opacity:.55;pointer-events:none}@media(max-width:620px){.review-invitation{grid-template-columns:auto 1fr}.review-dialog-actions a,.review-dialog-actions button{min-height:44px}}@media(prefers-reduced-motion:reduce){.review-invitation{transition:none!important}}';
  document.head.append(style);

  const pattern = /^WLL-[0-9A-HJKMNP-TV-Z]{16}$/;
  const refreshEveryMs = 20_000;
  const terminalStatuses = new Set(['Delivered', 'Cancelled', 'Returned']);
  let currentReference = '';
  let currentStatus = '';
  let inFlight = false;
  let pauseUntil = 0;
  let pollTimer = 0;

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = String(text);
    return node;
  };

  function date(value) {
    if (!value) return 'Not provided';
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return 'Date unavailable';
    return new Intl.DateTimeFormat(undefined, {dateStyle: 'medium', timeStyle: 'short'}).format(parsed);
  }

  function setMessage(text, kind = '') {
    result.replaceChildren();
    result.classList.toggle('tracking-error', kind === 'error');
    result.classList.toggle('tracking-loading', kind === 'loading');
    result.hidden = !text;
    if (text) result.append(el('p', 'tracking-message', text));
  }

  function isTerminal(status) {
    return terminalStatuses.has(String(status || '').trim());
  }

  function showReviewInvitation(shipment) {
    const existing = result.querySelector('.review-invitation');
    if (String(shipment.currentStatus || '') !== 'Delivered') {
      existing?.remove();
      return;
    }
    let alreadyShown = false;
    try { alreadyShown = window.localStorage.getItem(`wll-review-invited:${shipment.trackingNumber}`) === '1'; } catch {}
    if (alreadyShown || existing) return;
    const invite = el('section', 'review-invitation');
    invite.setAttribute('role', 'dialog');
    invite.setAttribute('aria-labelledby', 'review-invitation-title');
    const logo = document.createElement('img');
    logo.src = '/assets/logo-mark.png'; logo.alt = 'WilliamsLarry Logistics logo';
    const heading = el('h4', '', 'Thank you for trusting WilliamsLarry Logistics.');
    heading.id = 'review-invitation-title';
    const message = el('p', '', 'Your delivery is confirmed. We would value your honest feedback.');
    const actions = el('div', 'review-dialog-actions');
    const reviewUrl = window.WLLGoogleReviews?.reviewUrl || '';
    const review = el('a', '', 'Rate us on Google');
    if (reviewUrl) { review.href = reviewUrl; review.target = '_blank'; review.rel = 'noopener noreferrer'; } else { review.classList.add('is-disabled'); review.setAttribute('aria-disabled', 'true'); }
    const profile = el('a', 'secondary', reviewUrl ? 'Maybe later' : 'Open Google Business Profile');
    profile.href = 'https://maps.app.goo.gl/LWrSa688Eubwz62A6'; profile.target = '_blank'; profile.rel = 'noopener noreferrer';
    const dismiss = () => { try { window.localStorage.setItem(`wll-review-invited:${shipment.trackingNumber}`, '1'); } catch {} invite.remove(); };
    const later = el('button', 'secondary', 'Maybe later'); later.type = 'button'; later.addEventListener('click', dismiss);
    actions.append(review, profile, later);
    invite.append(logo, heading, message, actions);
    result.append(invite);
  }

  function renderShipment(shipment, {refreshed = false} = {}) {
    currentStatus = String(shipment.currentStatus || '');
    result.replaceChildren();
    result.classList.remove('tracking-error', 'tracking-loading');
    result.hidden = false;

    const top = el('div', 'tracking-live-head');
    const identity = el('div');
    identity.append(el('span', 'tracking-kicker', 'LIVE SHIPMENT STATUS'));
    identity.append(el('h3', 'tracking-reference', shipment.trackingNumber));
    top.append(identity);
    const status = el('span', 'tracking-status', shipment.currentStatus);
    status.dataset.status = shipment.currentStatus;
    top.append(status);
    result.append(top);

    const route = el('div', 'tracking-route');
    const origin = el('div', 'tracking-route-point');
    origin.append(el('span', 'tracking-kicker', 'ORIGIN'), el('strong', '', shipment.origin || 'Not provided'));
    const connector = el('span', 'tracking-route-connector', '→');
    connector.setAttribute('aria-hidden', 'true');
    const destination = el('div', 'tracking-route-point');
    destination.append(el('span', 'tracking-kicker', 'DESTINATION'), el('strong', '', shipment.destination || 'Not provided'));
    route.append(origin, connector, destination);
    result.append(route);

    const facts = el('dl', 'tracking-facts');
    const fact = (label, value) => {
      const group = el('div', 'tracking-fact');
      group.append(el('dt', '', label), el('dd', '', value || 'Not provided'));
      facts.append(group);
    };
    fact('Item summary', shipment.itemSummary);
    fact('Estimated delivery', shipment.estimatedDeliveryDate || 'Not provided');
    const history = Array.isArray(shipment.history) ? shipment.history : [];
    const latestUpdate = history.reduce((latest, item) => {
      if (!item?.occurredAt) return latest;
      return !latest || Date.parse(item.occurredAt) > Date.parse(latest) ? item.occurredAt : latest;
    }, null);
    fact('Latest status update', latestUpdate ? date(latestUpdate) : 'No status timestamp available');
    result.append(facts);

    const timelineWrap = el('section', 'tracking-timeline-wrap');
    timelineWrap.append(el('h4', '', 'Confirmed progress'));
    if (!history.length) {
      timelineWrap.append(el('p', 'tracking-empty', 'No status updates have been recorded yet.'));
    } else {
      const timeline = el('ol', 'tracking-timeline');
      for (const item of history) {
        const line = el('li', 'tracking-event');
        const mark = el('span', 'tracking-event-mark');
        mark.setAttribute('aria-hidden', 'true');
        const copy = el('div', 'tracking-event-copy');
        copy.append(el('strong', '', item.status || 'Shipment update'));
        if (item.location) copy.append(el('span', '', item.location));
        if (item.note) copy.append(el('p', '', item.note));
        const time = el('time', '', date(item.occurredAt));
        if (item.occurredAt) time.dateTime = item.occurredAt;
        line.append(mark, copy, time);
        timeline.append(line);
      }
      timelineWrap.append(timeline);
    }
    result.append(timelineWrap);

    const controls = el('div', 'tracking-result-actions');
    const refresh = el('button', 'tracking-refresh', refreshed ? 'Refresh status' : 'Refresh status');
    refresh.type = 'button';
    refresh.addEventListener('click', () => lookup(shipment.trackingNumber, {manual: true}));
    const help = el('a', 'tracking-care-link', 'Contact Customer Care ↗');
    help.href = 'https://wa.me/message/KFHJJLJXSYVVE1';
    help.target = '_blank';
    help.rel = 'noopener noreferrer';
    controls.append(refresh, help);
    result.append(controls);
    showReviewInvitation(shipment);
    if (refreshed) result.setAttribute('data-refreshed', 'true');
    else result.removeAttribute('data-refreshed');
  }

  function errorMessage(status, retryAfter) {
    if (status === 404) return 'No shipment was found for that tracking reference. Check the reference and try again.';
    if (status === 422) return 'That tracking reference is not in the expected format. Check it and try again.';
    if (status === 429) return `Too many tracking requests. Please wait ${Math.max(1, retryAfter || 600)} seconds before trying again.`;
    if (status === 503) return 'Tracking is temporarily unavailable. Please try again shortly or contact Customer Care.';
    return 'We could not load that shipment right now. Please retry or contact Customer Care.';
  }

  async function lookup(reference, {manual = false} = {}) {
    if (inFlight) return;
    const normalized = String(reference || '').trim().toUpperCase();
    input.value = normalized;
    input.setAttribute('aria-invalid', String(!pattern.test(normalized)));
    if (!pattern.test(normalized)) {
      currentReference = '';
      currentStatus = '';
      setMessage('Enter the WLL tracking reference exactly as issued (WLL- followed by 16 letters or numbers).', 'error');
      input.focus();
      return;
    }
    inFlight = true;
    currentReference = normalized;
    submit.disabled = true;
    submit.setAttribute('aria-busy', 'true');
    setMessage(manual ? 'Refreshing confirmed shipment information…' : 'Checking the shipment record…', 'loading');
    try {
      const response = await fetch(`/api/tracking/${encodeURIComponent(normalized)}`, {
        method: 'GET',
        credentials: 'omit',
        cache: 'no-store',
        headers: {'Accept': 'application/json'}
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload || payload.ok !== true || !payload.shipment) {
        const retryAfter = Number(response.headers.get('Retry-After') || 0);
        if (response.status === 429) pauseUntil = Date.now() + Math.max(1, retryAfter || 600) * 1000;
        setMessage(errorMessage(response.status, retryAfter), 'error');
        if (response.status === 404 || response.status === 422) { currentReference = ''; currentStatus = ''; }
        schedulePoll(response.status === 429 ? Math.max(5_000, (retryAfter || 5) * 1000) : refreshEveryMs * 2);
        return;
      }
      const url = new URL(window.location.href);
      url.searchParams.set('tracking', normalized);
      window.history.replaceState({}, '', url);
      renderShipment(payload.shipment, {refreshed: manual});
      schedulePoll();
    } catch {
      setMessage('Network connection failed. Check your connection and retry; no shipment information was changed.', 'error');
      schedulePoll(Math.min(refreshEveryMs * 2, 120_000));
    } finally {
      inFlight = false;
      submit.disabled = false;
      submit.removeAttribute('aria-busy');
    }
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    lookup(input.value);
  });
  input.addEventListener('input', () => input.removeAttribute('aria-invalid'));

  // Polling uses a visibility-aware timeout instead of a blind setInterval.
  function schedulePoll(delay = refreshEveryMs) {
    if (pollTimer) window.clearTimeout(pollTimer);
    if (!currentReference || isTerminal(currentStatus) || document.visibilityState !== 'visible' || !navigator.onLine || Date.now() < pauseUntil) return;
    pollTimer = window.setTimeout(() => { pollTimer = 0; if (!inFlight) lookup(currentReference); }, delay);
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') schedulePoll(0); else if (pollTimer) { window.clearTimeout(pollTimer); pollTimer = 0; } });
  window.addEventListener('online', () => schedulePoll(0));
  window.addEventListener('focus', () => schedulePoll(0));

  const queryReference = new URLSearchParams(window.location.search).get('tracking');
  if (queryReference) {
    input.value = queryReference;
    lookup(queryReference);
  }
})();
