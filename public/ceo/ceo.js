(() => {
  const $ = selector => document.querySelector(selector);
  const esc = value => String(value ?? '');
  const noticeEl = $('#notice');
  const sessionActions = $('#session-actions');
  let latestOverview = null;
  let latestOperations = null;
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
  function rangeQuery(value) {
    const parts = new Intl.DateTimeFormat('en-US', {timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit'}).formatToParts(new Date());
    const current = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, Number(part.value)]));
    const base = Date.UTC(current.year, current.month - 1, current.day);
    const toDay = new Date(base).toISOString().slice(0, 10);
    const offset = value === 'today' ? 0 : value === '7d' ? -6 : value === '30d' ? -29 : value === 'month' ? -(current.day - 1) : -(current.dayOfYear || 0);
    const fromDate = value === 'year' ? `${current.year}-01-01` : new Date(base + offset * 86400000).toISOString().slice(0, 10);
    return `?from=${encodeURIComponent(`${fromDate}T00:00:00+01:00`)}&to=${encodeURIComponent(`${toDay}T23:59:59.999+01:00`)}`;
  }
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
  function chartBars(host, values, labels, colour = '#007bff') {
    if (!host) return;
    host.textContent = '';
    const max = Math.max(1, ...values.map(value => Number(value) || 0));
    values.forEach((value, index) => {
      const rowEl = document.createElement('div'); rowEl.className = 'chart-bar-row';
      const label = document.createElement('span'); label.textContent = labels[index];
      const track = document.createElement('span'); track.className = 'chart-bar-track';
      const fill = document.createElement('span'); fill.className = 'chart-bar-fill'; fill.style.width = `${Math.round(((Number(value) || 0) / max) * 100)}%`; fill.style.background = colour;
      track.append(fill); const number = document.createElement('strong'); number.textContent = Number(value || 0).toLocaleString('en-NG');
      rowEl.append(label, track, number); host.append(rowEl);
    });
  }
  function chartTable(host, rows) {
    if (!host) return;
    host.textContent = '';
    const table = document.createElement('table'); table.className = 'accessible-chart-table';
    const tbody = document.createElement('tbody');
    for (const [label, value] of rows) { const rowEl = document.createElement('tr'); const l = document.createElement('th'); l.scope = 'row'; l.textContent = label; const v = document.createElement('td'); v.textContent = String(value ?? '—'); rowEl.append(l, v); tbody.append(rowEl); }
    table.append(tbody); host.append(table);
  }
  function renderAnalytics(overview, operations) {
    latestOverview = overview; latestOperations = operations;
    const orders = overview?.shipments?.orders || {};
    const selected = orders.range == null ? null : orders.range;
    chartBars($('#volume-chart'), selected == null ? [orders.daily, orders.weekly, orders.monthly] : [selected, orders.weekly, orders.monthly], selected == null ? ['Last 24 hours', 'Last 7 days', 'Last 30 days'] : ['Selected range', 'Last 7 days', 'Last 30 days'], '#007bff');
    chartTable($('#volume-table'), selected == null ? [['Last 24 hours', orders.daily || 0], ['Last 7 days', orders.weekly || 0], ['Last 30 days', orders.monthly || 0]] : [['Selected range', selected], ['Last 7 days', orders.weekly || 0], ['Last 30 days', orders.monthly || 0]]);
    const delivered = overview?.deliverySuccess?.delivered || 0;
    const failed = overview?.shipments?.failed || 0;
    const active = overview?.shipments?.active || 0;
    chartBars($('#delivery-chart'), [delivered, active, failed], ['Delivered', 'In progress', 'Failed / returned'], '#ffea00');
    chartTable($('#delivery-table'), [['Success rate', overview?.deliverySuccess?.rate == null ? 'No completed deliveries yet' : `${overview.deliverySuccess.rate}%`], ['Delivered', delivered], ['Failed / returned', failed]]);
    const riders = (operations?.riders || []).slice(0, 6);
    chartBars($('#staff-chart'), riders.map(item => item.workload?.activeAssigned || 0), riders.map(item => item.displayName || 'Field worker'), '#007bff');
    chartTable($('#staff-table'), riders.length ? riders.map(item => [item.displayName || 'Field worker', `${item.workload?.activeAssigned || 0} active`]) : [['Staff workload', 'No active assignments yet']]);
    const vendorRows = [['Active vendors', overview?.vendors?.active || 0], ['Registered vendors', overview?.vendors?.registered || 0], ['Recent orders', (operations?.vendorOrders || []).length]];
    chartBars($('#vendor-chart'), vendorRows.map(([, value]) => value), vendorRows.map(([label]) => label), '#ffea00');
    chartTable($('#vendor-table'), vendorRows);
  }
  function renderActivityList(host, items) {
    host.textContent = '';
    let day = '';
    for (const item of items || []) {
      const actor = item.actor?.displayName || item.actor?.email || item.actor?.subject || 'Unknown actor';
      const role = item.actor?.role || 'Authorized user';
      const currentDay = date(item.createdAt).split(',')[0];
      if (currentDay !== day) { const label = document.createElement('p'); label.className = 'activity-day'; label.textContent = currentDay; host.append(label); day = currentDay; }
      const entry = document.createElement('article'); entry.className = 'activity-item';
      const avatar = document.createElement('span'); avatar.className = 'activity-avatar'; avatar.textContent = actor.split(/\s+/).slice(0, 2).map(value => value[0]).join('').toUpperCase();
      const body = document.createElement('div'); body.className = 'activity-body';
      const heading = document.createElement('strong'); heading.textContent = actor;
      const meta = document.createElement('small'); meta.textContent = `${role} · ${date(item.createdAt)}`;
      const action = document.createElement('p'); action.textContent = `${item.action || 'Activity'}${item.resourceType ? ` · ${item.resourceType}/${item.resourceId || '—'}` : ''}`;
      body.append(heading, meta, action);
      if (item.details && Object.keys(item.details).length) { const details = document.createElement('details'); const summary = document.createElement('summary'); summary.textContent = 'View authorized details'; const pre = document.createElement('pre'); pre.textContent = JSON.stringify(item.details, null, 2); details.append(summary, pre); body.append(details); }
      entry.append(avatar, body); host.append(entry);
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
      const selectedRange = $('#date-range')?.value || '7d';
      const [overview, operations, activity] = await Promise.all([
        api(`/api/ceo/overview${rangeQuery(selectedRange)}`), api('/api/ceo/operations?page=1&limit=20'), api('/api/ceo/activity?page=1&limit=20'),
      ]);
      renderOverview(overview.overview);
      renderOperations(operations.operations);
      renderAnalytics(overview.overview, operations.operations);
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
  $('#date-range')?.addEventListener('change', event => {
    const labels = {today: 'Today', '7d': 'Last 7 days', '30d': 'Last 30 days', month: 'This month', year: 'This year'};
    const meta = document.querySelector('.chart-panel .panel-meta');
    if (meta) meta.textContent = `${labels[event.target.value] || 'Selected range'} · SERVER DATA`;
    if (latestOverview && latestOperations) renderAnalytics(latestOverview, latestOperations);
    refresh();
  });
  window.addEventListener('online', refresh);
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  refresh();
  const notificationScript = document.createElement('script');
  notificationScript.src = '/scripts/portal-notifications.js?v=phase7';
  notificationScript.defer = true;
  document.head.append(notificationScript);
})();
