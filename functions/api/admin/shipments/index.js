import {json, methodNotAllowed, readJson, responseForError} from '../../../_lib/http.js';
import {requirePermission, shipmentScope} from '../../../_lib/authorization.js';
import {createShipment, listShipments, requireShipmentsDatabase} from '../../../_lib/shipments.js';
import {sendCustomerNotice} from '../../../_lib/customer-auth.js';

export async function onRequestPost(context) {
  const {request, env, data} = context;
  try {
    const db = requireShipmentsDatabase(env);
    requirePermission(data.staff, 'shipments.create');
    const input = await readJson(request);
    const shipment = await createShipment(db, input, data.staff, {
      requestId: request.headers.get('CF-Ray'),
    });
    const linked = await db.prepare(`SELECT DISTINCT u.email FROM customer_shipment_links l
      JOIN user u ON u.id = l.user_id WHERE l.shipment_id = ? AND u.emailVerified = 1`).bind(shipment.id).all();
    const notices = Promise.all((linked.results || []).map(customer => sendCustomerNotice(env, request.url, {
      to: customer.email,
      subject: `Shipment ${shipment.trackingNumber} linked to your account`,
      title: 'A shipment was registered for you',
      message: `A shipment was registered with a sender or receiver email that matches your verified customer account. Tracking number: ${shipment.trackingNumber}.`,
      actionLabel: 'View your customer dashboard',
      actionPath: '/customer/',
    })));
    if (typeof context.waitUntil === 'function') context.waitUntil(notices);
    else await notices;
    return json(201, {ok: true, shipment});
  } catch (caught) {
    return responseForError(caught, 'Create shipment');
  }
}

export async function onRequestGet({request, env, data}) {
  try {
    const db = requireShipmentsDatabase(env);
    const result = await listShipments(
      db, new URL(request.url).searchParams, shipmentScope(data.staff),
    );
    return json(200, {ok: true, ...result});
  } catch (caught) {
    return responseForError(caught, 'List shipments');
  }
}

export function onRequest() {
  return methodNotAllowed('GET, POST');
}
