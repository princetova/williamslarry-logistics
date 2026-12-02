import {readJson, json, responseForError} from '../../../_lib/http.js';
import {queueCustomerNotice} from '../../../_lib/customer-auth.js';

export async function onRequestPost(context) {
  const {request, env, data} = context;
  try {
    const body = await readJson(request, 1_000);
    const now = Date.now();
    const key = `customer-claim:${data.customer.id}`;
    const rate = await data.customerDb.prepare(`INSERT INTO rateLimit(id,key,count,lastRequest) VALUES(?,?,1,?)
      ON CONFLICT(key) DO UPDATE SET count = CASE WHEN excluded.lastRequest - rateLimit.lastRequest > 600000 THEN 1 ELSE rateLimit.count + 1 END,
      lastRequest = excluded.lastRequest RETURNING count`).bind(crypto.randomUUID(), key, now).first();
    if (Number(rate?.count || 0) > 10) return json(429, {ok: false, message: 'Too many shipment link attempts. Please try again later.'}, {'retry-after': '600'});
    const tracking = typeof body.trackingNumber === 'string' ? body.trackingNumber.trim().toUpperCase() : '';
    if (/^WLL-[0-9A-HJKMNP-TV-Z]{16}$/.test(tracking)) {
      const shipment = await data.customerDb.prepare('SELECT id, tracking_number, current_status, sender_email, receiver_email FROM shipments WHERE tracking_number = ?').bind(tracking).first();
      if (shipment && data.customer.emailVerified) {
        const nowIso = new Date().toISOString();
        const statements = [];
        if (String(shipment.sender_email || '').toLowerCase() === data.customer.email.toLowerCase()) statements.push(data.customerDb.prepare(`INSERT OR IGNORE INTO customer_shipment_links(id,user_id,shipment_id,relationship,linked_by,verified_at) VALUES(?,?,?,'sender','verified_email',?)`).bind(crypto.randomUUID(), data.customer.id, shipment.id, nowIso));
        if (String(shipment.receiver_email || '').toLowerCase() === data.customer.email.toLowerCase()) statements.push(data.customerDb.prepare(`INSERT OR IGNORE INTO customer_shipment_links(id,user_id,shipment_id,relationship,linked_by,verified_at) VALUES(?,?,?,'receiver','verified_email',?)`).bind(crypto.randomUUID(), data.customer.id, shipment.id, nowIso));
        if (statements.length) {
          const linkCount = statements.length;
          statements.push(data.customerDb.prepare(`INSERT OR IGNORE INTO customer_audit_records(id,user_id,action,resource_type,resource_id,created_at) VALUES(?,?,'customer.shipment_linked','shipment',?,?)`).bind(crypto.randomUUID(), data.customer.id, shipment.id, nowIso));
          const results = await data.customerDb.batch(statements);
          if (results.slice(0, linkCount).some(result => Number(result?.meta?.changes || 0) === 1)) {
            queueCustomerNotice(context, env, request.url, {
              to: data.customer.email,
              subject: `Shipment ${shipment.tracking_number} linked to your account`,
              title: 'Shipment added to your account',
              message: `A shipment was linked after the verified email on your customer account matched the sender or receiver email. Current status: ${shipment.current_status}.`,
              actionLabel: 'View your customer dashboard',
              actionPath: '/customer/',
            });
          }
        }
      }
    }
    return json(202, {ok: true, message: 'If the verified sender or receiver email matches your account, the shipment is now linked.'});
  } catch (caught) { return responseForError(caught, 'Claim shipment'); }
}
