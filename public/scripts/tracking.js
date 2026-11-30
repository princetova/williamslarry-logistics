(() => {
  'use strict';
  const form = document.querySelector('#tracking-form');
  const input = document.querySelector('#track-input');
  const result = document.querySelector('#tracking-result');
  const submit = document.querySelector('#track-submit');
  if (!form || !input || !result || !submit) return;

  const pattern = /^WLL-[0-9A-HJKMNP-TV-Z]{16}$/;
  const refreshEveryMs = 60_000;
  let currentReference = '';
  let inFlight = false;
  let pauseUntil = 0;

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

  function renderShipment(shipment, {refreshed = false} = {}) {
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
        if (response.status === 404 || response.status === 422) currentReference = '';
        return;
      }
      const url = new URL(window.location.href);
      url.searchParams.set('tracking', normalized);
      window.history.replaceState({}, '', url);
      renderShipment(payload.shipment, {refreshed: manual});
    } catch {
      setMessage('Network connection failed. Check your connection and retry; no shipment information was changed.', 'error');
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

  window.setInterval(() => {
    if (!currentReference || document.visibilityState !== 'visible' || !navigator.onLine || Date.now() < pauseUntil || inFlight) return;
    lookup(currentReference);
  }, refreshEveryMs);

  const queryReference = new URLSearchParams(window.location.search).get('tracking');
  if (queryReference) {
    input.value = queryReference;
    lookup(queryReference);
  }
})();
