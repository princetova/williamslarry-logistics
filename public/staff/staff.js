(() => {
  'use strict';
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = String(text);
    return node;
  };
  const state = {staff: null, stats: null, deliveries: [], page: 1, total: 0, limit: 10, q: '', status: '', current: null, currentView: 'overview', busy: false, identified: false, refreshTimer: null, refreshBackoff: 20000};
  const statusTitles = {
    overview: 'Your day, in view.',
    deliveries: 'Your assigned deliveries.',
    activity: 'Updates from the field.',
    detail: 'Delivery details.'
  };

  function setMessage(text, isError = false) {
    const target = $('#page-message');
    target.textContent = text;
    target.hidden = !text;
    target.classList.toggle('is-error', isError);
  }

  function setFormMessage(target, text, type = '') {
    target.textContent = text;
    target.className = `form-message${type ? ` is-${type}` : ''}`;
  }

  function authLost(message = 'Your portal access is no longer active. Reload to sign in again.') {
    state.staff = null;
    state.stats = null;
    state.deliveries = [];
    state.current = null;
    $('#app').hidden = true;
    $('#access-state').hidden = false;
    $('#access-title').textContent = 'Access needs to be refreshed';
    $('#access-message').textContent = message;
    $('#access-retry').hidden = false;
  }

  async function api(path, {method = 'GET', body, signal} = {}) {
    let response;
    try {
      response = await fetch(path, {
        method,
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {'Accept': 'application/json', ...(body ? {'Content-Type': 'application/json'} : {})},
        ...(body ? {body: JSON.stringify(body)} : {}),
        ...(signal ? {signal} : {})
      });
    } catch (error) {
      const failure = new Error(error?.name === 'AbortError'
        ? 'The request timed out. Confirm the latest delivery state before trying again.'
        : (!navigator.onLine
          ? 'You appear to be offline. Your last confirmed data is still shown; reconnect before updating.'
          : 'The network request failed. Check your connection and retry safely.'));
      failure.network = true;
      failure.timeout = error?.name === 'AbortError';
      throw failure;
    }
    const payload = await response.json().catch(() => null);
    if (response.status === 401 || response.status === 403) {
      authLost(payload?.message || 'Your account can no longer access this staff workspace.');
      const failure = new Error('Access denied. Your private delivery data has been cleared.');
      failure.auth = true;
      throw failure;
    }
    if (!response.ok || !payload || payload.ok !== true) {
      const failure = new Error(payload?.message || 'The request did not complete. Please try again.');
      failure.status = response.status;
      failure.retryAfter = Number(response.headers.get('Retry-After') || 0);
      failure.kind = response.status === 409 ? 'conflict' : response.status === 422 ? 'validation' : response.status >= 500 ? 'server' : 'request';
      throw failure;
    }
    return payload;
  }

  function updateConnectivity() {
    const target = $('#connection-state');
    const offline = !navigator.onLine;
    target.classList.toggle('is-offline', offline);
    target.querySelector('span').textContent = offline ? 'Offline' : 'Online';
  }

  function number(value) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed.toLocaleString() : '0';
  }

  function formatDate(value, withTime = false) {
    if (!value) return 'Not provided';
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return 'Date unavailable';
    return new Intl.DateTimeFormat(undefined, withTime
      ? {dateStyle: 'medium', timeStyle: 'short'}
      : {dateStyle: 'medium'}).format(parsed);
  }

  function timeAgo(value) {
    if (!value) return 'Time unavailable';
    const timestamp = new Date(value).getTime();
    if (!Number.isFinite(timestamp)) return 'Time unavailable';
    const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
    if (seconds < 60) return 'Just now';
    if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)} hr ago`;
    return formatDate(value);
  }

  function phoneLink(phone, label) {
    const link = el('a', 'button button-outline button-small', label);
    link.href = `tel:${String(phone || '').replace(/[^+\d]/g, '')}`;
    link.setAttribute('aria-label', `${label} ${phone || ''}`.trim());
    return link;
  }

  function trackingLink(trackingNumber) {
    const url = new URL('/track-shipment.html', window.location.origin);
    url.searchParams.set('tracking', trackingNumber);
    return url.href;
  }

  function renderStats() {
    const stats = state.stats;
    if (!stats) return;
    const byStatus = stats.byStatus || {};
    const active = ['Picked up', 'In transit', 'Arrived at destination', 'Out for delivery', 'Delayed']
      .reduce((sum, status) => sum + Number(byStatus[status] || 0), 0);
    $('#stat-total').textContent = number(stats.total);
    $('#stat-pending').textContent = number(stats.awaitingAcknowledgement);
    $('#stat-active').textContent = number(active);
    $('#stat-completed').textContent = number(byStatus.Delivered || 0);
    $('#stat-issues').textContent = number(stats.reportedDeliveryIssues);
  }

  function appendStatus(target, status) {
    const pill = el('span', 'status-pill', status || 'Status unavailable');
    pill.dataset.status = status || '';
    target.append(pill);
  }

  function deliveryCard(item) {
    const card = el('article', 'delivery-card');
    const content = el('div', 'delivery-main');
    const reference = el('div', 'delivery-ref');
    reference.append(el('strong', '', item.trackingNumber));
    appendStatus(reference, item.currentStatus);
    content.append(reference);
    const route = el('p', 'delivery-route');
    route.append(el('span', '', item.origin || 'Origin unavailable'), el('span', 'arrow', '→'), el('span', '', item.destination || 'Destination unavailable'));
    content.append(route);
    const meta = el('div', 'delivery-meta');
    meta.append(el('span', '', item.receiverName ? `Receiver: ${item.receiverName}` : item.itemSummary || 'Delivery details'));
    meta.append(el('span', '', `Estimated: ${formatDate(item.estimatedDeliveryDate)}`));
    const acknowledgedAt = item.assignment?.acknowledgedAt;
    const ack = el('span', `ack-pill${acknowledgedAt ? ' is-accepted' : ''}`, acknowledgedAt ? 'Accepted' : 'Awaiting acceptance');
    meta.append(ack);
    content.append(meta);
    const open = el('button', 'delivery-open', 'Open');
    open.type = 'button';
    open.setAttribute('aria-label', `Open delivery ${item.trackingNumber}`);
    open.addEventListener('click', () => openDelivery(item.trackingNumber));
    card.append(content, open);
    return card;
  }

  function renderDeliveryList(container, items, emptyTitle = 'No assigned deliveries') {
    container.replaceChildren();
    if (!items?.length) {
      const empty = el('div', 'empty-state');
      empty.append(el('strong', '', emptyTitle), el('span', '', 'New assignments will appear here when dispatch adds them to your account.'));
      container.append(empty);
      return;
    }
    for (const item of items) container.append(deliveryCard(item));
  }

  function activityItem(item) {
    const row = el('article', 'activity-item');
    const mark = el('span', 'activity-mark', item.type === 'issue' ? '!' : '↗');
    mark.setAttribute('aria-hidden', 'true');
    const text = el('div', 'activity-copy');
    const title = item.type === 'issue' ? `Issue reported · ${item.status}` : `Status updated · ${item.status}`;
    text.append(el('strong', '', title));
    const description = [item.trackingNumber, item.location, item.note].filter(Boolean).join(' · ');
    if (description) text.append(el('p', '', description));
    row.append(mark, text, el('time', 'activity-time', timeAgo(item.occurredAt)));
    return row;
  }

  function renderActivity(container, activity) {
    container.replaceChildren();
    if (!activity?.length) {
      const empty = el('div', 'empty-state');
      empty.append(el('strong', '', 'No recent delivery updates'), el('span', '', 'Updates for shipments assigned to you will appear here.'));
      container.append(empty);
      return;
    }
    for (const item of activity) container.append(activityItem(item));
  }

  async function loadStats() {
    const payload = await api('/api/staff/stats');
    state.stats = payload.stats;
    renderStats();
    renderActivity($('#overview-activity'), state.stats.recentActivity);
    renderActivity($('#activity-list'), state.stats.recentActivity);
  }

  async function loadDeliveries() {
    const parameters = new URLSearchParams({page: String(state.page), limit: String(state.limit)});
    if (state.q) parameters.set('q', state.q);
    if (state.status) parameters.set('status', state.status);
    const payload = await api(`/api/staff/deliveries?${parameters.toString()}`);
    state.deliveries = payload.items || [];
    state.total = Number(payload.total || 0);
    const count = $('#delivery-nav-count');
    count.textContent = number(state.total);
    count.hidden = state.total === 0;
    renderDeliveryList($('#delivery-list'), state.deliveries);
    renderDeliveryList($('#overview-deliveries'), state.deliveries.slice(0, 3));
    const pages = Math.max(1, Math.ceil(state.total / state.limit));
    $('#delivery-page-label').textContent = `Page ${payload.page || state.page} of ${pages} · ${number(state.total)} deliveries`;
    $('#delivery-prev').disabled = state.page <= 1;
    $('#delivery-next').disabled = state.page >= pages;
    $('#delivery-pagination').hidden = pages <= 1;
  }

  async function loadDashboard({showErrors = true} = {}) {
    updateConnectivity();
    setMessage('');
    try {
      await Promise.all([loadStats(), loadDeliveries()]);
    } catch (error) {
      if (error.auth) return;
      if (showErrors) setMessage(error.message || 'Dashboard information could not be refreshed.', true);
    }
  }

  function scheduleRefresh(delay = state.refreshBackoff) {
    clearTimeout(state.refreshTimer);
    state.refreshTimer = setTimeout(async () => {
      if (document.hidden || !state.identified || state.busy) return scheduleRefresh(delay);
      try { await loadDashboard({showErrors: false}); state.refreshBackoff = 20000; }
      catch { state.refreshBackoff = Math.min(120000, Math.round(state.refreshBackoff * 1.8)); }
      scheduleRefresh(state.refreshBackoff);
    }, delay);
  }

  function setView(name) {
    state.currentView = name;
    const detail = name === 'detail';
    $$('.view').forEach(view => { view.hidden = detail || view.id !== `${name}-view`; });
    $('#delivery-detail').hidden = !detail;
    $('#page-title').textContent = statusTitles[name] || statusTitles.overview;
    $$('.app-nav [data-view], .mobile-nav [data-view]').forEach(button => {
      const active = button.dataset.view === (detail ? 'deliveries' : name);
      button.classList.toggle('is-active', active);
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    setMessage('');
    if (name === 'deliveries') loadDeliveries().catch(error => { if (!error.auth) setMessage(error.message, true); });
  }

  async function openDelivery(trackingNumber) {
    state.current = null;
    setView('detail');
    $('#detail-title')?.focus();
    const content = $('#detail-content');
    content.replaceChildren(el('p', 'loading-state', 'Loading delivery details…'));
    try {
      const payload = await api(`/api/staff/deliveries/${encodeURIComponent(trackingNumber)}`);
      state.current = payload.delivery;
      renderDetail(payload.delivery);
      $('#detail-title')?.focus();
    } catch (error) {
      if (error.auth) return;
      content.replaceChildren(el('p', 'empty-state', error.message || 'Delivery details could not be loaded.'));
      if (error.status === 403) await loadDeliveries();
    }
  }

  function contactPanel(delivery, title, contact, publicSummary) {
    const panel = el('section', 'detail-panel');
    panel.append(el('h3', '', title));
    const block = el('div', 'contact-block');
    block.append(el('span', 'eyebrow', 'CONTACT PERSON'), el('strong', '', contact.contactName || 'Contact not provided'));
    block.append(el('p', 'contact-address', publicSummary || 'Location summary unavailable'));
    if (contact.address) block.append(el('p', 'contact-address', contact.address));
    const actions = el('div', 'contact-actions');
    if (contact.phone) actions.append(phoneLink(contact.phone, 'Call'));
    if (contact.phone) {
      const sms = el('a', 'button button-outline button-small', 'Text');
      sms.href = `sms:${String(contact.phone).replace(/[^+\d]/g, '')}`;
      sms.setAttribute('aria-label', `Text ${contact.contactName || 'contact'}`);
      actions.append(sms);
    }
    block.append(actions);
    panel.append(block);
    return panel;
  }

  function renderHistory(container, history) {
    container.replaceChildren();
    if (!history?.length) {
      container.append(el('p', 'empty-state', 'No delivery updates recorded yet.'));
      return;
    }
    const list = el('ol', 'timeline');
    for (const item of [...history].reverse()) {
      const line = el('li');
      line.append(el('strong', '', item.status));
      line.append(el('time', '', formatDate(item.occurredAt, true)));
      const note = [item.location, item.note].filter(Boolean).join(' · ');
      if (note) line.append(el('p', '', note));
      list.append(line);
    }
    container.append(list);
  }

  function renderIssues(container, issues) {
    container.replaceChildren();
    if (!issues?.length) {
      container.append(el('p', 'empty-state', 'No issues have been reported for this delivery.'));
      return;
    }
    const list = el('ol', 'timeline');
    for (const issue of issues) {
      const item = el('li');
      item.append(el('strong', '', issue.type));
      item.append(el('time', '', formatDate(issue.occurredAt || issue.createdAt, true)));
      if (issue.publicLocation) item.append(el('p', '', issue.publicLocation));
      if (issue.publicNote) item.append(el('p', '', issue.publicNote));
      if (issue.operationalNote) item.append(el('p', '', issue.operationalNote));
      list.append(item);
    }
    container.append(list);
  }

  function renderDetail(delivery) {
    const content = $('#detail-content');
    content.replaceChildren();
    const header = el('div', 'detail-heading');
    const identity = el('div');
    identity.append(el('p', 'eyebrow', 'DELIVERY REFERENCE'));
    const detailTitle = el('h2', '', delivery.trackingNumber);
    detailTitle.id = 'detail-title';
    detailTitle.tabIndex = -1;
    identity.append(detailTitle);
    const status = el('div');
    status.append(el('span', 'eyebrow', 'CURRENT STATUS'));
    const pill = el('span', 'status-pill', delivery.currentStatus);
    pill.dataset.status = delivery.currentStatus;
    status.append(pill);
    header.append(identity, status);
    content.append(header);

    const columns = el('div', 'detail-grid');
    const left = el('div', 'detail-stack');
    const right = el('div', 'detail-stack');
    left.append(contactPanel(delivery, 'Pickup', delivery.pickup, delivery.pickup?.publicSummary));
    left.append(contactPanel(delivery, 'Delivery', delivery.delivery, delivery.delivery?.publicSummary));

    const assignmentPanel = el('section', 'detail-panel');
    assignmentPanel.append(el('h3', '', 'Assignment acceptance'));
    if (delivery.assignment?.acknowledgedAt) {
      assignmentPanel.append(el('p', 'detail-note', `You accepted this assignment on ${formatDate(delivery.assignment.acknowledgedAt, true)}.`));
    } else {
      assignmentPanel.append(el('p', 'detail-note', 'Accept this assignment before recording progress or reporting an issue.'));
      const accept = el('button', 'button button-yellow', 'Accept assignment');
      accept.type = 'button';
      accept.addEventListener('click', () => acknowledge(delivery, accept, assignmentPanel.querySelector('.form-message')));
      assignmentPanel.append(accept, el('p', 'form-message'));
    }
    left.append(assignmentPanel);

    if (delivery.payment) {
      const paymentPanel = el('section', 'detail-panel');
      paymentPanel.append(el('h3', '', 'Payment on delivery'));
      const summary = el('p', 'detail-note', `Total ${formatKobo(delivery.payment.totalPayableKobo)} · Outstanding ${formatKobo(delivery.payment.amountOutstandingKobo)} · ${delivery.payment.method}`);
      paymentPanel.append(summary);
      if (delivery.assignment?.acknowledgedAt && delivery.payment.amountOutstandingKobo > 0 && !['Delivered','Returned','Cancelled'].includes(delivery.currentStatus)) {
        const form = el('form', 'workflow-form');
        const amountLabel = el('label', 'form-field', 'Amount collected (kobo)');
        const amount = el('input'); amount.type = 'number'; amount.min = '0'; amount.max = String(delivery.payment.amountOutstandingKobo); amount.required = true; amount.name = 'amountCollectedKobo'; amount.value = String(delivery.payment.amountOutstandingKobo); amountLabel.append(amount);
        const methodLabel = el('label', 'form-field', 'Payment method');
        const method = el('select'); method.name = 'paymentMethod'; for (const option of ['Cash on delivery','Bank transfer on delivery','Prepaid']) method.append(new Option(option, option)); method.value = delivery.payment.method; methodLabel.append(method);
        const outcomeLabel = el('label', 'form-field', 'Collection outcome');
        const outcome = el('select'); outcome.name = 'outcome'; for (const option of ['Declared','Partial','Failed']) outcome.append(new Option(option, option)); outcomeLabel.append(outcome);
        const referenceLabel = el('label', 'form-field', 'Payment reference (optional)'); const reference = el('input'); reference.name = 'paymentReference'; reference.maxLength = 160; referenceLabel.append(reference);
        const notesLabel = el('label', 'form-field', 'Supporting information (optional)'); const notes = el('textarea'); notes.name = 'notes'; notes.maxLength = 500; notes.rows = 2; notesLabel.append(notes);
        const submit = el('button', 'button button-yellow', 'Record collection'); submit.type = 'submit'; const message = el('p', 'form-message');
        form.append(amountLabel, methodLabel, outcomeLabel, referenceLabel, notesLabel, submit, message);
        form.addEventListener('submit', event => { event.preventDefault(); if (!form.reportValidity()) return; if (!window.confirm('Confirm this collection declaration. It will remain unverified until the company reconciles it.')) return; const values = Object.fromEntries(new FormData(form)); values.amountCollectedKobo = Number(values.amountCollectedKobo); values.idempotencyKey = crypto.randomUUID(); mutateCollection(delivery, values, submit, message); });
        paymentPanel.append(form);
      } else {
        paymentPanel.append(el('p', 'detail-note', delivery.payment.amountOutstandingKobo > 0 ? 'Accept the assignment before recording a collection.' : 'No outstanding amount remains. Company verification is separate from delivery completion.'));
      }
      left.append(paymentPanel);
    }

    const workflow = el('section', 'detail-panel');
    workflow.append(el('h3', '', 'Update delivery progress'));
    if (!delivery.assignment?.acknowledgedAt) {
      workflow.append(el('p', 'detail-note', 'Accept the current assignment to unlock progress updates.'));
    } else if (!delivery.allowedNextStatuses?.length) {
      workflow.append(el('p', 'detail-note', 'There are no further status updates available for this shipment.'));
    } else {
      const form = el('form', 'workflow-form');
      form.noValidate = false;
      const statusLabel = el('label', 'form-field', 'Next status');
      const statusSelect = el('select');
      statusSelect.name = 'status';
      statusSelect.required = true;
      statusSelect.append(new Option('Choose a permitted update', ''));
      for (const nextStatus of delivery.allowedNextStatuses) statusSelect.append(new Option(nextStatus, nextStatus));
      statusLabel.append(statusSelect);
      const locationLabel = el('label', 'form-field', 'Public location summary (optional)');
      const location = el('input');
      location.name = 'publicLocation';
      location.maxLength = 120;
      location.value = delivery.currentStatus === 'Registered' ? delivery.pickup?.publicSummary || '' : '';
      locationLabel.append(location);
      const noteLabel = el('label', 'form-field', 'Customer-visible update (optional)');
      const note = el('textarea');
      note.name = 'publicNote';
      note.maxLength = 300;
      note.rows = 3;
      noteLabel.append(note);
      const actions = el('div', 'form-actions');
      const submit = el('button', 'button button-primary', 'Save update');
      submit.type = 'submit';
      actions.append(submit);
      const message = el('p', 'form-message');
      form.append(statusLabel, locationLabel, noteLabel, actions, message);
      form.addEventListener('submit', event => {
        event.preventDefault();
        if (!form.reportValidity()) return;
        updateStatus(delivery, Object.fromEntries(new FormData(form)), submit, message);
      });
      workflow.append(form);
    }
    right.append(workflow);

    const issuePanel = el('section', 'detail-panel');
    issuePanel.append(el('h3', '', 'Report a delivery issue'));
    if (!delivery.assignment?.acknowledgedAt) {
      issuePanel.append(el('p', 'detail-note', 'Accept the assignment before submitting an issue report.'));
    } else {
      const issueForm = el('form', 'workflow-form');
      const typeLabel = el('label', 'form-field', 'Issue type');
      const type = el('select');
      type.name = 'type';
      type.required = true;
      type.append(new Option('Choose an issue type', ''), new Option('Delivery issue', 'Delivery issue'), new Option('Delay', 'Delay'));
      typeLabel.append(type);
      const detailsLabel = el('label', 'form-field', 'Operational details');
      const details = el('textarea');
      details.name = 'operationalNote';
      details.required = true;
      details.maxLength = 1000;
      details.rows = 3;
      detailsLabel.append(details);
      const publicFields = el('div', 'public-delay-fields');
      const locationLabel = el('label', 'form-field', 'Public location summary');
      const issueLocation = el('input');
      issueLocation.name = 'publicLocation';
      issueLocation.maxLength = 120;
      locationLabel.append(issueLocation);
      const publicLabel = el('label', 'form-field', 'Customer-visible delay update');
      const publicNote = el('textarea');
      publicNote.name = 'publicNote';
      publicNote.maxLength = 300;
      publicNote.rows = 2;
      publicLabel.append(publicNote);
      publicFields.append(locationLabel, publicLabel);
      publicFields.hidden = true;
      type.addEventListener('change', () => {
        const isDelay = type.value === 'Delay';
        publicFields.hidden = !isDelay;
        issueLocation.required = isDelay;
        publicNote.required = isDelay;
      });
      const submit = el('button', 'button button-primary', 'Submit issue report');
      submit.type = 'submit';
      const message = el('p', 'form-message');
      issueForm.append(typeLabel, detailsLabel, publicFields, submit, message);
      issueForm.addEventListener('submit', event => {
        event.preventDefault();
        if (!issueForm.reportValidity()) return;
        reportIssue(delivery, Object.fromEntries(new FormData(issueForm)), submit, message);
      });
      issuePanel.append(issueForm);
    }
    right.append(issuePanel);

    const historyPanel = el('section', 'detail-panel');
    historyPanel.append(el('h3', '', 'Delivery history'));
    const historyList = el('div');
    renderHistory(historyList, delivery.history);
    historyPanel.append(historyList);
    right.append(historyPanel);

    const issuesPanel = el('section', 'detail-panel');
    issuesPanel.append(el('h3', '', 'Reported issues'));
    const issuesList = el('div');
    renderIssues(issuesList, delivery.issues);
    issuesPanel.append(issuesList);
    right.append(issuesPanel);

    const summary = el('section', 'detail-panel delivery-summary');
    summary.append(el('h3', '', 'Shipment summary'));
    summary.append(el('p', 'detail-note', delivery.publicItemSummary || 'Item summary unavailable'));
    summary.append(el('p', 'detail-note', `Estimated delivery: ${formatDate(delivery.estimatedDeliveryDate)}`));
    const track = el('a', 'text-button', 'Open customer tracking ↗');
    track.href = trackingLink(delivery.trackingNumber);
    track.target = '_blank';
    track.rel = 'noopener noreferrer';
    summary.append(track);
    left.append(summary);
    columns.append(left, right);
    content.append(columns);
  }

  async function mutateDelivery(path, body, button, message, successText) {
    if (state.busy) return;
    state.busy = true;
    if (button) { button.disabled = true; button.setAttribute('aria-busy', 'true'); }
    setFormMessage(message, 'Saving your update…');
    try {
      const payload = await api(path, {method: 'POST', body});
      if (payload.delivery) {
        state.current = payload.delivery;
        renderDetail(payload.delivery);
      } else if (state.current) {
        await openDelivery(state.current.trackingNumber);
      }
      // A mutation is successful only after its response; dashboard refreshes
      // are secondary and must not turn an acknowledged update into ambiguity.
      await Promise.allSettled([loadStats(), loadDeliveries()]);
      const updatedMessage = $('#detail-content .form-message');
      if (updatedMessage) setFormMessage(updatedMessage, successText, 'success');
      setMessage(successText);
    } catch (error) {
      if (error.auth) return;
      if (error.status === 409 && state.current) {
        const reference = state.current.trackingNumber;
        await openDelivery(reference);
        setMessage(`${error.message} The latest server data has been loaded.`, true);
      } else {
        setFormMessage(message, error.message || 'The update was not confirmed. Refresh before retrying.', 'error');
        if (error.network) setMessage(error.message, true);
      }
    } finally {
      state.busy = false;
      if (button?.isConnected) { button.disabled = false; button.removeAttribute('aria-busy'); }
    }
  }

  function acknowledge(delivery, button, message) {
    return mutateDelivery(`/api/staff/deliveries/${encodeURIComponent(delivery.trackingNumber)}/acknowledge`, {
      expectedVersion: delivery.version,
    }, button, message, 'Assignment accepted.');
  }

  function updateStatus(delivery, values, button, message) {
    const body = {expectedVersion: delivery.version, status: values.status};
    if (values.publicLocation) body.publicLocation = values.publicLocation;
    if (values.publicNote) body.publicNote = values.publicNote;
    return mutateDelivery(`/api/staff/deliveries/${encodeURIComponent(delivery.trackingNumber)}/status`,
      body, button, message, 'Delivery progress updated.');
  }

  function reportIssue(delivery, values, button, message) {
    const body = {expectedVersion: delivery.version, type: values.type, operationalNote: values.operationalNote};
    if (values.type === 'Delay') {
      body.publicLocation = values.publicLocation;
      body.publicNote = values.publicNote;
    }
    return mutateDelivery(`/api/staff/deliveries/${encodeURIComponent(delivery.trackingNumber)}/issues`,
      body, button, message, values.type === 'Delay' ? 'Delay recorded and customer tracking updated.' : 'Issue report submitted.');
  }

  const formatKobo = value => `₦${(Number(value || 0) / 100).toLocaleString('en-NG', {minimumFractionDigits: 2})}`;
  function mutateCollection(delivery, values, button, message) {
    return mutateDelivery(`/api/staff/deliveries/${encodeURIComponent(delivery.trackingNumber)}/collection`, values, button, message, 'Collection declaration recorded; company verification is still required.');
  }
  async function identifyRegistration() {
    const form = $('#registration-identification');
    const message = $('#registration-message');
    const button = form.querySelector('button[type="submit"]');
    const value = String(new FormData(form).get('registrationNumber') || '').trim().toUpperCase();
    button.disabled = true;
    setFormMessage(message, 'Verifying this number against your authenticated identity…');
    try {
      await api('/api/staff/identify', {method: 'POST', body: {registrationNumber: value}});
      state.identified = true;
      form.hidden = true;
      $('#access-state').hidden = true;
      $('#app').hidden = false;
      await loadDashboard();
      scheduleRefresh();
    } catch (error) {
      if (!error.auth) setFormMessage(message, error.message, 'error');
    } finally {
      button.disabled = false;
    }
  }

  async function boot() {
    updateConnectivity();
    try {
      const payload = await api('/api/staff/me');
      state.staff = payload.staff;
      const label = payload.staff.displayName || 'Field Staff';
      $('#worker-name').textContent = label;
      $('#worker-role').textContent = payload.staff.role || 'Field Staff';
      const registration = $('#worker-registration');
      if (registration && payload.staff.registrationNumber) {
        registration.textContent = payload.staff.registrationNumber;
        registration.hidden = false;
      }
      const mark = $('#worker-mark');
      if (mark) { const workerInitials = label.trim().split(/\s+/).slice(0, 2).map(part => part.charAt(0)).join('').toUpperCase(); mark.dataset.initials = workerInitials; if (!mark.querySelector('img')) mark.textContent = workerInitials; mark.setAttribute('aria-label', `${label} profile menu`); }
      if (!payload.staff.registrationNumber) {
        $('#access-title').textContent = 'Registration number unavailable';
        $('#access-message').textContent = 'Your account has no active staff registration number. Contact an administrator.';
        $('#access-retry').hidden = false;
        return;
      }
      state.identified = Boolean(payload.identified);
      if (state.identified) {
        $('#access-state').hidden = true;
        $('#app').hidden = false;
        await loadDashboard();
        scheduleRefresh();
      } else {
        $('#access-title').textContent = 'Confirm your staff identity';
        $('#access-message').textContent = 'Cloudflare Access has authenticated you. Enter your issued registration number to continue.';
        $('#registration-identification').hidden = false;
        $('#registration-number').focus();
      }
    } catch (error) {
      if (error.auth) return;
      $('#access-title').textContent = 'Could not reach your workspace';
      $('#access-message').textContent = error.message || 'Check your connection and reload.';
      $('#access-retry').hidden = false;
    }
  }

  $$('[data-view]').forEach(button => button.addEventListener('click', () => setView(button.dataset.view)));
  $('#refresh').addEventListener('click', () => loadDashboard());
  $('#delivery-filters').addEventListener('submit', event => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    state.q = String(values.q || '').trim();
    state.status = String(values.status || '').trim();
    state.page = 1;
    loadDeliveries().catch(error => { if (!error.auth) setMessage(error.message, true); });
  });
  $('#delivery-prev').addEventListener('click', () => {
    if (state.page <= 1) return;
    state.page -= 1;
    loadDeliveries().catch(error => { if (!error.auth) setMessage(error.message, true); });
  });
  $('#delivery-next').addEventListener('click', () => {
    if (state.page * state.limit >= state.total) return;
    state.page += 1;
    loadDeliveries().catch(error => { if (!error.auth) setMessage(error.message, true); });
  });
  $('#detail-back').addEventListener('click', () => setView('deliveries'));
  $('#registration-identification').addEventListener('submit', event => { event.preventDefault(); identifyRegistration(); });
  window.addEventListener('offline', updateConnectivity);
  window.addEventListener('online', () => { updateConnectivity(); if (state.identified) { loadDashboard({showErrors: true}); scheduleRefresh(0); } });
  window.addEventListener('focus', () => { if (state.identified) { loadDashboard({showErrors: false}); scheduleRefresh(0); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && state.identified) { loadDashboard({showErrors: false}); scheduleRefresh(0); } });
  boot();
})();
