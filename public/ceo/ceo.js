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
  const trackingUrl = reference => {
    const url = new URL('/track-shipment.html', window.location.origin);
    url.searchParams.set('tracking', String(reference || ''));
    return url.href;
  };
  async function copyTracking(reference, status) {
    const value = String(reference || '');
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value);
      else throw new Error('Clipboard unavailable');
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = value; textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed'; textarea.style.opacity = '0';
      document.body.append(textarea); textarea.select();
      try { document.execCommand('copy'); } catch { /* clipboard fallback is best effort */ }
      textarea.remove();
    }
    if (status) {
      status.textContent = 'Copied';
      status.classList.add('is-visible');
      window.setTimeout(() => { status.textContent = ''; status.classList.remove('is-visible'); }, 1800);
    }
  }
  function trackingControl(reference) {
    if (!reference) return null;
    const value = String(reference);
    const wrap = document.createElement('div'); wrap.className = 'tracking-reference';
    const link = document.createElement('a');
    link.className = 'tracking-link'; link.href = trackingUrl(value); link.textContent = value;
    link.target = '_blank'; link.rel = 'noopener noreferrer';
    link.setAttribute('aria-label', `Open tracking page for ${value}`);
    const copy = document.createElement('button');
    copy.type = 'button'; copy.className = 'tracking-copy'; copy.textContent = 'Copy';
    copy.setAttribute('aria-label', `Copy tracking reference ${value}`);
    const status = document.createElement('span'); status.className = 'tracking-copy-status'; status.setAttribute('aria-live', 'polite');
    copy.addEventListener('click', () => copyTracking(value, status));
    wrap.append(link, copy, status);
    return wrap;
  }
  function shipmentCard(item) {
    const card = document.createElement('article'); card.className = 'shipment-row';
    const head = document.createElement('div'); head.className = 'shipment-row-head';
    head.append(trackingControl(item.trackingNumber));
    const status = document.createElement('span'); status.className = 'shipment-status';
    status.textContent = item.currentStatus || item.status || 'Status unavailable';
    head.append(status); card.append(head);
    const meta = document.createElement('div'); meta.className = 'shipment-meta-grid';
    const fields = [
      ['Route', `${item.origin || 'Origin pending'} → ${item.destination || 'Destination pending'}`],
      ['Assigned rider', item.assignedStaff ? `${item.assignedStaff.displayName || 'Assigned'}${item.assignedStaff.registrationNumber ? ` · ${item.assignedStaff.registrationNumber}` : ''}` : 'Unassigned'],
      ['Latest update', item.latestUpdate || item.statusUpdatedAt || item.updatedAt || item.currentStatus || item.status || 'Awaiting update'],
    ];
    for (const [label, value] of fields) {
      const cell = document.createElement('div'); cell.className = 'shipment-meta-cell';
      const caption = document.createElement('span'); caption.className = 'shipment-meta-label'; caption.textContent = label;
      const text = document.createElement('strong'); text.className = 'shipment-meta-value'; text.textContent = String(value);
      cell.append(caption, text); meta.append(cell);
    }
    card.append(meta); return card;
  }
  function renderStats(overview) {
    const orders = overview.shipments.orders || {};
    const dailyAverage = Number(orders.weekly || 0) / 7;
    const cadence = Number(orders.daily || 0) > dailyAverage * 1.1 ? 'Above 7-day average' : Number(orders.daily || 0) < dailyAverage * .9 ? 'Below 7-day average' : 'In line with 7-day average';
    const riderCoverage = overview.riders.registered ? `${Math.round((Number(overview.riders.active || 0) / Number(overview.riders.registered)) * 100)}% active coverage` : 'No registered riders';
    const stats = [
      ['Total shipments', overview.shipments.total, 'All recorded shipments'], ['Active deliveries', overview.shipments.active, 'Current delivery queue'],
      ['Delivered', overview.shipments.completed, 'Completed outcomes'], ['Active riders', overview.riders.active, riderCoverage],
      ['Active vendors', overview.vendors.active, `${overview.vendors.registered || 0} registered partners`], ['Open issues', overview.issues.open, 'Needs attention'],
      ['Success rate', overview.deliverySuccess.rate == null ? '—' : `${overview.deliverySuccess.rate}%`, overview.deliverySuccess.rate == null ? 'No completed deliveries' : overview.deliverySuccess.rate >= 90 ? 'On target' : 'Needs review'],
      ['Orders this month', orders.monthly, cadence],
    ];
    const host = $('#stats');
    host.textContent = '';
    for (const [label, value, meta] of stats) {
      const card = document.createElement('article');
      card.className = 'panel stat';
      const strong = document.createElement('strong');
      strong.textContent = String(value);
      const small = document.createElement('small');
      small.textContent = label;
      const trend = document.createElement('span');
      trend.className = 'kpi-trend';
      trend.textContent = meta;
      card.append(strong, small, trend);
      host.append(card);
    }
  }
  const svgNS = 'http://www.w3.org/2000/svg';
  function svgElement(name, attrs = {}) { const element = document.createElementNS(svgNS, name); for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value)); return element; }
  function tooltip(host, label, value, x, y) { let tip = host.querySelector('.chart-tooltip'); if (!tip) { tip = document.createElement('div'); tip.className = 'chart-tooltip'; host.append(tip); } tip.innerHTML = `<strong>${esc(label)}</strong><small>${Number(value || 0).toLocaleString('en-NG')} confirmed</small>`; tip.style.left = `${Math.max(8, Math.min(host.clientWidth - 140, x))}px`; tip.style.top = `${Math.max(8, y)}px`; tip.hidden = false; }
  function hideTooltip(host) { const tip = host.querySelector('.chart-tooltip'); if (tip) tip.hidden = true; }
  function chartFrame(host) { host.textContent = ''; const svg = svgElement('svg', {viewBox:'0 0 640 240', role:'presentation', focusable:'false'}); host.append(svg); return svg; }
  function chartPointEvents(host, element, label, value, x, y) { element.addEventListener('mouseenter', () => tooltip(host, label, value, x, y)); element.addEventListener('mouseleave', () => hideTooltip(host)); element.addEventListener('focus', () => tooltip(host, label, value, x, y)); element.addEventListener('blur', () => hideTooltip(host)); }
  function lineChart(host, rows) {
    const svg = chartFrame(host); const values = rows.map(row => Number(row.value) || 0); const max = Math.max(1, ...values); const left = 48; const right = 610; const top = 24; const bottom = 188; const step = rows.length > 1 ? (right - left) / (rows.length - 1) : 0;
    [0,.5,1].forEach(ratio => { const y = bottom - (bottom - top) * ratio; svg.append(svgElement('line',{x1:left,x2:right,y1:y,y2:y,class:'chart-gridline'})); const text = svgElement('text',{x:0,y:y+4,class:'chart-axis-label'}); text.textContent = Math.round(max * ratio).toLocaleString('en-NG'); svg.append(text); });
    const points = rows.map((row,index) => ({...row,x:rows.length === 1 ? (left+right)/2 : left + step * index,y:bottom - ((Number(row.value)||0)/max)*(bottom-top)}));
    if (points.length) { const line = points.map((point,index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' '); const area = `${line} L ${points.at(-1).x} ${bottom} L ${points[0].x} ${bottom} Z`; svg.append(svgElement('path',{d:area,class:'chart-area'}),svgElement('path',{d:line,class:'chart-line'})); }
    points.forEach(point => { const circle = svgElement('circle',{cx:point.x,cy:point.y,r:5,class:'chart-point',tabindex:0,'aria-label':`${point.label}: ${point.value}`}); svg.append(circle); chartPointEvents(host,circle,point.label,point.value,point.x/640*host.clientWidth,point.y/240*230); const label = svgElement('text',{x:point.x,y:218,class:'chart-axis-label','text-anchor':'middle'}); label.textContent = point.label; svg.append(label); });
  }
  function doughnutChart(host, rows, centreLabel) {
    const svg = chartFrame(host); svg.setAttribute('viewBox','0 0 320 240'); const group = svgElement('g',{transform:'translate(122 120)'}); const radius = 72; const circumference = 2 * Math.PI * radius; const total = Math.max(1, rows.reduce((sum,row) => sum + (Number(row.value) || 0),0)); let offset = 0; const colours = ['#007bff','#ffea00','#ffffff'];
    group.append(svgElement('circle',{r:radius,class:'donut-track'})); rows.forEach((row,index) => { const value = Number(row.value) || 0; const segment = svgElement('circle',{r:radius,class:'donut-segment',stroke:colours[index % colours.length],'stroke-dasharray':`${(value/total)*circumference} ${circumference}`,'stroke-dashoffset':-offset,tabindex:0,'aria-label':`${row.label}: ${value}`}); group.append(segment); chartPointEvents(host,segment,row.label,value,190,60 + index * 26); offset += (value/total)*circumference; }); const valueText = svgElement('text',{x:0,y:-2,class:'donut-center-value'}); valueText.textContent = centreLabel; const labelText = svgElement('text',{x:0,y:18,class:'donut-center-label'}); labelText.textContent = 'success rate'; group.append(valueText,labelText); svg.append(group); const legend = document.createElement('div'); legend.className = 'chart-legend'; rows.forEach((row,index) => { const item = document.createElement('button'); item.type='button'; item.className='chart-legend-item'; item.setAttribute('aria-pressed','false'); const swatch = document.createElement('span'); swatch.className=`legend-swatch${index === 1 ? ' yellow' : index === 2 ? ' white' : ''}`; const label=document.createElement('span'); label.textContent=`${row.label} · ${row.value}`; item.append(swatch,label); item.addEventListener('click',()=>{item.setAttribute('aria-pressed',String(item.getAttribute('aria-pressed') !== 'true'));}); legend.append(item); }); host.append(legend);
  }
  function barChart(host, rows, colour = '#007bff') {
    const svg = chartFrame(host); const values = rows.map(row => Number(row.value) || 0); const max = Math.max(1, ...values); const left = 44; const right = 614; const top = 24; const bottom = 184; const slot = rows.length ? (right-left)/rows.length : right-left; [0,.5,1].forEach(ratio => { const y=bottom-(bottom-top)*ratio; svg.append(svgElement('line',{x1:left,x2:right,y1:y,y2:y,class:'chart-gridline'})); }); rows.forEach((row,index)=>{const value=Number(row.value)||0; const height=(value/max)*(bottom-top); const x=left+slot*index+slot*.2; const rect=svgElement('rect',{x,y:bottom-height,width:slot*.6,height:Math.max(2,height),rx:5,class:'bar-column',fill:colour,tabindex:0,'aria-label':`${row.label}: ${value}`}); svg.append(rect); chartPointEvents(host,rect,row.label,value,x/640*host.clientWidth,(bottom-height)/240*230); const label=svgElement('text',{x:x+slot*.3,y:214,class:'chart-axis-label','text-anchor':'middle'}); label.textContent=String(row.label).slice(0,12); svg.append(label); });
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
    lineChart($('#volume-chart'), selected == null ? [{label:'24h',value:orders.daily},{label:'7d',value:orders.weekly},{label:'30d',value:orders.monthly}] : [{label:'Selected',value:selected},{label:'7d',value:orders.weekly},{label:'30d',value:orders.monthly}]);
    chartTable($('#volume-table'), selected == null ? [['Last 24 hours', orders.daily || 0], ['Last 7 days', orders.weekly || 0], ['Last 30 days', orders.monthly || 0]] : [['Selected range', selected], ['Last 7 days', orders.weekly || 0], ['Last 30 days', orders.monthly || 0]]);
    const delivered = overview?.deliverySuccess?.delivered || 0;
    const failed = overview?.shipments?.failed || 0;
    const active = overview?.shipments?.active || 0;
    doughnutChart($('#delivery-chart'), [{label:'Delivered',value:delivered},{label:'In progress',value:active},{label:'Failed / returned',value:failed}], overview?.deliverySuccess?.rate == null ? '—' : `${overview.deliverySuccess.rate}%`);
    chartTable($('#delivery-table'), [['Success rate', overview?.deliverySuccess?.rate == null ? 'No completed deliveries yet' : `${overview.deliverySuccess.rate}%`], ['Delivered', delivered], ['Failed / returned', failed]]);
    const riders = (operations?.riders || []).slice(0, 6);
    barChart($('#staff-chart'), riders.map(item => ({label:item.displayName || 'Field worker',value:item.workload?.activeAssigned || 0})), '#007bff');
    chartTable($('#staff-table'), riders.length ? riders.map(item => [item.displayName || 'Field worker', `${item.workload?.activeAssigned || 0} active`]) : [['Staff workload', 'No active assignments yet']]);
    const vendorRows = [['Active vendors', overview?.vendors?.active || 0], ['Registered vendors', overview?.vendors?.registered || 0], ['Recent orders', (operations?.vendorOrders || []).length]];
    barChart($('#vendor-chart'), vendorRows.map(([label,value]) => ({label,value})), '#ffea00');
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
      const tracking = item.trackingNumber || item.details?.trackingNumber || (/^WLL-/i.test(String(item.resourceId || '')) ? item.resourceId : '');
      if (tracking) body.append(trackingControl(tracking));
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
    for (const item of operations.shipments) shipmentHost.append(shipmentCard(item));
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
  const sidebar = $('#ceo-sidebar');
  const sidebarToggle = $('#sidebar-toggle');
  const sidebarScrim = $('#sidebar-scrim');
  const closeSidebar = () => { sidebar?.classList.remove('is-open'); sidebarToggle?.setAttribute('aria-expanded','false'); sidebarToggle?.setAttribute('aria-label','Open executive navigation'); if (sidebarScrim) sidebarScrim.hidden = true; };
  const openSidebar = () => { sidebar?.classList.add('is-open'); sidebarToggle?.setAttribute('aria-expanded','true'); sidebarToggle?.setAttribute('aria-label','Close executive navigation'); if (sidebarScrim) sidebarScrim.hidden = false; };
  sidebarToggle?.addEventListener('click', () => sidebar?.classList.contains('is-open') ? closeSidebar() : openSidebar());
  sidebarScrim?.addEventListener('click', closeSidebar);
  document.addEventListener('keydown', event => { if (event.key === 'Escape') closeSidebar(); });
  const setView = button => { document.querySelectorAll('[data-view]').forEach(item => item.setAttribute('aria-selected', String(item === button))); document.querySelectorAll('.view').forEach(view => { view.hidden = view.id !== button.dataset.view; }); closeSidebar(); };
  document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => setView(button)));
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
  notificationScript.src = '/scripts/portal-notifications.js?v=phase7c';
  notificationScript.defer = true;
  document.head.append(notificationScript);
})();
