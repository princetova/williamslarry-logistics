(() => {
  const phase7Styles = document.createElement('link'); phase7Styles.rel = 'stylesheet'; phase7Styles.href = '../styles/phase7-portals.css?v=phase7'; document.head.append(phase7Styles);
  const brandStyles = document.createElement('link'); brandStyles.rel = 'stylesheet'; brandStyles.href = '../styles/phase7-brand.css?v=phase7'; document.head.append(brandStyles);
  const themeScript = document.createElement('script'); themeScript.src = '../scripts/theme-toggle.js?v=phase7c'; themeScript.defer = true; document.head.append(themeScript);
  document.body.classList.add('portal-page');
  const $ = selector => document.querySelector(selector);
  const notice = $('#portal-message');
  const views = [...document.querySelectorAll('.portal-view')];
  const state = {offset: 0, limit: 20, hasMore: true};
  async function api(path, options = {}) {
    const response = await fetch(`/api/customer${path}`, {credentials: 'same-origin', cache: 'no-store', ...options,
      headers: {'content-type': 'application/json', accept: 'application/json', ...(options.headers || {})}});
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) { location.assign('/customer/login/'); throw new Error('Sign in again to continue.'); }
    if (!response.ok || data.ok === false) throw new Error(data.message || 'This request could not be completed.');
    return data;
  }
  const element = (tag, className = '', text = '') => { const node = document.createElement(tag); if (className) node.className = className; if (text) node.textContent = text; return node; };
  const show = (text, target = notice) => { target.textContent = text || ''; };
  function ensureNotificationBell() {
    const header = document.querySelector('.portal-header');
    if (!header || $('#customer-notification-bell')) return;
    const bell = element('button', 'customer-notification-bell');
    bell.id = 'customer-notification-bell'; bell.type = 'button'; bell.setAttribute('aria-label', 'Open notifications');
    bell.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"></path><path d="M10 21h4"></path></svg><b id="customer-notification-count" hidden>0</b>';
    bell.addEventListener('click', () => go('notifications'));
    header.insertBefore(bell, $('#signout-button'));
  }
  function updateNotificationBadge(items) {
    const badge = $('#customer-notification-count');
    if (!badge) return;
    const unread = (Array.isArray(items) ? items : []).filter(item => !item.readAt).length;
    badge.textContent = String(unread); badge.hidden = unread === 0;
  }
  function go(name) {
    views.forEach(view => { view.hidden = view.id !== `view-${name}`; });
    document.querySelectorAll('[data-view]').forEach(item => item.classList.toggle('active', item.dataset.view === name));
    $('#portal-nav').classList.remove('open'); $('#menu-button').setAttribute('aria-expanded', 'false');
    if (name === 'shipments') shipments(true); if (name === 'request') requests(); if (name === 'addresses') addresses();
    if (name === 'notifications') notifications(); if (name === 'account') profile();
  }
  document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => go(button.dataset.view)));
  $('#menu-button').addEventListener('click', () => { const open = $('#portal-nav').classList.toggle('open'); $('#menu-button').setAttribute('aria-expanded', String(open)); });
  $('#signout-button').addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const response = await fetch('/api/customer-auth/sign-out', {
        method: 'POST', credentials: 'same-origin',
        headers: {'content-type': 'application/json', accept: 'application/json'},
        body: JSON.stringify({}),
      });
      if (!response.ok) throw new Error('Sign-out was not confirmed.');
      location.assign('/customer/login/');
    } catch {
      show('We could not confirm sign-out. Please try again.');
      button.disabled = false;
    }
  });
  async function me() {
    try { const payload = await api('/me'); const customer = payload.customer || payload.user || {}; const name = customer.name || customer.displayName || 'there'; const email = customer.email || ''; $('#customer-name').textContent = name; $('#account-email').textContent = email; $('#request-sender').value = name; $('#request-email').value = email; }
    catch (error) { $('#customer-name').textContent = 'there'; show(error.message || 'Your customer profile is temporarily unavailable.'); }
  }
  async function dashboard() {
    try {
      const data = await api('/dashboard'); const statistics = data.statistics || {}; const recentActivity = Array.isArray(data.recentActivity) ? data.recentActivity : []; const dashboardNotifications = Array.isArray(data.notifications) ? data.notifications : [];
      ensureNotificationBell(); updateNotificationBadge(dashboardNotifications);
      $('#stat-active').textContent = statistics.activeDeliveries ?? 0; $('#stat-pending').textContent = statistics.pendingRequests ?? 0; $('#stat-completed').textContent = statistics.completedDeliveries ?? 0;
      const recent = $('#recent-activity'); recent.replaceChildren();
      if (!recentActivity.length) recent.textContent = 'No shipment activity yet. Your linked deliveries will appear here.';
      for (const row of recentActivity) recent.append(element('article','feed-row',`${row.current_status || row.status || 'Update'} · ${row.tracking_number || row.trackingNumber || 'Shipment'} · ${row.destination_public || row.destination || 'Shipment update'}`));
      const preview = $('#preview-notifications'); preview.replaceChildren();
      if (!dashboardNotifications.length) preview.textContent = 'You have no notifications yet.';
      for (const item of dashboardNotifications) preview.append(notificationRow(item, true));
    } catch (error) { $('#stat-active').textContent = '—'; $('#stat-pending').textContent = '—'; $('#stat-completed').textContent = '—'; show(error.message || 'Your dashboard is temporarily unavailable.'); }
  }
  async function shipments(reset = false) {
    const target = $('#shipments-list'); if (reset) { state.offset = 0; state.hasMore = true; target.replaceChildren(element('p','list-empty','Loading shipments…')); }
    if (!state.hasMore) return;
    try {
      const result = await api(`/shipments?limit=${state.limit}&offset=${state.offset}`); if (reset) target.replaceChildren();
      if (!result.items.length && reset) target.textContent = 'No shipments are linked to your account yet. Guest tracking remains available.';
      for (const shipment of result.items) {
        const card = element('article','shipment-card glass'); card.append(element('p','eyebrow',shipment.relationship.toUpperCase()),element('h3','',shipment.trackingNumber),element('p','',`${shipment.origin || 'Origin'} → ${shipment.destination || 'Destination'}`),element('span','status-pill',shipment.currentStatus));
        const button = element('button','link-button','View delivery history →'); button.type = 'button'; button.addEventListener('click',()=>shipmentDetail(shipment.trackingNumber)); card.append(button); target.append(card);
      }
      state.offset += result.items.length; state.hasMore = result.page.hasMore; $('#load-more').hidden = !state.hasMore;
    } catch (error) { target.textContent = error.message; }
  }
  async function shipmentDetail(tracking) {
    const target = $('#shipment-detail'); target.hidden = false; target.replaceChildren(element('p','','Loading shipment…'));
    try { const {shipment} = await api(`/shipments/${encodeURIComponent(tracking)}`); target.replaceChildren(element('p','eyebrow','SHIPMENT DETAILS'),element('h3','',shipment.trackingNumber),element('p','',`${shipment.currentStatus} · ${shipment.origin} → ${shipment.destination}`),element('p','muted',`Estimated delivery: ${shipment.estimatedDeliveryDate || 'To be confirmed'}`));
      const list = element('ol','history-list'); for (const item of shipment.history) list.append(element('li','',`${item.status}${item.location ? ` · ${item.location}` : ''}${item.note ? ` · ${item.note}` : ''}`)); target.append(list);
    } catch (error) { target.replaceChildren(element('p','',error.message)); }
  }
  $('#load-more').addEventListener('click',()=>shipments());
  $('#claim-form').addEventListener('submit',async event=>{event.preventDefault();const button=event.submitter;button.disabled=true;try{const result=await api('/shipments/claim',{method:'POST',body:JSON.stringify({trackingNumber:$('#claim-tracking').value})});show(result.message);await dashboard();}catch(error){show(error.message);}finally{button.disabled=false;}});
  async function requests() { const target=$('#request-history');target.textContent='Loading requests…';try{const data=await api('/requests');target.replaceChildren();if(!data.items.length){target.textContent='You have not sent a delivery request yet.';return;}for(const item of data.items)target.append(element('article','feed-row',`${item.requestReference} · ${item.status}${item.enquiryReference?` · Enquiry ${item.enquiryReference}`:''}`));}catch(error){target.textContent=error.message;} }
  $('#request-form').addEventListener('submit',async event=>{
    event.preventDefault();const form=event.currentTarget;const button=form.querySelector('.request-actions button');const status=$('#request-status');button.disabled=true;status.textContent='Submitting your request…';$('#whatsapp-fallback').replaceChildren();
    const formData=new FormData(form);const values=Object.fromEntries(formData);values.idempotencyKey=crypto.randomUUID();
    try{const result=await api('/requests',{method:'POST',body:JSON.stringify(values)});if(result.channels?.email!=='accepted')throw new Error('Email acceptance was not confirmed. No WhatsApp handoff was started.');status.textContent=`${result.message} Reference: ${result.reference}`;window.WLLWhatsAppFollowup?.onEmailAccepted({payload:result,formData,source:'quote',result:$('#whatsapp-fallback')});form.reset();$('#request-sender').value=$('#customer-name').textContent;$('#request-email').value=$('#account-email').textContent;await requests();await dashboard();}
    catch(error){status.textContent=error.message;}finally{button.disabled=false;}
  });
  async function addresses(){const target=$('#addresses-list');target.textContent='Loading addresses…';try{const data=await api('/addresses');target.replaceChildren();if(!data.items.length){target.append(element('p','list-empty glass','No saved addresses yet. Add one above.'));return;}
    for(const item of data.items){const card=element('article','address-card glass');card.append(element('p','eyebrow',`${item.label}${item.isDefault?' · DEFAULT':''}`),element('h3','',item.contactName),element('p','',`${item.addressLine}, ${item.city}, ${item.region}, ${item.country}`),element('p','muted',item.phone));
      const pickup=element('button','link-button','Use for pickup');pickup.type='button';pickup.addEventListener('click',()=>{for(const key of ['pickup','sender_phone']){const field=$('#request-form').elements[key];if(field)field.value=key==='pickup'?`${item.addressLine}, ${item.city}, ${item.region}, ${item.country}`:item.phone;}go('request');});
      const drop=element('button','link-button','Use for drop-off');drop.type='button';drop.addEventListener('click',()=>{const field=$('#request-form').elements.destination;field.value=`${item.addressLine}, ${item.city}, ${item.region}, ${item.country}`;go('request');});
      const remove=element('button','link-button','Delete');remove.type='button';remove.addEventListener('click',async()=>{if(!confirm('Delete this saved address?'))return;try{await api(`/addresses/${encodeURIComponent(item.id)}?version=${item.version}`,{method:'DELETE'});await addresses();}catch(error){show(error.message);}});card.append(pickup,drop,remove);target.append(card);
    }
  }catch(error){target.textContent=error.message;}}
  $('#address-form').addEventListener('submit',async event=>{event.preventDefault();const form=event.currentTarget;const values=Object.fromEntries(new FormData(form));values.isDefault=form.elements.isDefault.checked;try{await api('/addresses',{method:'POST',body:JSON.stringify(values)});form.reset();form.elements.country.value='Nigeria';await addresses();show('Address saved.');}catch(error){show(error.message);}});
  function notificationRow(item,compact=false){const row=element('article',`feed-row ${item.readAt?'':'unread'}`);row.append(element('strong','',item.title),element('span','',item.message));if(!compact&&!item.readAt){const button=element('button','link-button','Mark as read');button.type='button';button.addEventListener('click',async()=>{await api(`/notifications/${encodeURIComponent(item.id)}/read`,{method:'POST',body:'{}'});await notifications();});row.append(button);}return row;}
  async function notifications(){ensureNotificationBell();const target=$('#notifications-list');target.textContent='Loading notifications…';try{const data=await api('/notifications');updateNotificationBadge(data.items);target.replaceChildren();if(!data.items.length){target.textContent='You have no notifications yet.';return;}for(const item of data.items)target.append(notificationRow(item));}catch(error){target.textContent=error.message;}}
  async function profile(){try{const {profile}=await api('/profile');const form=$('#profile-form');form.elements.accountType.value=profile.accountType;form.elements.businessName.value=profile.businessName||'';form.elements.phone.value=profile.phone||'';}catch(error){show(error.message);}}
  $('#profile-form').addEventListener('submit',async event=>{event.preventDefault();const values=Object.fromEntries(new FormData(event.currentTarget));try{await api('/profile',{method:'PATCH',body:JSON.stringify(values)});show('Your profile was updated.');}catch(error){show(error.message);}});
  ensureNotificationBell(); me();dashboard();
  const profileScript=document.createElement('script');profileScript.src='../scripts/profile-picture.js?v=phase7';profileScript.defer=true;document.head.append(profileScript);
})();
