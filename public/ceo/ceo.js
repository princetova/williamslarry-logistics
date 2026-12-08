(() => {
  const $ = selector => document.querySelector(selector);
  const esc = value => String(value ?? '');
  const noticeEl = $('#notice');
  const sessionActions = $('#session-actions');
  const notice = message => {
    noticeEl.textContent = message;
    noticeEl.classList.toggle('error', /unavailable|failed|error/i.test(message));
  };
  const showSessionActions = visible => { if (sessionActions) sessionActions.hidden = !visible; };
  const date = value => {
    try {
      return new Intl.DateTimeFormat('en-NG', {timeZone: 'Africa/Lagos', dateStyle: 'medium', timeStyle: 'short'}).format(new Date(value));
    } catch {
      return esc(value);
    }
  };
  const api = async path => {
    let response;
    try { response = await fetch(path, {credentials: 'same-origin', cache: 'no-store', headers: {accept: 'application/json'}}); }
    catch (error) { const failure = Error(navigator.onLine ? 'The network request failed. Check your connection and retry safely.' : 'You appear to be offline. Reconnect before refreshing executive data.'); failure.kind = navigator.onLine ? 'network' : 'offline'; failure.cause = error; throw failure; }
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const failure = Error(response.status === 401
        ? 'Your executive session is not active. Sign in again to continue.'
        : response.status === 403
          ? 'Executive access is not enabled for this account.'
          : body.message || 'Executive data unavailable.');
      failure.kind = response.status === 401 ? 'auth' : response.status === 403 ? 'forbidden' : 'server';
      failure.status = response.status;
      throw failure;
    }
    return body;
  };
  function row(parent, title, detail) {
    const element = document.createElement('div');
    element.className = 'row';
    const heading = document.createElement('strong');
    heading.textContent = esc(title);
    const description = document.createElement('span');
    description.className = 'muted';
    description.textContent = esc(detail);
    element.append(heading, description);
    parent.append(element);
  }
  function renderStats(overview) {
    const stats = [
      ['Total shipments', overview.shipments.total], ['Active deliveries', overview.shipments.active],
      ['Delivered', overview.shipments.completed], ['Active riders', overview.riders.active],
      ['Active vendors', overview.vendors.active], ['Open issues', overview.issues.open],
      ['Success rate', overview.deliverySuccess.rate == null ? '—' : `${overview.deliverySuccess.rate}%`],
      ['Orders this month', overview.shipments.orders.monthly],
    ];
    const host = $('#stats');
    host.textContent = '';
    for (const [label, value] of stats) {
      const card = document.createElement('article');
      card.className = 'panel stat';
      const strong = document.createElement('strong');
      strong.textContent = String(value);
      const small = document.createElement('small');
      small.textContent = label;
      card.append(strong, small);
      host.append(card);
    }
  }
  function renderActivityList(host, items) {
    host.textContent = '';
    for (const item of items || []) {
      const actor = item.actor?.displayName || item.actor?.email || item.actor?.subject || 'Unknown actor';
      const role = item.actor?.role ? ` (${item.actor.role})` : '';
      const resource = item.resourceType ? ` · ${item.resourceType}/${item.resourceId || '—'}` : '';
      const details = item.details && Object.keys(item.details).length ? ` · ${JSON.stringify(item.details)}` : '';
      row(host, item.action, `${actor}${role}${resource} · ${date(item.createdAt)}${details}`);
    }
    if (!(items || []).length) host.textContent = 'No audit records match the filter.';
  }
  function renderOverview(overview) {
    renderStats(overview);
    const alerts = $('#alerts');
    alerts.textContent = '';
    if (!overview.alerts.length) alerts.textContent = 'No outstanding operational alerts.';
    for (const item of overview.alerts) {
      const element = document.createElement('div');
      element.className = 'alert';
      element.textContent = `${item.type.replaceAll('_', ' ')}: ${item.count}`;
      alerts.append(element);
    }
    const financials = $('#financials');
    financials.textContent = '';
    if (!overview.financials.available) financials.textContent = overview.financials.reason;
    else {
      for (const [label, amount] of [['Verified collections', overview.financials.collections?.verifiedKobo], ['Verified remittances', overview.financials.remittances?.verifiedKobo], ['Liabilities tracked', overview.financials.liabilitiesKobo]]) row(financials, label, `₦${(Number(amount || 0) / 100).toLocaleString('en-NG', {minimumFractionDigits: 2})}`);
      row(financials, 'Profit reporting', 'Unavailable until expense accounting is implemented.');
    }
    renderActivityList($('#recent-activity'), overview.recentActivity);
  }
  function renderOperations(operations) {
    const shipmentHost = $('#shipments');
    shipmentHost.textContent = '';
    for (const item of operations.shipments) {
      row(shipmentHost, item.trackingNumber, `${item.status} · ${item.origin} → ${item.destination}${item.assignedStaff ? ` · ${item.assignedStaff.displayName}${item.assignedStaff.registrationNumber ? ` (${item.assignedStaff.registrationNumber})` : ''}` : ''}`);
    }
    if (!operations.shipments.length) shipmentHost.textContent = 'No shipments recorded.';
    const riderHost = $('#riders');
    riderHost.textContent = '';
    for (const item of operations.riders) row(riderHost, item.displayName, `${item.registrationNumber || 'No registration number'} · ${item.workload.activeAssigned} active`);
    if (!operations.riders.length) riderHost.textContent = 'No active riders.';
    const vendorHost = $('#vendor-orders');
    vendorHost.textContent = '';
    for (const item of operations.vendorOrders) row(vendorHost, item.orderReference, `${item.businessName} · ${item.status}`);
    if (!operations.vendorOrders.length) vendorHost.textContent = 'Vendor order data unavailable or empty.';
    const requests = $('#requests');
    requests.textContent = '';
    for (const item of operations.requests) row(requests, item.id, `${item.source} · ${item.status} · ${item.senderName || ''} → ${item.receiverName || ''}`);
    if (!operations.requests.length) requests.textContent = 'No incoming requests recorded.';
  }
  function renderAudit(data) { renderActivityList($('#audit'), data.items || []); }
  let refreshTimer;
  async function refresh() {
    try {
      const [overview, operations, activity] = await Promise.all([
        api('/api/ceo/overview'), api('/api/ceo/operations?page=1&limit=20'), api('/api/ceo/activity?page=1&limit=20'),
      ]);
      renderOverview(overview.overview);
      renderOperations(operations.operations);
      renderAudit(activity.activity);
      showSessionActions(false);
      notice('Server-confirmed executive data loaded.');
    } catch (error) { showSessionActions(error.kind === 'auth' || error.kind === 'forbidden'); notice(error.message); }
    finally { clearTimeout(refreshTimer); refreshTimer = setTimeout(() => { if (!document.hidden) refresh(); }, 20000); }
  }
  document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => {
    document.querySelectorAll('[data-view]').forEach(item => item.setAttribute('aria-selected', String(item === button)));
    document.querySelectorAll('.view').forEach(view => { view.hidden = view.id !== button.dataset.view; });
  }));
  $('#activity-filter').addEventListener('submit', async event => {
    event.preventDefault();
    const params = new URLSearchParams(new FormData(event.currentTarget));
    try { renderAudit((await api(`/api/ceo/activity?page=1&limit=50&${params}`)).activity); }
    catch (error) { notice(error.message); }
  });
  window.addEventListener('online', refresh);
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  refresh();
  const notificationScript = document.createElement('script');
  notificationScript.src = '/scripts/portal-notifications.js';
  notificationScript.defer = true;
  document.head.append(notificationScript);
})();
