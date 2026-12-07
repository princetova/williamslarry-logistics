import {createCustomerDeliveryRequest, parsePage} from '../../../_lib/customer.js';
import {error, HttpError, json, readJson, responseForError} from '../../../_lib/http.js';
import {sendCustomerNotice} from '../../../_lib/customer-auth.js';
import {onRequestPost as submitEnquiry, validateEnquiryPayload} from '../../enquiry.js';

export async function onRequestGet({request, data}) {
  try {
    const page = parsePage(request.url);
    const result = await data.customerDb.prepare(`SELECT id, request_reference AS requestReference,
      enquiry_reference AS enquiryReference, status, service, created_at AS createdAt, updated_at AS updatedAt
      FROM customer_delivery_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?`)
      .bind(data.customer.id, page.limit, page.offset).all();
    return json(200, {ok: true, items: result.results || [], page: {...page, hasMore: (result.results || []).length === page.limit}});
  } catch (caught) { return responseForError(caught, 'Customer delivery requests'); }
}

export async function onRequestPost({request, env, data, waitUntil}) {
  try {
    const input = await readJson(request, 16_000);
    const payload = {
      sender: data.customer.name,
      sender_email: data.customer.email,
      sender_phone: input.sender_phone,
      pickup: input.pickup,
      receiver: input.receiver,
      receiver_email: String(input.receiver_email || ''),
      receiver_phone: input.receiver_phone,
      destination: input.destination,
      items: input.items,
      service: String(input.service || ''),
      notes: String(input.notes || ''),
      source: 'quote',
    };
    try { validateEnquiryPayload(payload); }
    catch { throw new HttpError(422, 'Please check the delivery request details and try again.'); }
    const {row, isNew} = await createCustomerDeliveryRequest(data.customerDb, data.customer, input);
    if (!isNew && row.status === 'Submitted' && row.enquiryReference) {
      return json(200, {ok: true, request: row, reference: row.enquiryReference, channels: {email: 'accepted'}, message: 'Your request was already submitted.'});
    }
    const notification = await submitEnquiry({request: new Request(request.url.replace('/api/customer/requests', '/api/enquiry'), {
      method: 'POST', headers: new Headers({origin: new URL(request.url).origin, 'content-type': 'application/json', 'CF-Connecting-IP': request.headers.get('CF-Connecting-IP') || ''}),
      body: JSON.stringify(payload),
    }), env, waitUntil, customerRequest: true});
    const body = await notification.json().catch(() => null);
    if (!notification.ok || body?.ok !== true || body?.channels?.email !== 'accepted' || !/^WL-[A-F0-9]{10}$/.test(body.reference || '')) {
      const now = new Date().toISOString();
      await data.customerDb.batch([
        data.customerDb.prepare(`INSERT INTO customer_delivery_request_history (id, request_id, from_status, to_status, actor_type, customer_user_id, created_at)
          SELECT ?, id, status, 'Notification failed', 'system', ?, ? FROM customer_delivery_requests
          WHERE id = ? AND user_id = ? AND status NOT IN ('Submitted','Notification failed')`)
          .bind(crypto.randomUUID(), data.customer.id, now, row.id, data.customer.id),
        data.customerDb.prepare(`UPDATE customer_delivery_requests SET status = 'Notification failed', updated_at = ?, version = version + 1
          WHERE id = ? AND user_id = ? AND status NOT IN ('Submitted','Notification failed')`)
          .bind(now, row.id, data.customer.id),
      ]);
      return error(notification.status >= 500 ? notification.status : 502, 'We could not confirm email notification. Your delivery request was not submitted. Please try again or contact Customer Care.');
    }
    const now = new Date().toISOString();
    const transition = await data.customerDb.batch([
      data.customerDb.prepare(`INSERT INTO customer_delivery_request_history (id, request_id, from_status, to_status, actor_type, customer_user_id, created_at)
        SELECT ?, id, status, 'Submitted', 'system', ?, ? FROM customer_delivery_requests WHERE id = ? AND user_id = ? AND status != 'Submitted'`)
        .bind(crypto.randomUUID(), data.customer.id, now, row.id, data.customer.id),
      data.customerDb.prepare(`UPDATE customer_delivery_requests SET status = 'Submitted', enquiry_reference = ?, updated_at = ?, version = version + 1
        WHERE id = ? AND user_id = ? AND status != 'Submitted'`).bind(body.reference, now, row.id, data.customer.id),
      data.customerDb.prepare(`INSERT OR IGNORE INTO customer_notifications(id,user_id,notification_type,request_id,title,public_message,event_key,created_at)
        SELECT ?, user_id, 'delivery_request', id, 'Delivery request received', 'Your delivery request was sent to our team for review.', 'delivery-request:' || id || ':Submitted:' || version, ?
        FROM customer_delivery_requests WHERE id = ? AND user_id = ? AND status = 'Submitted'`).bind(crypto.randomUUID(), now, row.id, data.customer.id),
    ]);
    if (Number(transition[1]?.meta?.changes || 0) !== 1) {
      const current = await data.customerDb.prepare(`SELECT request_reference AS requestReference, enquiry_reference AS enquiryReference, status
        FROM customer_delivery_requests WHERE id = ? AND user_id = ?`).bind(row.id, data.customer.id).first();
      if (current?.status === 'Submitted' && current.enquiryReference) {
        return json(200, {ok: true, request: current, reference: current.enquiryReference, channels: {email: 'accepted'}, message: 'Your request was already submitted.'});
      }
      return error(503, 'Email was accepted, but the request could not be confirmed. Contact Customer Care before resubmitting.');
    }
    const acknowledgementAccepted = await sendCustomerNotice(env, request.url, {
      to: data.customer.email,
      subject: `Delivery request ${row.requestReference} received`,
      title: 'We received your delivery request',
      message: `Your request ${row.requestReference} has been sent to WilliamsLarry Logistics for review. Enquiry reference: ${body.reference}. The team will confirm availability and pricing before accepting delivery.`,
      actionLabel: 'View your request status',
      actionPath: '/customer/',
    });
    return json(201, {ok: true, request: {...row, status: 'Submitted', enquiryReference: body.reference, version: Number(row.version) + 1}, reference: body.reference, channels: {...body.channels, customerAcknowledgement: acknowledgementAccepted ? 'accepted' : 'unavailable'}, message: body.message});
  } catch (caught) { return responseForError(caught, 'Create customer request'); }
}
