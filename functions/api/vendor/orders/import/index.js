import {json, methodNotAllowed, readJson, responseForError} from '../../../../_lib/http.js';
import {createVendorOrder, parseCsv, validateVendorOrderInput} from '../../../../_lib/vendor-orders.js';

function rowInput(row) {
  return {
    vendorOrderReference: row.vendororderreference, customerName: row.customername, customerPhone: row.customerphone,
    customerWhatsapp: row.customerwhatsapp, deliveryState: row.deliverystate, deliveryCity: row.deliverycity,
    deliveryAddress: row.deliveryaddress, deliveryLandmark: row.deliverylandmark, deliveryInstructions: row.deliveryinstructions,
    pickupAddress: row.pickupaddress, requestedDeliveryDate: row.requesteddeliverydate, paymentMethod: row.paymentmethod,
    prepaidAmountKobo: Number(row.prepaidamountkobo || 0), idempotencyKey: String(row.idempotencykey || '').trim() || `csv:${row.rowNumber}`,
    items: [{productName: row.productname, description: row.productdescription, quantity: Number(row.quantity), productPriceKobo: Number(row.productpricekobo)}],
  };
}

export async function onRequestPost({request, env, data}) {
  try {
    const body = await readJson(request, 1_100_000); const rows = parseCsv(body.csv); const importKey = String(body.importKey || '').trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{2,119}$/.test(importKey)) return json(422, {ok:false, message:'Provide a unique import key before confirming the import.'});
    const preview = []; const seen = new Set();
    for (const row of rows) { const input = rowInput(row); const errors = []; try { validateVendorOrderInput(input); } catch (caught) { errors.push(caught.message); } if (seen.has(input.idempotencyKey)) errors.push('Duplicate idempotency key in this file.'); seen.add(input.idempotencyKey); preview.push({rowNumber:row.rowNumber, idempotencyKey:input.idempotencyKey, input, errors, valid:errors.length===0}); }
    const invalid = preview.filter(row => !row.valid); if (invalid.length) return json(422, {ok:false, message:'Resolve the row errors before importing.', rows:preview, validRows:preview.length-invalid.length, errorRows:invalid.length});
    if (body.confirm !== true) return json(409, {ok:false, message:'Explicit import confirmation is required.', rows:preview.map(row => ({rowNumber:row.rowNumber,idempotencyKey:row.idempotencyKey,valid:true})), validRows:preview.length, errorRows:0});
    const claimed = await env.SHIPMENTS_DB.prepare('INSERT INTO vendor_import_batches(id,vendor_id,import_key,row_count,created_at) VALUES(?,?,?,?,?)').bind(crypto.randomUUID(), data.vendor.vendorId, importKey, preview.length, new Date().toISOString()).run();
    if (Number(claimed?.meta?.changes || 0) !== 1) return json(409, {ok:false, message:'This import has already been processed.'});
    const results = []; for (const row of preview) results.push(await createVendorOrder(env.SHIPMENTS_DB, data.vendor, row.input));
    return json(201, {ok:true, importKey, imported:results.filter(result => result.created).length, duplicates:results.filter(result => !result.created).length, total:results.length});
  } catch (caught) { if (String(caught?.message || '').toLowerCase().includes('unique')) return json(409, {ok:false, message:'This import has already been processed.'}); return responseForError(caught, 'Import vendor CSV'); }
}

export function onRequest() { return methodNotAllowed('POST'); }
