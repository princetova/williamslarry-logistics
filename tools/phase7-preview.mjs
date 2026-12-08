import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const port = Number(process.env.PHASE7_PREVIEW_PORT || 4173);
const json = (response, body, status = 200) => { response.writeHead(status, {'content-type':'application/json; charset=utf-8','cache-control':'no-store'}); response.end(JSON.stringify(body)); };
const overview = {shipments:{total:42,active:17,completed:25,failed:2,orders:{daily:3,weekly:12,monthly:42,range:12}},riders:{registered:8,active:6},vendors:{registered:5,active:4},customerConfirmation:{available:true,confirmed:31,rate:73.8},deliverySuccess:{available:true,delivered:25,terminal:27,rate:92.6},issues:{open:3},alerts:[{type:'pending_acknowledgements',severity:'warning',count:2},{type:'open_delivery_issues',severity:'critical',count:3}],recentActivity:[{id:'fixture-1',actor:{displayName:'THOMPSON OSAKA CHIAMAKA',role:'Admin'},action:'shipment.assigned',resourceType:'shipment',resourceId:'WLL-FIXTURE-001',details:{worker:'WI/LA/26/004'},createdAt:'2026-12-09T09:35:00.000Z'},{id:'fixture-2',actor:{displayName:'TOBY-DIALA PRINCETOVA',role:'Field Staff'},action:'shipment.status_updated',resourceType:'shipment',resourceId:'WLL-FIXTURE-002',details:{status:'In transit'},createdAt:'2026-12-08T16:20:00.000Z'}],financials:{available:false,reason:'Financial operations are disabled in this local fixture.'},dispatch:{unassignedActive:4,pendingAcknowledgements:2}};
const operations = {page:1,limit:20,shipments:[{trackingNumber:'WLL-FIXTURE-001',status:'Assigned',origin:'Umuahia',destination:'Owerri',assignedStaff:{displayName:'TOBY-DIALA PRINCETOVA',registrationNumber:'WI/LA/26/001'}},{trackingNumber:'WLL-FIXTURE-002',status:'In transit',origin:'Aba',destination:'Lagos',assignedStaff:{displayName:'IHEANACHO BENJAMIN',registrationNumber:'WI/LA/26/004'}}],riders:[{displayName:'TOBY-DIALA PRINCETOVA',registrationNumber:'WI/LA/26/001',workload:{activeAssigned:3}}],vendorOrders:[{orderReference:'KBS-FIXTURE-001',businessName:'Synthetic Vendor',status:'Confirmed'}],requests:[{id:'REQ-FIXTURE-001',source:'guest',status:'Submitted',senderName:'Synthetic sender',receiverName:'Synthetic receiver'}]};
const notifications = [{id:'fixture-notification-1',title:'Assignment acknowledged',message:'WI/LA/26/001 accepted WLL-FIXTURE-001.',unread:true,createdAt:'2026-12-09T09:00:00.000Z',href:'/ceo/'}];
const staff = {staff:{id:'fixture-ceo',displayName:'Synthetic Executive',role:'CEO'},permissions:['stats.all','shipments.read.all','staff.manage']};
const mime = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml'};
function fixtureApi(request, response, pathname) {
  if (pathname === '/api/ceo/overview') return json(response, {ok:true,overview});
  if (pathname === '/api/ceo/operations') return json(response, {ok:true,operations});
  if (pathname === '/api/ceo/activity') return json(response, {ok:true,activity:{page:1,limit:20,total:overview.recentActivity.length,items:overview.recentActivity}});
  if (pathname === '/api/ceo/notifications') return json(response, {ok:true,items:notifications});
  if (pathname === '/api/admin/me') return json(response, {ok:true,staff});
  if (pathname === '/api/admin/stats') return json(response, {ok:true,stats:overview});
  if (pathname === '/api/admin/shipments') return json(response, {ok:true,page:1,limit:20,total:operations.shipments.length,items:operations.shipments});
  if (pathname === '/api/admin/staff') return json(response, {ok:true,page:1,limit:20,total:2,items:[{id:'fixture-staff-1',displayName:'TOBY-DIALA PRINCETOVA',role:'Field Staff',registrationNumber:'WI/LA/26/001',active:true},{id:'fixture-staff-2',displayName:'IHEANACHO BENJAMIN',role:'Field Staff',registrationNumber:'WI/LA/26/004',active:true}]});
  if (pathname.startsWith('/api/admin/notifications')) return json(response, {ok:true,items:notifications});
  if (pathname === '/api/staff/me') return json(response, {ok:true,staff:{id:'fixture-staff-1',displayName:'TOBY-DIALA PRINCETOVA',role:'Field Staff',registrationNumber:'WI/LA/26/001'}});
  if (pathname.startsWith('/api/staff/notifications')) return json(response, {ok:true,items:notifications});
  if (pathname === '/api/vendor/dashboard') return json(response, {ok:true,statistics:{totalOrders:8,awaitingConfirmation:2,inTransit:3,delivered:3},financials:{available:false,reason:'Finance disabled in local fixture.'}});
  if (pathname.startsWith('/api/vendor/notifications')) return json(response, {ok:true,items:notifications});
  if (pathname === '/api/customer/me') return json(response, {ok:true,user:{name:'Synthetic customer',email:'preview@example.test'}});
  if (pathname === '/api/customer/notifications') return json(response, {ok:true,items:notifications});
  if (pathname.endsWith('/profile/image')) return json(response, {ok:true,profileImage:null});
  return json(response, {ok:true,items:[],page:1,limit:20,total:0});
}
const server = http.createServer((request, response) => {
  const url = new URL(request.url, `http://127.0.0.1:${port}`);
  if (url.pathname.startsWith('/api/')) return fixtureApi(request, response, url.pathname);
  const relative = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\//, '');
  let file = path.resolve(root, relative);
  if (url.pathname.endsWith('/') && fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return response.writeHead(404).end('Not found');
  let body = fs.readFileSync(file);
  if (/\/ceo\/|\/admin\/|\/staff\/|\/vendor\/|\/customer\//.test(url.pathname) && file.endsWith('.html')) {
    const banner = '<div style="position:fixed;z-index:9999;top:0;left:0;right:0;padding:7px 12px;background:#ffea00;color:#000;text-align:center;font:700 12px Arial;letter-spacing:.04em">LOCAL SYNTHETIC PREVIEW · NOT PRODUCTION DATA</div>';
    body = Buffer.from(body.toString().replace('<body', `${banner}<body`));
  }
  response.writeHead(200, {'content-type':mime[path.extname(file).toLowerCase()] || 'application/octet-stream','cache-control':'no-store'}); response.end(body);
});
server.listen(port, '127.0.0.1', () => console.log(`Phase 7 synthetic preview: http://127.0.0.1:${port}/ceo/`));
