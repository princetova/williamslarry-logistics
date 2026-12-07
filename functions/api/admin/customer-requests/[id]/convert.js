import {requirePermission} from '../../../../_lib/authorization.js';
import {createTrackingNumber, normalizeTrackingNumber, validateCreateShipment} from '../../../../_lib/shipments.js';
import {json, readJson, responseForError} from '../../../../_lib/http.js';
import {sendCustomerNotice} from '../../../../_lib/customer-auth.js';
import {getGuestRequest, hasGuestRequestTable} from '../../../../_lib/guest-requests.js';

export async function onRequestPost(context) {
  const {request, env, params, data} = context;
  try {
    requirePermission(data.staff, 'shipments.create');
    const db = env.SHIPMENTS_DB;
    if (!db) return json(503, {ok: false, message: 'Customer request services are unavailable.'});
    const body = await readJson(request, 4_000);
    if (!Number.isInteger(body.expectedVersion) || body.expectedVersion < 1) return json(422, {ok: false, message: 'A current request version is required.'});
    let source = 'customer';
    let requestRow = await db.prepare(`SELECT * FROM customer_delivery_requests WHERE id = ? AND status = 'Accepted' AND version = ?`).bind(params.id, body.expectedVersion).first();
    if (!requestRow && await hasGuestRequestTable(db)) {
      const guest = await getGuestRequest(db, params.id);
      if (guest?.status === 'Accepted' && Number(guest.version) === body.expectedVersion) {
        requestRow = guest;
        source = 'guest';
      }
    }
    if (!requestRow) return json(409, {ok: false, message: 'Only a current accepted request can become a shipment.'});
    const values = validateCreateShipment({senderName: requestRow.sender_name, senderEmail: requestRow.sender_email, senderPhone: requestRow.sender_phone,
      receiverName: requestRow.receiver_name, receiverEmail: requestRow.receiver_email, receiverPhone: requestRow.receiver_phone,
      originAddress: requestRow.pickup_address, originPublic: body.originPublic, destinationAddress: requestRow.destination_address,
      destinationPublic: body.destinationPublic, itemDescription: requestRow.items, publicItemSummary: body.publicItemSummary,
      estimatedDeliveryDate: body.estimatedDeliveryDate, internalNotes: requestRow.notes, publicNote: body.publicNote});
    const trackingNumber = normalizeTrackingNumber(createTrackingNumber());
    const shipmentId = crypto.randomUUID(); const historyId = crypto.randomUUID(); const now = new Date().toISOString(); const actor = data.staff;
    if (source === 'guest') {
      const results = await db.batch([
        db.prepare(`INSERT INTO shipments(id,tracking_number,sender_name,sender_email,sender_phone,receiver_name,receiver_email,receiver_phone,origin_address,origin_public,destination_address,destination_public,item_description,public_item_summary,current_status,estimated_delivery_date,internal_notes,version,created_at,updated_at,last_status_event_id)
          SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,'Registered',?,?,1,?,?,? FROM guest_delivery_requests
          WHERE id=? AND status='Accepted' AND version=?`)
          .bind(shipmentId,trackingNumber,values.senderName,values.senderEmail,values.senderPhone,values.receiverName,values.receiverEmail,values.receiverPhone,values.originAddress,values.originPublic,values.destinationAddress,values.destinationPublic,values.itemDescription,values.publicItemSummary,values.estimatedDeliveryDate,values.internalNotes,now,now,historyId,params.id,body.expectedVersion),
        db.prepare(`UPDATE guest_delivery_requests SET status = 'Converted', shipment_id = ?, version = version + 1, updated_at = ?
          WHERE id = ? AND status = 'Accepted' AND version = ?`)
          .bind(shipmentId, now, params.id, body.expectedVersion),
        db.prepare(`INSERT INTO shipment_status_history(id,shipment_id,status,public_location,public_note,internal_note,occurred_at,created_at,created_by_subject,created_by_email)
          SELECT ?,id,'Registered',?,?,'',?,?,?,? FROM shipments WHERE id=?`)
          .bind(historyId,values.originPublic,values.publicNote,now,now,actor.subject,actor.email,shipmentId),
        db.prepare(`INSERT INTO administrative_audit_records(id,actor_subject,actor_email,actor_staff_id,actor_role,action,resource_type,resource_id,request_id,details_json,created_at)
          SELECT ?,?,?,?,?, 'guest.delivery_request_converted','shipment',id,?,?,? FROM shipments WHERE id=?`)
          .bind(crypto.randomUUID(),actor.subject,actor.email,actor.id,actor.role,request.headers.get('CF-Ray'),JSON.stringify({trackingNumber,requestId:params.id}),now,shipmentId),
        db.prepare(`INSERT INTO guest_delivery_request_history(id,request_id,from_status,to_status,actor_type,staff_id,created_at)
          SELECT ?,id,'Accepted','Converted','staff',?,? FROM guest_delivery_requests
          WHERE id=? AND status='Converted' AND shipment_id=?`)
          .bind(crypto.randomUUID(),actor.id,now,params.id,shipmentId),
      ]);
      if (Number(results[0]?.meta?.changes || 0) !== 1 || Number(results[1]?.meta?.changes || 0) !== 1) {
        return json(409, {ok: false, message: 'The request changed. Refresh before converting it.'});
      }
      return json(201, {ok: true, source: 'guest', shipment: {trackingNumber, currentStatus: 'Registered', version: 1}});
    }
    const results = await db.batch([
      db.prepare(`INSERT INTO shipments(id,tracking_number,sender_name,sender_email,sender_phone,receiver_name,receiver_email,receiver_phone,origin_address,origin_public,destination_address,destination_public,item_description,public_item_summary,current_status,estimated_delivery_date,internal_notes,version,created_at,updated_at,last_status_event_id)
        SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,'Registered',?,?,1,?,?,? WHERE EXISTS(SELECT 1 FROM customer_delivery_requests WHERE id=? AND status='Accepted' AND version=?)`)
        .bind(shipmentId,trackingNumber,values.senderName,values.senderEmail,values.senderPhone,values.receiverName,values.receiverEmail,values.receiverPhone,values.originAddress,values.originPublic,values.destinationAddress,values.destinationPublic,values.itemDescription,values.publicItemSummary,values.estimatedDeliveryDate,values.internalNotes,now,now,historyId,params.id,body.expectedVersion),
      db.prepare(`UPDATE customer_delivery_requests SET status = 'Converted', shipment_id = ?, version = version + 1, updated_at = ? WHERE id = ? AND status = 'Accepted' AND version = ?`).bind(shipmentId, now, params.id, body.expectedVersion),
      db.prepare(`INSERT INTO shipment_status_history(id,shipment_id,status,public_location,public_note,internal_note,occurred_at,created_at,created_by_subject,created_by_email) SELECT ?,id,'Registered',?,?,'',?,?,?,? FROM shipments WHERE id=?`)
        .bind(historyId,values.originPublic,values.publicNote,now,now,actor.subject,actor.email,shipmentId),
      db.prepare(`INSERT INTO administrative_audit_records(id,actor_subject,actor_email,actor_staff_id,actor_role,action,resource_type,resource_id,request_id,details_json,created_at) SELECT ?,?,?,?,?, 'customer.delivery_request_converted','shipment',id,?,?,? FROM shipments WHERE id=?`)
        .bind(crypto.randomUUID(),actor.subject,actor.email,actor.id,actor.role,request.headers.get('CF-Ray'),JSON.stringify({trackingNumber,requestId:params.id}),now,shipmentId),
      db.prepare(`INSERT INTO customer_request_shipments(request_id,shipment_id,created_by_staff_id,created_at) SELECT ?,id,?,? FROM shipments WHERE id=?`).bind(params.id,actor.id,now,shipmentId),
      db.prepare(`INSERT INTO customer_shipment_links(id,user_id,shipment_id,relationship,linked_by,verified_at) SELECT ?,user_id,?,'requester','customer_request',? FROM customer_delivery_requests WHERE id=? AND status='Converted' AND shipment_id=?`)
        .bind(crypto.randomUUID(),shipmentId,now,params.id,shipmentId),
      db.prepare(`INSERT INTO customer_delivery_request_history(id,request_id,from_status,to_status,actor_type,staff_id,created_at) SELECT ?,id,'Accepted','Converted','staff',?,? FROM customer_delivery_requests WHERE id=? AND status='Converted' AND shipment_id=?`)
        .bind(crypto.randomUUID(),actor.id,now,params.id,shipmentId),
      db.prepare(`INSERT INTO customer_audit_records(id,user_id,action,resource_type,resource_id,created_at) SELECT ?,user_id,'customer.delivery_request_converted','shipment',?,? FROM customer_delivery_requests WHERE id=? AND status='Converted' AND shipment_id=?`)
        .bind(crypto.randomUUID(),shipmentId,now,params.id,shipmentId),
    ]);
    if (Number(results[0]?.meta?.changes || 0) !== 1 || Number(results[1]?.meta?.changes || 0) !== 1) return json(409, {ok: false, message: 'The request changed. Refresh before converting it.'});
    const notice = sendCustomerNotice(env, request.url, {
      to: requestRow.sender_email,
      subject: `Shipment ${trackingNumber} created`,
      title: 'Your delivery request is now a shipment',
      message: `Your accepted request has been registered as shipment ${trackingNumber}. Tracking status updates will be available in your customer account.`,
      actionLabel: 'View your customer dashboard',
      actionPath: '/customer/',
    });
    if (typeof context.waitUntil === 'function') context.waitUntil(notice);
    else await notice;
    return json(201, {ok: true, shipment: {trackingNumber, currentStatus: 'Registered', version: 1}});
  } catch (caught) { return responseForError(caught, 'Convert customer request'); }
}
