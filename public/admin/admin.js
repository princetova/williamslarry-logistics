'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const statuses = ['Registered', 'Picked up', 'In transit', 'Arrived at destination', 'Out for delivery', 'Delivered', 'Delayed', 'Cancelled', 'Returned'];
  const terminal = new Set(['Delivered', 'Cancelled', 'Returned']);
  const transitions = {
    Registered: ['Picked up', 'Cancelled'],
    'Picked up': ['In transit', 'Delayed', 'Cancelled', 'Returned'],
    'In transit': ['Arrived at destination', 'Delayed', 'Cancelled', 'Returned'],
    'Arrived at destination': ['Out for delivery', 'Delayed', 'Returned'],
    'Out for delivery': ['Delivered', 'Delayed', 'Returned'],
    Delivered: ['Returned'],
    Delayed: ['In transit', 'Arrived at destination', 'Out for delivery', 'Cancelled', 'Returned'],
    Cancelled: [], Returned: []
  };
  const viewLabels = {overview:'Overview', shipments:'Shipments', create:'New shipment', dispatch:'Dispatch centre', issues:'Delivery issues', 'customer-requests':'Customer requests', finance:'Financial workspace', staff:'Staff management', vendors:'Vendor management', audit:'Activity logs', detail:'Shipment details', 'issue-detail':'Issue report'};
  const refPattern = /^WLL-[0-9A-HJKMNP-TV-Z]{16}$/;
  const st = {
    view: 'overview', run: 0, user: null, mutating: false, locked: false,
    shipmentRef: '', issueId: '', selectedStaff: null,
    list: {page:1, limit:25, total:0, filters:{}},
    dispatch: {page:1, limit:12, total:0, filters:{assignment:'unassigned'}},
    workers: {page:1, limit:8, total:0, filters:{}},
    issues: {page:1, limit:12, total:0, filters:{state:'open'}},
    staff: {page:1, limit:10, total:0, filters:{}, archive:false},
    audit: {page:1, limit:25, total:0, filters:{}},
    customerRequests: {page:1, limit:20, total:0, status:'Submitted'}, vendors: {status:''}, finance: {run:0}
  };
  const owner = () => ['Owner','CEO'].includes(st.user?.role);
  const finance = () => ['Owner','Admin','CEO'].includes(st.user?.role);
  const node = (tag, cls='', value) => {const n = document.createElement(tag); if (cls) n.className = cls; if (value !== undefined && value !== null) n.textContent = String(value); return n;};
  const btn = (label, fn, cls='action secondary sm') => {const n=node('button',cls,label);n.type='button';n.addEventListener('click',fn);return n;};
  const confirmAction = text => typeof window === 'undefined' || typeof window.confirm !== 'function' || window.confirm(text);
  const statBadge = v => node('span','status-badge '+String(v||'').toLowerCase().replace(/[^a-z]+/g,'-'),v||'Unknown');
  const tag = (value, cls='') => node('span','tag '+cls,value);
  const formValues = form => Object.fromEntries([...new FormData(form)].map(([k,v])=>[k,String(v).trim()]).filter(([,v])=>v!==''));
  const initials = text => String(text||'WL').trim().split(/\s+/).slice(0,2).map(x=>x.charAt(0)).join('').toUpperCase()||'WL';
  const num = v => Number.isFinite(+v)?Number(v).toLocaleString('en-NG'):'—';
  const date = v => {if(!v)return '—';const raw=String(v),d=new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw)?raw+'T12:00:00Z':raw);if(Number.isNaN(+d))return '—';return new Intl.DateTimeFormat('en-NG',{timeZone:'Africa/Lagos',day:'numeric',month:'short',year:'numeric',...(/^\d{4}-\d{2}-\d{2}$/.test(raw)?{}:{hour:'2-digit',minute:'2-digit'})}).format(d);};
  const message = (text, error=false) => {const box=$('notice');box.textContent=text||'';box.classList.toggle('error',error);box.hidden=!text;if(text)box.scrollIntoView({block:'nearest'});};
  const empty = (id, text) => {const target=typeof id==='string'?$(id):id;if(target)target.replaceChildren(node('div','empty-state',text));};
  const loading = (id, text='Loading…') => {const target=typeof id==='string'?$(id):id;if(target)target.replaceChildren(node('div','loading-state',text));};
  const ownerOrAdmin = () => ['Owner','Admin','CEO'].includes(st.user?.role);
  function restrictView(view){return view==='staff'&&!ownerOrAdmin() || view==='audit'&&!owner() || view==='finance'&&!finance();}
  function wipePrivate(){
    for(const id of ['recent','shipment-table','dispatch-table','worker-list','issue-list','staff-list','vendor-list','audit-table','detail-content','issue-detail-content','distribution','workload','finance-collections','finance-remittances','finance-settlements'])empty(id,'Sign in again to view operational data.');
    for(const id of ['total','active','delivered','unassigned','pending','issues','week']) {const n=$('stat-'+id);if(n)n.textContent='—';}
    for(const id of ['watch-unassigned','watch-pending','watch-issues','dispatch-unassigned','dispatch-pending','dispatch-workers'])$(id).textContent='—';
    for(const id of ['create-form','staff-form']){const form=$(id);if(form)form.reset();}
    const detailRef=$('detail-ref');if(detailRef)detailRef.textContent='';st.user=null;st.selectedStaff=null;st.shipmentRef='';st.issueId='';
    const app=$('app');if(app)app.hidden=true;
  }
  function lock(text='Your protected session has expired. Reload to sign in again.'){
    st.locked=true;st.run++;wipePrivate();const gate=$('auth-gate'),status=$('auth-status'),retry=$('auth-retry');if(gate)gate.hidden=false;if(status)status.textContent=text;if(retry)retry.hidden=false;
  }
  class ApiError extends Error {constructor(text,status){super(text);this.status=status;}}
  async function api(path,body){
    if(st.locked)throw new ApiError('Session expired.',401);
    let res;
    try{res=await fetch(path,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});}
    catch(error){const failure=new ApiError(navigator.onLine?'The network request failed. Check the latest record before retrying any change.':'You appear to be offline. Reconnect before retrying any change.',0);failure.kind=navigator.onLine?'network':'offline';failure.cause=error;throw failure;}
    let data;
    try{data=await res.json();}catch{throw new ApiError('Unexpected server response. Reload to verify your Access session.',res.status===200?401:res.status);}
    if(!res.ok||data?.ok!==true)throw new ApiError(data?.message||'Request failed. Please retry after reviewing the latest data.',res.status);
    return data;
  }
  function fail(e){
    if(e?.status===401||e?.status===403||e?.status===0){lock(e?.status===0?'The connection was interrupted. Reload and verify the latest records before retrying.':'Access denied or your session expired. Reload to sign in again.');return;}
    message(e?.message||'Unable to load this information.',true);
  }
  async function mutating(fn,button){
    if(st.mutating||st.locked)return;st.mutating=true;if(button)button.disabled=true;
    try{await fn();}catch(e){
      if(e?.status===409){
        const previous=st.view;
        if(previous==='detail')await loadDetail(++st.run);
        else if(previous==='issue-detail')await loadIssueDetail(++st.run);
        else if(previous==='staff'){
          const updating=Boolean(st.selectedStaff);
          if(updating)resetStaff();
          await loadStaff(++st.run);
          message(updating
            ? 'This record changed in another session. Latest details were reloaded; review before retrying.'
            : (e.message||'The staff account could not be created. Review the details and try again.'),true);
          return;
        }
        message('This record changed in another session. Latest details were reloaded; review before retrying.',true);
      }else fail(e);
    }finally{st.mutating=false;if(button)button.disabled=false;}
  }
  function query(resource){return new URLSearchParams({page:String(resource.page),limit:String(resource.limit),...(resource.archive?{archived:'true'}:{}),...resource.filters}).toString();}
  function paging(resource,prefix){const stem=prefix?prefix+'-':'';$(stem+'page-info').textContent=resource.total?`${(resource.page-1)*resource.limit+1}–${Math.min(resource.page*resource.limit,resource.total)} of ${resource.total}`:'0 records';$(stem+'prev').disabled=resource.page<=1;$(stem+'next').disabled=resource.page*resource.limit>=resource.total;}
  function createTable(target,columns,rows,emptyText='No records found.'){
    if(!Array.isArray(rows)||rows.length===0){empty(target,emptyText);return;}
    const table=node('table'),thead=node('thead'),tr=node('tr');
    for(const c of columns){const th=node('th','',c.title);th.scope='col';tr.append(th);}thead.append(tr);table.append(thead);
    const tbody=node('tbody');
    for(const item of rows){const row=node('tr');for(const c of columns){const td=node('td');td.dataset.label=c.title;const result=c.render(item);if(result instanceof Node)td.append(result);else td.textContent=result==null?'—':String(result);row.append(td);}tbody.append(row);}
    table.append(tbody);$(target).replaceChildren(table);
  }
  function twoLine(primary,secondary,cls=''){const wrap=node('div',cls);wrap.append(node('span','',primary||'—'));if(secondary)wrap.append(node('span','secondary-line',secondary));return wrap;}
  function assignmentSummary(item){if(!item.assignedStaff)return tag('Unassigned','warning');if(!item.assignmentAcknowledgedAt)return twoLine(item.assignedStaff.displayName||'Assigned','Awaiting acknowledgement');return twoLine(item.assignedStaff.displayName||'Assigned','Acknowledged');}
  function renderShipments(target,items,showAssignment=false){
    const columns=[{title:'Tracking / sender',render:s=>{const a=node('div');a.append(btn(s.trackingNumber,()=>openShipment(s.trackingNumber),'link-button'));a.append(node('span','secondary-line',s.senderName||''));return a;}},{title:'Route',render:s=>twoLine(s.origin,s.destination?'→ '+s.destination:'')},{title:'Status',render:s=>statBadge(s.currentStatus)}];
    if(showAssignment)columns.push({title:'Assigned worker',render:s=>assignmentSummary(s)});
    columns.push({title:'Est. delivery',render:s=>date(s.estimatedDeliveryDate)},{title:'',render:s=>btn('View ↗',()=>openShipment(s.trackingNumber),'link-button')});
    createTable(target,columns,items,'No shipments match the selected filters.');
  }
  function dateLabel(){const now=new Date(),formatted=new Intl.DateTimeFormat('en-NG',{timeZone:'Africa/Lagos',weekday:'short',day:'numeric',month:'short',year:'numeric'}).format(now);const today=$('today-label'),year=$('current-year');if(today)today.textContent=formatted;if(year)year.textContent=String(now.getFullYear());}
  function closeMobile(){const sidebar=$('sidebar');sidebar.classList.remove('is-open');$('mobile-scrim').hidden=true;$('open-nav').setAttribute('aria-expanded','false');}
  function navigate(to,keepNotice=false){
    if(st.mutating&&!keepNotice){message('An update is being submitted. Confirm the result before navigating.',true);return;}
    if(!viewLabels[to]||restrictView(to)||st.locked)return;
    st.view=to;const run=++st.run;
    document.querySelectorAll('.view').forEach(x=>x.hidden=x.id!==to);
    document.querySelectorAll('[data-view].side-link').forEach(x=>{const active=x.dataset.view===(to==='detail'?'shipments':to==='issue-detail'?'issues':to);x.classList.toggle('active',active);if(active)x.setAttribute('aria-current','page');else x.removeAttribute('aria-current');});
    $('crumb').textContent=viewLabels[to];if(!keepNotice)message('');closeMobile();window.scrollTo({top:0,behavior:'instant'});
    const loads={overview,shipments:listing,dispatch:loadDispatch,issues:loadIssues,'customer-requests':loadCustomerRequests,finance:loadFinance,staff:loadStaff,vendors:loadVendors,audit:loadAudit,detail:loadDetail,'issue-detail':loadIssueDetail};
    if(loads[to])loads[to](run);
  }
  async function overview(run){
    for(const id of ['total','active','delivered','unassigned','pending','issues','week'])$('stat-'+id).textContent='—';
    loading('distribution','Loading status distribution…');loading('recent','Loading recent shipments…');loading('workload','Loading workload…');
    try{
      const [stats,latest]=await Promise.all([api('/api/admin/stats'),api('/api/admin/shipments?page=1&limit=6')]);if(run!==st.run)return;
      const d=stats.stats||{},counts=d.byStatus||{};const active=statuses.filter(s=>!terminal.has(s)).reduce((sum,s)=>sum+(Number(counts[s])||0),0);
      for(const [id,v] of Object.entries({total:d.total,active,delivered:counts.Delivered,unassigned:d.unassignedActive,pending:d.pendingAcknowledgements,issues:d.openDeliveryIssues,week:d.createdLast7Days}))$('stat-'+id).textContent=num(v);
      for(const [id,v] of Object.entries({'watch-unassigned':d.unassignedActive,'watch-pending':d.pendingAcknowledgements,'watch-issues':d.openDeliveryIssues}))$(id).textContent=num(v);
      const issueNum=Number(d.openDeliveryIssues)||0;$('nav-issues-count').hidden=!issueNum;$('nav-issues-count').textContent=String(issueNum);
      $('distribution').replaceChildren();const max=Math.max(1,...statuses.map(s=>Number(counts[s])||0));
      for(const label of statuses){const amount=Number(counts[label])||0;const row=node('div','bar-row'),meter=node('progress');meter.max=max;meter.value=amount;meter.setAttribute('aria-label',label+': '+amount);row.append(node('span','',label),meter,node('strong','',num(amount)));$('distribution').append(row);}
      renderShipments('recent',latest.items||[]);
      const workload=Array.isArray(d.staffWorkload)?d.staffWorkload:[];
      if(!workload.length)empty('workload','No active field-worker assignments yet.');else{$('workload').replaceChildren();for(const w of workload.slice(0,6)){const row=node('div','workload-row');row.append(node('span','initials',initials(w.staff?.displayName)));const name=node('div','workload-name');name.append(node('strong','',w.staff?.displayName||'Field worker'),node('small','',`${num(w.pendingAcknowledgements)} pending · ${num(w.delayed)} delayed`));row.append(name,node('span','workload-number',num(w.activeAssigned)));$('workload').append(row);}}
    }catch(e){if(run!==st.run)return;empty('recent','Shipment register unavailable.');empty('distribution','Statistics unavailable.');empty('workload','Worker workload unavailable.');fail(e);}
  }
  async function listing(run){loading('shipment-table','Loading shipments…');try{const d=await api('/api/admin/shipments?'+query(st.list));if(run!==st.run)return;st.list.page=d.page;st.list.limit=d.limit;st.list.total=d.total;renderShipments('shipment-table',d.items||[],true);paging(st.list,'');}catch(e){if(run!==st.run)return;empty('shipment-table','Unable to retrieve shipments.');fail(e);}}
  async function loadDispatch(run){
    loading('dispatch-table','Loading dispatch queue…');loading('worker-list','Loading workers…');
    try{
      const [shipments,workers,stats]=await Promise.all([api('/api/admin/shipments?'+query(st.dispatch)),api('/api/admin/dispatch/workers?'+query(st.workers)),api('/api/admin/stats')]);if(run!==st.run)return;
      Object.assign(st.dispatch,{page:shipments.page,limit:shipments.limit,total:shipments.total});
      Object.assign(st.workers,{page:workers.page,limit:workers.limit,total:workers.total});
      $('dispatch-unassigned').textContent=num(stats.stats?.unassignedActive);$('dispatch-pending').textContent=num(stats.stats?.pendingAcknowledgements);$('dispatch-workers').textContent=num(workers.total);
      renderShipments('dispatch-table',shipments.items||[],true);paging(st.dispatch,'dispatch');
      $('worker-list').replaceChildren();if(!(workers.items||[]).length)empty('worker-list','No active workers found.');
      for(const w of workers.items||[]){const card=node('div','worker-card');card.append(node('span','initials',initials(w.displayName)));const info=node('div','worker-card-info');info.append(node('strong','',w.displayName),node('small','',`${w.registrationNumber||'No registration number'} · ${num(w.workload?.pendingAcknowledgements)} pending · ${num(w.workload?.delayed)} delayed`));card.append(info,node('span','load-pill',`${num(w.workload?.activeAssigned)} active`));$('worker-list').append(card);}paging(st.workers,'worker');
    }catch(e){if(run!==st.run)return;empty('dispatch-table','Dispatch board unavailable.');empty('worker-list','Worker directory unavailable.');fail(e);}
  }
  async function loadIssues(run){loading('issue-list','Loading delivery reports…');try{const d=await api('/api/admin/issues?'+query(st.issues));if(run!==st.run)return;Object.assign(st.issues,{page:d.page,limit:d.limit,total:d.total});$('issue-list').replaceChildren();if(!(d.items||[]).length)empty('issue-list','No issues match these filters.');for(const i of d.items||[]){const card=node('div','issue-card'),main=node('div','issue-card-main'),head=node('div','issue-card-head');head.append(node('h3','',i.type||'Delivery issue'),tag(i.resolution?'Resolved':'Open',i.resolution?'success':'warning'));main.append(head,node('p','',`${i.trackingNumber||'—'} · ${i.publicLocation||'Location not provided'}`));if(i.publicNote)main.append(node('p','',i.publicNote));main.append(node('small','',`Reported by ${i.reportedBy?.displayName||'Field worker'} · ${date(i.occurredAt||i.createdAt)}`));card.append(main,btn('Review ↗',()=>openIssue(i.id)));$('issue-list').append(card);}paging(st.issues,'issue');}catch(e){if(run!==st.run)return;empty('issue-list','Delivery issues unavailable.');fail(e);}}
  function panel(title,kicker){const p=node('section','glass-panel'),h=node('div','panel-heading'),a=node('div');if(kicker)a.append(node('div','eyebrow',kicker));a.append(node('h2','',title));h.append(a);p.append(h);return p;}
  function definition(container,values){const dl=node('dl','kv-list');for(const [label,value] of values){const block=node('div');block.append(node('dt','',label),node('dd','',value===undefined||value===null||value===''?'—':value));dl.append(block);}container.append(dl);}
  function timeline(container,items,type){const list=node('ol','timeline');for(const i of items||[]){const li=node('li');let title='',subtitle='';if(type==='status'){title=i.status;subtitle=[i.publicLocation,i.publicNote,i.internalNote?'Private: '+i.internalNote:null].filter(Boolean).join(' · ');}else if(type==='assignment'){title=i.assignedStaff?.displayName?'Assigned to '+i.assignedStaff.displayName:'Unassigned';subtitle=[i.assignedBy?.displayName?'By '+i.assignedBy.displayName:null,i.note].filter(Boolean).join(' · ');}else{title='Acknowledged by '+(i.staff?.displayName||'worker');subtitle='Assignment confirmed';}li.append(node('h3','',title||'Update'),node('p','',date(i.occurredAt||i.assignedAt||i.acknowledgedAt||i.createdAt)));if(subtitle)li.append(node('p','',subtitle));list.append(li);}if(!list.children.length)container.append(node('p','data-empty','No recorded events.'));else container.append(list);}
  function makeField(label,name,max,kind='text'){const l=node('label','',label);const input=node(kind==='textarea'?'textarea':kind==='select'?'select':'input');if(kind!=='textarea'&&kind!=='select')input.type=kind;else if(kind==='textarea')input.rows=3;input.name=name;if(max)input.maxLength=max;l.append(input);return {label:l,input};}
  function buildActions(form,submitLabel,submit){const actions=node('div','form-buttons'),save=node('button','action primary',submitLabel);save.type='submit';actions.append(save);form.append(actions);form.addEventListener('submit',e=>{e.preventDefault();mutating(()=>submit(form),save);});return save;}
  function openShipment(tracking){if(!refPattern.test(tracking||'')){message('Invalid tracking reference.',true);return;}st.shipmentRef=tracking;navigate('detail');}
  async function copyRef(ref){try{await navigator.clipboard.writeText(ref);message('Tracking reference copied.');}catch{message('Copy this tracking reference: '+ref);}}
  function trackingUrl(ref){const url=new URL('/track-shipment.html',location.origin);url.searchParams.set('tracking',ref);return url.href;}
  async function copyTrackingLink(ref){const url=trackingUrl(ref);try{await navigator.clipboard.writeText(url);message('Customer tracking link copied.');}catch{message('Copy this customer tracking link: '+url);}}
  function openWhatsAppShare(ref){const url=trackingUrl(ref);const text=`Williams Larry Logistics shipment update\nTracking reference: ${ref}\nTrack your shipment: ${url}`;window.open('https://wa.me/?text='+encodeURIComponent(text),'_blank','noopener,noreferrer');}
  async function loadDetail(run){const ref=st.shipmentRef;if(!ref){navigate('shipments');return;}loading('detail-content','Loading shipment details…');try{
    const root='/api/admin/shipments/'+encodeURIComponent(ref);
    const [detailData,histData,assignments,acks,workerData]=await Promise.all([api(root),api(root+'/history'),api(root+'/assignments?page=1&limit=25'),api(root+'/acknowledgements?page=1&limit=25'),api('/api/admin/dispatch/workers?page=1&limit=100')]);if(run!==st.run)return;
    renderDetail(detailData.shipment,histData.items||[],assignments.items||[],acks.items||[],workerData.items||[],workerData.total);
  }catch(e){if(run!==st.run)return;empty('detail-content','Shipment details unavailable.');fail(e);}}
  function renderDetail(s,history,assignments,acks,workers,workerTotal){
    $('detail-ref').textContent=s.trackingNumber;const target=$('detail-content');target.replaceChildren();
    const summary=node('section','glass-panel detail-summary'),a=node('div');a.append(node('div','eyebrow','TRACKING REFERENCE'),node('div','ref-big',s.trackingNumber));const actions=node('div','summary-actions');actions.append(statBadge(s.currentStatus),btn('Copy reference',()=>copyRef(s.trackingNumber)),btn('Copy customer link',()=>copyTrackingLink(s.trackingNumber)),btn('Share on WhatsApp',()=>openWhatsAppShare(s.trackingNumber)));summary.append(a,actions);target.append(summary);
    const cols=node('div','detail-grid'),left=node('div','detail-column'),right=node('div','detail-column');cols.append(left,right);target.append(cols);
    const priv=panel('Private shipment details','CUSTOMER & OPERATIONS');definition(priv,[['Sender',s.sender?.name],['Sender phone',s.sender?.phone],['Receiver',s.receiver?.name],['Receiver phone',s.receiver?.phone],['Pickup address',s.origin?.address],['Delivery address',s.destination?.address],['Item description',s.itemDescription],['Internal notes',s.internalNotes]]);left.append(priv);
    const pub=panel('Customer-visible record','PUBLIC TRACKING FIELDS');definition(pub,[['Origin',s.origin?.publicSummary],['Destination',s.destination?.publicSummary],['Item summary',s.publicItemSummary],['Estimated delivery',date(s.estimatedDeliveryDate)],['Created',date(s.createdAt)],['Last updated',date(s.updatedAt)]]);left.append(pub);
    const assign=panel('Assign delivery worker','DISPATCH CONTROL');definition(assign,[['Current worker',s.assignedStaff?.displayName||'Unassigned'],['Acknowledged',s.assignedStaff?(s.assignmentAcknowledgedAt?date(s.assignmentAcknowledgedAt):'Awaiting acknowledgement'):'Not assigned'],['Assignment sequence',s.assignmentSequence??'—']]);
    const assignForm=node('form','inline-form'),workerLabel=makeField('Delivery worker','staffId');const select=node('select');select.name='staffId';const none=node('option','','— Unassign shipment —');none.value='';select.append(none);for(const w of workers){const opt=node('option','',`${w.displayName}${w.registrationNumber?` · ${w.registrationNumber}`:''} · ${num(w.workload?.activeAssigned)} active`);opt.value=w.id;select.append(opt);}if(s.assignedStaff?.id&&!workers.some(w=>w.id===s.assignedStaff.id)){const opt=node('option','',s.assignedStaff.displayName||'Currently assigned');opt.value=s.assignedStaff.id;select.append(opt);}select.value=s.assignedStaff?.id||'';workerLabel.label.replaceChild(select,workerLabel.input);assignForm.append(workerLabel.label,makeField('Internal dispatch note (optional)','note',300).label);
    if(workerTotal>workers.length)assignForm.append(node('p','inline-note','Only the first 100 active workers are listed. For larger teams, contact the administrator to refine worker selection.'));
    buildActions(assignForm,'Save assignment ↗',async f=>{const values=formValues(f);const staffId=values.staffId||null;if(staffId===(s.assignedStaff?.id||null)){message('Choose a different worker or unassign the current worker.');return;}await api('/api/admin/shipments/'+encodeURIComponent(s.trackingNumber)+'/assignment',{staffId,expectedVersion:s.version,...(values.note?{note:values.note}:{})});message('Assignment updated. Latest shipment details loaded.');await loadDetail(++st.run);});assign.append(assignForm);right.append(assign);
    const updates=panel('Update delivery status','TRACKING & PROGRESS');const allowed=transitions[s.currentStatus]||[];if(!allowed.length)updates.append(node('p','data-empty','This shipment has no further allowed status changes.'));
    else{const f=node('form','inline-form');const next=makeField('Next status','status',null,'select');next.input.required=true;const place=node('option','','Choose next status');place.value='';next.input.append(place);for(const name of allowed){const opt=node('option','',name);opt.value=name;next.input.append(opt);}f.append(next.label,makeField('Public location · city and state','publicLocation',120).label,makeField('Customer-visible update note','publicNote',300,'textarea').label,makeField('Private operational note','internalNote',1000,'textarea').label,makeField('Updated estimated date (optional)','estimatedDeliveryDate',null,'date').label);f.append(node('p','inline-note','Public updates appear on the customer tracking page. Do not enter private details.'));buildActions(f,'Save status update ↗',async form=>{await api('/api/admin/shipments/'+encodeURIComponent(s.trackingNumber)+'/status',{...formValues(form),expectedVersion:s.version});message('Shipment status updated.');await loadDetail(++st.run);});updates.append(f);}right.append(updates);
    const h=panel('Shipment status timeline','TRACKING HISTORY');timeline(h,history,'status');left.append(h);
    const ah=panel('Assignment history','DISPATCH HISTORY');timeline(ah,assignments,'assignment');right.append(ah);
    const ack=panel('Acknowledgement history','STAFF CONFIRMATIONS');timeline(ack,acks,'ack');right.append(ack);
  }
  function openIssue(id){if(!id)return;st.issueId=id;navigate('issue-detail');}
  async function loadIssueDetail(run){loading('issue-detail-content','Loading issue report…');try{const response=await api('/api/admin/issues/'+encodeURIComponent(st.issueId));if(run!==st.run)return;const i=response.issue,target=$('issue-detail-content');target.replaceChildren();const p=panel(i.type||'Delivery issue','FIELD REPORT');definition(p,[['Tracking reference',i.trackingNumber],['Shipment status',i.shipmentStatus],['Reported by',i.reportedBy?.displayName],['Reported at',date(i.occurredAt||i.createdAt)],['Public location',i.publicLocation],['Public note',i.publicNote],['Internal operational report',i.operationalNote],['Resolution',i.resolution?.note||'Open'],['Resolved at',date(i.resolution?.resolvedAt)]]);target.append(p);if(i.trackingNumber&&refPattern.test(i.trackingNumber)){const row=node('div','form-buttons');row.append(btn('View shipment ↗',()=>openShipment(i.trackingNumber)));target.append(row);}if(!i.resolution){const r=panel('Resolve this issue','ADMINISTRATIVE ACTION'),form=node('form','inline-form');const field=makeField('Resolution note','resolutionNote',1000,'textarea');field.input.required=true;form.append(field.label);form.append(node('p','inline-note','Resolution is final; the backend does not support reopening an issue.'));buildActions(form,'Mark resolved ↗',async f=>{const values=formValues(f);await api('/api/admin/issues/'+encodeURIComponent(i.id)+'/resolve',{resolutionNote:values.resolutionNote});message('Issue resolved.');await loadIssueDetail(++st.run);});r.append(form);target.append(r);}}catch(e){if(run!==st.run)return;empty('issue-detail-content','Issue report unavailable.');fail(e);}}
  async function loadStaff(run){if(!ownerOrAdmin())return;loading('staff-list',st.staff.archive?'Loading authorized archive…':'Loading active staff directory…');try{const params=query(st.staff);const d=await api('/api/admin/staff?'+params);if(run!==st.run)return;Object.assign(st.staff,{page:d.page,limit:d.limit,total:d.total});const items=d.items||[];$('staff-list').replaceChildren();if(!items.length)empty('staff-list',st.staff.archive?'No archived staff records found.':'No active or inactive staff records found.');for(const item of items){const card=node('div','staff-card');card.append(node('span','initials',initials(item.displayName)));const info=node('div','info');info.append(node('strong','',item.displayName||'—'),node('small','',`${item.registrationNumber||'No registration number'} · ${item.role||'—'} · ${item.email||'—'}`));card.append(info,tag(item.archivedAt?'Archived':item.active?'Active':'Inactive',item.archivedAt?'warning':item.active?'success':'warning'),btn('Edit',()=>editStaff(item)));if(item.archivedAt)card.append(btn('Restore',()=>restoreStaff(item)));else card.append(btn('Archive',()=>archiveStaff(item)));const emailKey=String(item.email||'').trim().toLowerCase(),nameKey=String(item.displayName||'').trim().toLowerCase();const matches=items.filter(candidate=>candidate.role==='Field Staff'&&(String(candidate.email||'').trim().toLowerCase()===emailKey||(nameKey&&String(candidate.displayName||'').trim().toLowerCase()===nameKey)));const canonical=matches.find(candidate=>!candidate.active&&!candidate.archivedAt&&candidate.role==='Field Staff'),duplicate=matches.find(candidate=>candidate.active&&!candidate.archivedAt&&candidate.role==='Field Staff');if(!st.staff.archive&&canonical?.id===item.id&&duplicate)card.append(btn('Resolve duplicate',()=>resolveDuplicateStaff(canonical,duplicate),'action primary sm'));$('staff-list').append(card);}paging(st.staff,'staff');}catch(e){if(run!==st.run)return;empty('staff-list','Staff directory unavailable.');fail(e);}}
  async function archiveStaff(item){if(!confirmAction(`Archive ${item.displayName} (${item.registrationNumber||'no registration number'})? This preserves history and prevents sign-in.`))return;const reason=typeof window!=='undefined'&&typeof window.prompt==='function'?window.prompt('Reason for archiving this account:','Staff account retired'): 'Staff account retired';if(!reason)return;mutating(async()=>{await api(`/api/admin/staff/${encodeURIComponent(item.id)}/archive`,{expectedVersion:item.version,reason});message('Staff account archived.');await loadStaff(++st.run);},null);}
  async function restoreStaff(item){if(!confirmAction(`Restore ${item.displayName} (${item.registrationNumber||'no registration number'}) and reactivate the account?`))return;mutating(async()=>{await api(`/api/admin/staff/${encodeURIComponent(item.id)}/restore`,{expectedVersion:item.version});message('Staff account restored.');await loadStaff(++st.run);},null);}
  async function resolveDuplicateStaff(canonical,duplicate){if(!confirmAction(`Resolve duplicate registrations ${canonical.registrationNumber||'canonical'} and ${duplicate.registrationNumber||'duplicate'} for ${canonical.displayName}? The duplicate will be archived and current assignments will move to the canonical account.`))return;const reason=typeof window!=='undefined'&&typeof window.prompt==='function'?window.prompt('Reason for this audited identity correction:','Duplicate production registration correction'): 'Duplicate production registration correction';if(!reason)return;mutating(async()=>{await api('/api/admin/staff/correct-duplicate',{canonicalStaffId:canonical.id,duplicateStaffId:duplicate.id,canonicalExpectedVersion:canonical.version,duplicateExpectedVersion:duplicate.version,canonicalEmail:duplicate.email,verifiedAccessSubject:duplicate.accessSubject,reason});message(`Duplicate resolved. ${canonical.registrationNumber} is now the active account.`);await loadStaff(++st.run);},null);}
  function editStaff(item){st.selectedStaff=item;const form=$('staff-form');form.elements.displayName.value=item.displayName||'';form.elements.email.value=item.email||'';form.elements.role.value=item.role||'Field Staff';form.elements.active.value=item.active?'true':'false';$('staff-form-title').textContent='Edit staff account';$('staff-subject-label').hidden=true;form.elements.accessSubject.required=false;$('staff-active-label').hidden=false;$('staff-submit').textContent='Update account ↗';form.scrollIntoView({block:'center',behavior:'smooth'});}
  function resetStaff(){st.selectedStaff=null;$('staff-form').reset();$('staff-form-title').textContent='Register staff account';$('staff-subject-label').hidden=false;$('staff-form').elements.accessSubject.required=true;$('staff-active-label').hidden=true;$('staff-submit').textContent='Create account ↗';}
  async function loadVendors(run){
    if(!owner())return;loading('vendor-list','Loading vendor directory…');
    try{const status=encodeURIComponent(st.vendors.status||'');const d=await api(`/api/admin/vendors?limit=50&offset=0${status?`&status=${status}`:''}`);if(run!==st.run)return;$('vendor-list').replaceChildren();if(!(d.items||[]).length){empty('vendor-list','No vendors match this filter.');return;}
      for(const vendor of d.items){const card=node('article','staff-card'),info=node('div','info');info.append(node('strong','',vendor.businessName||'—'),node('small','',`${vendor.contactPerson||'—'} · ${vendor.email||'—'} · ${vendor.phone||'—'}`));card.append(info,tag(vendor.status||'Unknown',vendor.status==='Active'?'success':'warning'));
        if(vendor.status==='Pending')card.append(btn('Approve & invite',()=>mutating(async()=>{const result=await api(`/api/admin/vendors/${encodeURIComponent(vendor.id)}/approve`,{email:vendor.email,expectedVersion:vendor.version});message(`Vendor approved. Invitation prepared for ${result.invitationUrl||vendor.email}.`);await loadVendors(++st.run);},null,'action primary sm')));
        if(['Approved','Active','Suspended'].includes(vendor.status)){const next=vendor.status==='Suspended'?'Active':'Suspended';card.append(btn(next==='Active'?'Activate':'Suspend',()=>mutating(async()=>{await api(`/api/admin/vendors/${encodeURIComponent(vendor.id)}/status`,{status:next,expectedVersion:vendor.version});message(`Vendor ${next.toLowerCase()}.`);await loadVendors(++st.run);},null,'action secondary sm')));}
        $('vendor-list').append(card);
      }
    }catch(e){if(run!==st.run)return;empty('vendor-list','Vendor directory unavailable.');fail(e);}
  }
  async function loadCustomerRequests(run){
    const target=$('customer-request-list');loading(target,'Loading customer requests…');
    try{
      const state=st.customerRequests;const d=await api(`/api/admin/customer-requests?status=${encodeURIComponent(state.status)}&limit=${state.limit}&offset=${(state.page-1)*state.limit}`);if(run!==st.run)return;
      target.replaceChildren();if(!d.items.length)empty(target,'No requests in this status.');
      for(const request of d.items){
        const card=node('article','issue-card'),main=node('div','issue-card-main'),head=node('div','issue-card-head');head.append(node('h3','',`${request.requestReference} · ${request.senderName}`),tag(request.status,request.status==='Submitted'?'warning':'success'));
        main.append(head,node('p','',`${request.formSource||'quote'} enquiry · ${request.senderEmail} · ${request.senderPhone}`),node('p','',`${request.pickupAddress} → ${request.destinationAddress}`),node('p','',`Receiver: ${request.receiverName} · ${request.receiverPhone}`),node('p','',`Service: ${request.service||'Not specified'} · Items: ${request.items}`));if(request.notes)main.append(node('p','',`Customer notes: ${request.notes}`));
        card.append(main);
        if(request.status==='Submitted'){
          card.append(btn('Accept after review',()=>mutating(async()=>{await api(`/api/admin/customer-requests/${encodeURIComponent(request.id)}/status`,{status:'Accepted',expectedVersion:request.version});message('Request accepted for shipment setup.');navigate('customer-requests',true);},null),'action primary sm'));
          card.append(btn('Decline request',()=>mutating(async()=>{await api(`/api/admin/customer-requests/${encodeURIComponent(request.id)}/status`,{status:'Declined',expectedVersion:request.version});message('Request declined.');navigate('customer-requests',true);},null),'action secondary sm'));
        }else if(request.status==='Accepted'){
          const form=node('form','form-card-inner'),fields=[];
          for(const [label,name,kind] of [['Public origin summary','originPublic','text'],['Public destination summary','destinationPublic','text'],['Public item summary','publicItemSummary','text'],['Estimated delivery date','estimatedDeliveryDate','date'],['Public note','publicNote','text']]){
            const wrapper=node('label','',label),input=node(kind==='text'?'input':'input');input.name=name;input.type=kind;input.maxLength=kind==='text'?160:undefined;if(['originPublic','destinationPublic','publicItemSummary'].includes(name))input.required=true;wrapper.append(input);form.append(wrapper);fields.push(input);
          }
          const submit=node('button','action primary sm','Register shipment');submit.type='submit';form.append(submit);form.addEventListener('submit',event=>{event.preventDefault();const payload=Object.fromEntries(new FormData(form));payload.expectedVersion=request.version;mutating(async()=>{const result=await api(`/api/admin/customer-requests/${encodeURIComponent(request.id)}/convert`,payload);message(`Shipment registered: ${result.shipment.trackingNumber}`);st.customerRequests.status='Converted';navigate('customer-requests',true);},submit);});card.append(form);
        }
        target.append(card);
      }
      $('customer-request-page-info').textContent=`Page ${state.page} · ${state.status}`;$('customer-request-prev').disabled=state.page<=1;$('customer-request-next').disabled=!d.page.hasMore;
    }catch(e){if(run!==st.run)return;empty('customer-request-list','Customer requests unavailable.');fail(e);}
  }
  async function loadAudit(run){if(!owner())return;loading('audit-table','Loading audit events…');try{const d=await api('/api/admin/audit?'+query(st.audit));if(run!==st.run)return;Object.assign(st.audit,{page:d.page,limit:d.limit,total:d.total});const columns=[{title:'Action',render:i=>twoLine(i.action||'—',i.resourceType||'')},{title:'Actor',render:i=>i.actor?.email||i.actor?.staffId||i.actor?.role||'—'},{title:'Resource',render:i=>i.resourceId||'—'},{title:'When',render:i=>date(i.createdAt)}];createTable('audit-table',columns,d.items||[],'No audit events found for these filters.');paging(st.audit,'audit');}catch(e){if(run!==st.run)return;empty('audit-table','Audit records unavailable.');fail(e);}}
  const kobo = value => `₦${(Number(value||0)/100).toLocaleString('en-NG',{minimumFractionDigits:2})}`;
  async function loadFinance(run){if(!finance())return;loading('finance-collections','Loading collections…');loading('finance-remittances','Loading remittances…');loading('finance-settlements','Loading settlements…');try{const [overview,collections,remittances,settlements]=await Promise.all([api('/api/admin/financial/overview'),api('/api/admin/financial/collections?limit=20&offset=0'),api('/api/admin/financial/remittances?limit=20&offset=0'),api('/api/admin/financial/settlements?limit=20&offset=0')]);if(run!==st.run)return;const o=overview.overview||{};const awaiting=(settlements.items||[]).filter(item=>item.status==='Awaiting approval').length;const host=$('finance-overview');host.querySelectorAll('strong')[0].textContent=kobo(o.collections?.verifiedKobo);host.querySelectorAll('strong')[1].textContent=kobo(o.remittances?.verifiedKobo);host.querySelectorAll('strong')[2].textContent=num(awaiting);createTable('finance-collections',[{title:'Order',render:i=>twoLine(i.orderReference,i.trackingNumber||'—')},{title:'Vendor',render:i=>i.vendorName},{title:'Amount',render:i=>kobo(i.amountCollectedKobo)},{title:'Outcome',render:i=>statBadge(i.outcome)},{title:'Action',render:i=>i.outcome==='Declared'&&ownerOrAdmin()?btn('Verify',()=>mutating(async()=>{await api(`/api/admin/financial/collections/${encodeURIComponent(i.id)}/verify`,{expectedVersion:i.version});message('Collection verified.');loadFinance(++st.run);},null),'action primary sm'):'—'}],collections.items||[],'No collection records yet.');createTable('finance-remittances',[{title:'Rider',render:i=>twoLine(i.riderName,i.reference)},{title:'Amount',render:i=>kobo(i.amountKobo)},{title:'Status',render:i=>statBadge(i.status)},{title:'Action',render:i=>i.status==='Submitted'&&ownerOrAdmin()?btn('Verify',()=>mutating(async()=>{await api(`/api/admin/financial/remittances/${encodeURIComponent(i.id)}/verify`,{expectedVersion:i.version});message('Remittance verified.');loadFinance(++st.run);},null),'action primary sm'):'—'}],remittances.items||[],'No remittances yet.');createTable('finance-settlements',[{title:'Vendor',render:i=>i.vendorName},{title:'Amount',render:i=>kobo(i.amountKobo)},{title:'Status',render:i=>statBadge(i.status)},{title:'Action',render:i=>owner()&&i.status==='Awaiting approval'&&i.preparedByStaffId!==st.user.id?btn('Approve',()=>mutating(async()=>{await api(`/api/admin/financial/settlements/${encodeURIComponent(i.id)}/approve`,{expectedVersion:i.version});message('Settlement approved; record the manual transfer separately.');loadFinance(++st.run);},null),'action primary sm'):'—'}],settlements.items||[],'No settlements yet.');}catch(e){if(run!==st.run)return;empty('finance-collections','Financial ledger unavailable.');empty('finance-remittances','Financial ledger unavailable.');empty('finance-settlements','Financial ledger unavailable.');fail(e);}}
  function wireList(formId,section){const f=$(formId);f.addEventListener('submit',e=>{e.preventDefault();st[section].filters=formValues(f);st[section].page=1;navigate(section==='list'?'shipments':section==='workers'?'dispatch':section);});}
  async function initialize(){
    try{dateLabel();
      const data=await api('/api/admin/me');if(!['Owner','Admin','Receptionist','CEO'].includes(data.staff?.role)||data.staff?.active!==true){lock('This account is not authorized for the Admin Portal.');return;}
      st.user=data.staff;const display=data.staff.displayName||data.staff.email||'Administrator';const displayInitials=initials(display);$('user-name').textContent=display;$('user-role').textContent=data.staff.role;$('user-initials').textContent=displayInitials;const topInitials=$('top-initials');topInitials.dataset.initials=displayInitials;if(!topInitials.querySelector('img'))topInitials.textContent=displayInitials;$('welcome-message').textContent=data.staff.role==='Owner'?'Your business, deliveries and people, all in one secure workspace.':'Your desk for shipments, dispatch and day-to-day delivery operations.';
      document.querySelectorAll('[data-owner-only]').forEach(e=>e.hidden=!owner());document.querySelectorAll('[data-staff-management]').forEach(e=>e.hidden=!ownerOrAdmin());document.querySelectorAll('[data-finance-only]').forEach(e=>e.hidden=!finance());document.querySelectorAll('#staff-form select[name="role"] option').forEach(option=>{option.hidden=!owner()&&option.value!=='Field Staff';});$('auth-gate').hidden=true;$('app').hidden=false;const themeToggle=document.querySelector('.wll-theme-toggle'),controlGroup=document.querySelector('.top-actions');if(themeToggle&&controlGroup)controlGroup.append(themeToggle);navigate('overview');
    }catch(e){if(e?.status===401||e?.status===403){lock('Access denied. Please reload to sign in with an authorized account.');}else{lock(e.message||'Unable to verify your protected session.');}}
  }
  document.addEventListener('click',e=>{const target=e.target.closest('button[data-view]');if(!target||!st.user)return;if(target.dataset.dispatchFilter){$('dispatch-filter').elements.assignment.value=target.dataset.dispatchFilter;st.dispatch.filters={assignment:target.dataset.dispatchFilter};st.dispatch.page=1;}navigate(target.dataset.view);});
  $('open-nav').addEventListener('click',()=>{$('sidebar').classList.add('is-open');$('mobile-scrim').hidden=false;$('open-nav').setAttribute('aria-expanded','true');$('close-nav').focus();});
  $('close-nav').addEventListener('click',()=>{closeMobile();$('open-nav').focus();});$('mobile-scrim').addEventListener('click',closeMobile);document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('sidebar').classList.contains('is-open'))closeMobile();});
  $('refresh').addEventListener('click',()=>navigate(st.view));
  for(const status of statuses){const op=node('option','',status);op.value=status;$('filter-status').append(op);}
  $('search-form').addEventListener('submit',e=>{e.preventDefault();st.list.filters=formValues(e.currentTarget);st.list.page=1;navigate('shipments');});$('search-form').addEventListener('reset',()=>{st.list.filters={};st.list.page=1;setTimeout(()=>navigate('shipments'),0);});
  $('prev').addEventListener('click',()=>{if(st.list.page>1){st.list.page--;navigate('shipments');}});$('next').addEventListener('click',()=>{if(st.list.page*st.list.limit<st.list.total){st.list.page++;navigate('shipments');}});
  $('dispatch-filter').addEventListener('submit',e=>{e.preventDefault();st.dispatch.filters=formValues(e.currentTarget);st.dispatch.page=1;navigate('dispatch');});
  $('worker-search').addEventListener('submit',e=>{e.preventDefault();st.workers.filters=formValues(e.currentTarget);st.workers.page=1;navigate('dispatch');});
  $('dispatch-prev').addEventListener('click',()=>{if(st.dispatch.page>1){st.dispatch.page--;navigate('dispatch');}});$('dispatch-next').addEventListener('click',()=>{if(st.dispatch.page*st.dispatch.limit<st.dispatch.total){st.dispatch.page++;navigate('dispatch');}});
  $('worker-prev').addEventListener('click',()=>{if(st.workers.page>1){st.workers.page--;navigate('dispatch');}});$('worker-next').addEventListener('click',()=>{if(st.workers.page*st.workers.limit<st.workers.total){st.workers.page++;navigate('dispatch');}});
  $('issue-filters').addEventListener('submit',e=>{e.preventDefault();st.issues.filters=formValues(e.currentTarget);st.issues.page=1;navigate('issues');});
  $('customer-request-filter').addEventListener('submit',e=>{e.preventDefault();st.customerRequests.status=e.currentTarget.elements.status.value;st.customerRequests.page=1;navigate('customer-requests');});
  $('customer-request-prev').addEventListener('click',()=>{if(st.customerRequests.page>1){st.customerRequests.page--;navigate('customer-requests');}});
  $('customer-request-next').addEventListener('click',()=>{st.customerRequests.page++;navigate('customer-requests');});
  const settlementForm=$('settlement-form');
  if(settlementForm)settlementForm.addEventListener('submit',e=>{e.preventDefault();if(!ownerOrAdmin())return;const payload=Object.fromEntries(new FormData(e.currentTarget));payload.amountKobo=Number(payload.amountKobo);payload.idempotencyKey=crypto.randomUUID();mutating(async()=>{await api('/api/admin/financial/settlements',payload);e.currentTarget.reset();message('Settlement prepared for executive approval.');await loadFinance(++st.run);},e.currentTarget.querySelector('[type="submit"]'));});
  $('issue-prev').addEventListener('click',()=>{if(st.issues.page>1){st.issues.page--;navigate('issues');}});$('issue-next').addEventListener('click',()=>{if(st.issues.page*st.issues.limit<st.issues.total){st.issues.page++;navigate('issues');}});
  $('staff-filters').addEventListener('submit',e=>{e.preventDefault();st.staff.filters=formValues(e.currentTarget);st.staff.page=1;navigate('staff');});
  $('staff-archive-toggle').addEventListener('click',e=>{st.staff.archive=!st.staff.archive;st.staff.page=1;st.staff.filters={};const button=e.currentTarget;button.textContent=st.staff.archive?'Back to active directory':'View archive';button.setAttribute('aria-pressed',String(st.staff.archive));$('staff-directory-kicker').textContent=st.staff.archive?'AUTHORIZED ARCHIVE':'ACTIVE DIRECTORY';$('staff-directory-title').textContent=st.staff.archive?'Archived accounts':'Current employees';$('staff-directory-note').textContent=st.staff.archive?'Historical records are preserved':'Archived duplicates are hidden';navigate('staff');});
  $('staff-prev').addEventListener('click',()=>{if(st.staff.page>1){st.staff.page--;navigate('staff');}});$('staff-next').addEventListener('click',()=>{if(st.staff.page*st.staff.limit<st.staff.total){st.staff.page++;navigate('staff');}});
  $('vendor-filter').addEventListener('submit',e=>{e.preventDefault();st.vendors.status=e.currentTarget.elements.status.value;navigate('vendors');});
  $('vendor-form').addEventListener('submit',e=>{e.preventDefault();if(!owner())return;const form=e.currentTarget;mutating(async()=>{const vendor=await api('/api/admin/vendors',formValues(form));message(`Vendor registered: ${vendor.vendor?.businessName||'account created'}. Approve it from the directory to prepare the secure invitation.`);form.reset();await loadVendors(++st.run);},form.querySelector('[type="submit"]'));});
  $('audit-filters').addEventListener('submit',e=>{e.preventDefault();st.audit.filters=formValues(e.currentTarget);st.audit.page=1;navigate('audit');});
  $('audit-filters').addEventListener('reset',()=>{st.audit.filters={};st.audit.page=1;setTimeout(()=>navigate('audit'),0);});
  $('audit-prev').addEventListener('click',()=>{if(st.audit.page>1){st.audit.page--;navigate('audit');}});$('audit-next').addEventListener('click',()=>{if(st.audit.page*st.audit.limit<st.audit.total){st.audit.page++;navigate('audit');}});
  $('staff-reset').addEventListener('click',resetStaff);
  $('staff-form').addEventListener('submit',e=>{e.preventDefault();if(!ownerOrAdmin())return;const form=e.currentTarget;if(st.selectedStaff&&!confirmAction(`Confirm updating ${st.selectedStaff.displayName}'s role, email or active status?`))return;mutating(async()=>{const payload=formValues(form);if(st.selectedStaff){delete payload.accessSubject;payload.expectedVersion=st.selectedStaff.version;payload.active=payload.active==='true';await api('/api/admin/staff/'+encodeURIComponent(st.selectedStaff.id),payload);message('Staff account updated.');}else{await api('/api/admin/staff',payload);message('Staff account created.');}resetStaff();await loadStaff(++st.run);},$('staff-submit'));});
  $('create-form').addEventListener('submit',e=>{e.preventDefault();const form=e.currentTarget;mutating(async()=>{const payload=formValues(form);for(const key of ['senderPhone','receiverPhone']){const n=(payload[key]||'').replace(/\D/g,'').length;if(n<7||n>15)throw new ApiError('Both phone numbers must contain 7–15 digits.',422);}const response=await api('/api/admin/shipments',payload),ref=response.shipment?.trackingNumber;if(!refPattern.test(ref||''))throw new ApiError('The server response was incomplete. Check the shipment register before retrying.',0);form.reset();st.shipmentRef=ref;message('Shipment registered. Reference: '+ref);navigate('detail',true);},form.querySelector('[type="submit"]'));});
  window.addEventListener('online',()=>{if(st.user&&!st.locked)navigate(st.view,true);});window.addEventListener('focus',()=>{if(st.user&&!st.locked)navigate(st.view,true);});document.addEventListener('visibilitychange',()=>{if(!document.hidden&&st.user&&!st.locked)navigate(st.view,true);});window.addEventListener('pagehide',()=>{st.run++;wipePrivate();});window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
  function ensureAdjustmentPanel(){
    if($('finance-adjustments'))return;
    const section=node('section','glass-panel');section.style.marginTop='18px';
    const heading=node('div','panel-heading'),headingCopy=node('div');headingCopy.append(node('div','eyebrow','ADJUSTMENTS / REFUNDS / REVERSALS'),node('h2','', 'Controlled financial corrections'));heading.append(headingCopy);
    const form=node('form','filter-strip compact');form.id='adjustment-form';
    const selectField=(label,name,options)=>{const wrapper=node('label','',label),select=node('select');select.name=name;for(const option of options){const item=node('option','',option.label);item.value=option.value;select.append(item);}wrapper.append(select);return wrapper;};
    const textField=(label,name,type='text')=>{const wrapper=node('label','',label),input=node('input');input.name=name;input.type=type;input.required=true;input.maxLength=type==='number'?undefined:500;if(type==='number')input.min='1';wrapper.append(input);return wrapper;};
    form.append(selectField('Kind','kind',[{label:'Refund',value:'Refund'},{label:'Adjustment',value:'Adjustment'},{label:'Reversal',value:'Reversal'}]),selectField('Source type','sourceType',[{label:'Vendor order',value:'vendor_order'},{label:'Payment collection',value:'payment_collection'},{label:'Financial transaction',value:'financial_transaction'}]),textField('Source reference','sourceId'),textField('Amount (kobo)','amountKobo','number'),textField('Reason','reason'));const submit=node('button','action primary','Request correction');submit.type='submit';form.append(submit);
    const tableHost=node('div','table-host');tableHost.id='finance-adjustments';tableHost.append(node('div','loading-state','Loading adjustments…'));section.append(heading,form,tableHost);$('finance').append(section);
    form.addEventListener('submit',event=>{event.preventDefault();const payload=Object.fromEntries(new FormData(event.currentTarget));payload.amountKobo=Number(payload.amountKobo);payload.idempotencyKey=crypto.randomUUID();mutating(async()=>{await api('/api/admin/financial/adjustments',payload);event.currentTarget.reset();message('Financial correction requested for executive approval.');loadAdjustments();},submit);});
  }
  async function loadAdjustments(){
    if(!finance())return;ensureAdjustmentPanel();
    try{
      const data=await api('/api/admin/financial/adjustments?limit=20&offset=0');
      const action=item=>{
        if(item.status==='Requested'&&owner()&&item.requestedBy!==st.user.displayName){const approve=()=>mutating(async()=>{await api(`/api/admin/financial/adjustments/${encodeURIComponent(item.id)}/approve`,{expectedVersion:item.version});message('Correction approved.');loadAdjustments();},null);return btn('Approve',approve,'action primary sm');}
        if(item.status==='Approved'&&ownerOrAdmin()){const apply=()=>mutating(async()=>{await api(`/api/admin/financial/adjustments/${encodeURIComponent(item.id)}/apply`,{expectedVersion:item.version});message('Correction applied to the ledger.');loadAdjustments();},null);return btn('Apply',apply,'action primary sm');}
        return '—';
      };
      createTable('finance-adjustments',[{title:'Kind',render:item=>twoLine(item.kind,item.sourceType+': '+item.sourceId)},{title:'Amount',render:item=>kobo(item.amountKobo)},{title:'Status',render:item=>statBadge(item.status)},{title:'Action',render:action}],data.items||[],'No financial corrections requested.');
    }catch(error){empty('finance-adjustments','Adjustments unavailable.');fail(error);}
  }
  document.addEventListener('click',event=>{if(event.target.closest('[data-view="finance"]'))loadAdjustments();});
  initialize();
})();
