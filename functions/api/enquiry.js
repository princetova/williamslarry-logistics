import {createGuestRequest, hasGuestRequestTable, recordGuestNotificationResult} from '../_lib/guest-requests.js';

/**
 * WilliamsLarry Logistics — Cloudflare Pages enquiry endpoint.
 * URL: POST /api/enquiry
 * Secrets and KV binding live in Cloudflare (never in public HTML/JS).
 * No customer enquiry is marked successful unless a messaging provider accepts it.
 */

const MAX_BODY_BYTES = 16_000;
const FIELD_LIMITS = Object.freeze({
  sender: 90, sender_email: 254, sender_phone: 24, pickup: 200, receiver: 90,
  receiver_email: 254, receiver_phone: 24, destination: 200, items: 700,
  service: 80, notes: 500, source: 20,
  sender_whatsapp: 24, sender_state: 80, sender_city: 80, sender_landmark: 250,
  receiver_whatsapp: 24, receiver_state: 80, receiver_city: 80, receiver_landmark: 250,
  preferred_collection_date: 40, preferred_delivery_date: 40, weight: 60, dimensions: 100,
  handling_requirements: 250, additional_services: 250, delivery_speed: 80, comments: 500,
});
const VALID_SERVICES = new Set([
  '', 'Payment on Delivery / E-commerce', 'Haulage of large goods',
  'Waybill services / Regional routes', 'Warehousing',
  'Waybill pickup and delivery', 'Nationwide house relocation',
  'Express delivery (availability to confirm)',
  'Same-day delivery (availability to confirm)',
  'Economy delivery (availability to confirm)',
  // Current client-approved service catalogue; legacy entries above support stale forms.
  'Relocation Services', 'Premium Relocation', 'Economy Relocation', 'Residential & Office Moving',
  'Pickup & Delivery', 'Economy Delivery', 'Express Delivery', 'Same-Day Delivery', 'Scheduled Delivery',
  'Handling & Assistance', 'Loading & Offloading', 'Indoor Placement', 'Furniture Arrangement', 'Moving Assistance',
  'Packaging & Preparation', 'Packing Assistance', 'Protective Packaging', 'Wrapping & Shipment Preparation',
  'Special Logistics', 'Bulk Delivery', 'Business Logistics', 'E-commerce Delivery', 'Dedicated Transport',
  'Other / Not sure',
]);
const REQUIRED = ['sender','sender_phone','pickup','receiver','receiver_phone','destination','items'];
const encoder = new TextEncoder();

function json(status, value, extraHeaders = {}) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      'content-type':'application/json; charset=utf-8',
      'cache-control':'no-store',
      'x-content-type-options':'nosniff',
      ...extraHeaders,
    },
  });
}
function error(status, message, extraHeaders) {
  return json(status, {ok:false, message}, extraHeaders);
}
function cleanFields(data) {
  if (!data || Array.isArray(data) || typeof data !== 'object') throw new Error('Invalid form submission.');
  const fields = {};
  for (const [name, max] of Object.entries(FIELD_LIMITS)) {
    let value = data[name] ?? '';
    if (typeof value !== 'string') throw new Error('Please check the form information and try again.');
    value = value.trim().replace(/\r\n?/g, '\n');
    if ([...value].length > max) throw new Error('Some fields are too long. Please shorten the details.');
    if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value)) throw new Error('Your message contains unsupported characters.');
    fields[name] = value;
  }
  if (REQUIRED.some(name => !fields[name])) throw new Error('Please complete every required field.');
  for (const name of ['sender_phone', 'receiver_phone']) {
    const value = fields[name];
    const digits = value.replace(/\D/g, '');
    if (!/^\+?[\d\s()-]+$/.test(value) || digits.length < 7 || digits.length > 15) {
      throw new Error('Enter a valid sender and receiver phone number.');
    }
  }
  for (const name of ['sender_email', 'receiver_email']) {
    if (fields[name] && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields[name])) throw new Error('Enter a valid email address.');
  }
  if (!VALID_SERVICES.has(fields.service) || !['quote','contact'].includes(fields.source)) {
    throw new Error('Please choose a valid service and try again.');
  }
  return fields;
}

// Shared with the authenticated customer request API so invalid data is
// rejected before a request row is created or the email provider is called.
export function validateEnquiryPayload(data) {
  return cleanFields(data);
}

function summarize(value, limit) {
  const compact = (value || '').replace(/\s+/g, ' ').trim();
  return [...compact].length > limit ? [...compact].slice(0, limit - 3).join('') + '...' : compact;
}
function emailBody(fields, ref, submittedAt = new Date().toISOString()) {
  const add = (lines, label, value) => { if (value) lines.push(`${label}: ${value}`); };
  const lines = [
    'New WilliamsLarry Logistics website enquiry',
    '',
    'REQUEST INFORMATION',
    `Enquiry reference: ${ref}`,
    `Submitted (UTC): ${submittedAt}`,
    `Form: ${fields.source}`,
  ];
  add(lines, 'Requested service', fields.service || 'Not selected');
  add(lines, 'Preferred collection date', fields.preferred_collection_date);
  add(lines, 'Preferred delivery date', fields.preferred_delivery_date);
  lines.push('', 'SENDER INFORMATION');
  add(lines, 'Full name', fields.sender);
  add(lines, 'Phone', fields.sender_phone);
  add(lines, 'WhatsApp', fields.sender_whatsapp);
  add(lines, 'Email', fields.sender_email);
  add(lines, 'Pickup address', fields.pickup);
  add(lines, 'State', fields.sender_state);
  add(lines, 'City', fields.sender_city);
  add(lines, 'Landmark / collection instructions', fields.sender_landmark);
  lines.push('', 'RECEIVER INFORMATION');
  add(lines, 'Full name', fields.receiver);
  add(lines, 'Phone', fields.receiver_phone);
  add(lines, 'WhatsApp', fields.receiver_whatsapp);
  add(lines, 'Email', fields.receiver_email);
  add(lines, 'Delivery address', fields.destination);
  add(lines, 'State', fields.receiver_state);
  add(lines, 'City', fields.receiver_city);
  add(lines, 'Landmark / delivery instructions', fields.receiver_landmark);
  lines.push('', 'PARCEL INFORMATION');
  add(lines, 'Item description / quantity', fields.items);
  add(lines, 'Weight', fields.weight);
  add(lines, 'Dimensions', fields.dimensions);
  add(lines, 'Handling requirements', fields.handling_requirements);
  add(lines, 'Additional services', fields.additional_services);
  lines.push('', 'ADDITIONAL INFORMATION');
  add(lines, 'Requested delivery speed', fields.delivery_speed);
  add(lines, 'Special instructions / comments', fields.notes || fields.comments);
  lines.push('', 'Please confirm coverage, availability and pricing before accepting any delivery.');
  return lines.join('\n');
}
// Log only allowlisted error categories; provider messages can contain private data.
function emailFailureCategory(body) {
  const msg = typeof body?.message === 'string' ? body.message : '';
  const name = typeof body?.name === 'string' ? body.name : '';
  if (/api.?key|authorization header|bearer|access token/i.test(msg) || ['missing_api_key','restricted_api_key','suspended_api_key','invalid_permission'].includes(name)) return 'api_key_or_permission';
  if (/domain.*(?:verif|not found)|verif.*domain/i.test(msg)) return 'sending_domain';
  if (/(?:\bfrom\b|sender|sending address)/i.test(msg)) return 'sender_address';
  if (/(?:\bto\b|recipient|reply.to)/i.test(msg)) return 'recipient_or_address';
  if (/subject|html|text|body|missing|required|payload/i.test(msg)) return 'request_fields';
  if (name === 'validation_error') return 'other_validation_error';
  if (['daily_quota_exceeded','monthly_quota_exceeded','rate_limit_exceeded'].includes(name)) return 'quota_or_rate_limit';
  return 'unclassified_provider_response';
}
async function sendEmail(env, fields, ref, submittedAt) {
  if (String(env.EMAIL_ENABLED ?? 'true').toLowerCase() === 'false' ||
      !env.RESEND_API_KEY || !env.EMAIL_TO || !env.EMAIL_FROM) return 'not_configured';
  // Dashboard inputs may contain pasted line breaks or trailing spaces.
  const apiKey = String(env.RESEND_API_KEY).trim();
  const from = String(env.EMAIL_FROM).trim().replace(/[\t\r\n]+/g, ' ');
  const to = String(env.EMAIL_TO).trim();
  if (!/^re_[A-Za-z0-9_-]+$/.test(apiKey)) {
    console.error('WilliamsLarry email configuration: malformed API key (expected raw re_ token)');
    return 'failed';
  }
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'content-type':'application/json',
        'authorization':`Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        from, to: [to],
        subject: `New delivery enquiry [${ref}] | WilliamsLarry Logistics`,
        text: emailBody(fields, ref, submittedAt),
      }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body.id) {
      console.error('WilliamsLarry email provider returned status', response.status, emailFailureCategory(body));
      return 'failed';
    }
    return 'accepted';
  } catch {
    console.error('WilliamsLarry email transport unavailable');
    return 'failed';
  }
}
async function sendWhatsApp(env, fields, ref) {
  const token = env.WHATSAPP_ACCESS_TOKEN;
  const phoneId = env.WHATSAPP_PHONE_NUMBER_ID;
  const to = env.WHATSAPP_ALERT_TO || '2349038704667';
  const template = env.WHATSAPP_TEMPLATE_NAME || 'wll_new_enquiry';
  const language = env.WHATSAPP_TEMPLATE_LANGUAGE || 'en';
  const version = env.WHATSAPP_GRAPH_VERSION || 'v27.0';
  if (!token || !phoneId) return 'not_configured';
  if (!/^\d{8,20}$/.test(phoneId) || !/^[1-9]\d{7,14}$/.test(to) ||
      !/^v\d{2}\.\d{1,2}$/.test(version) || !/^[a-z0-9_]{1,80}$/.test(template) ||
      !/^[a-z]{2}(?:_[A-Z]{2})?$/.test(language)) return 'failed';
  const vals = [
    ref, summarize(fields.service || 'Not selected', 60),
    summarize(`${fields.sender} (${fields.sender_phone})`, 115),
    summarize(fields.pickup, 130),
    summarize(`${fields.receiver} (${fields.receiver_phone})`, 115),
    summarize(fields.destination, 130),
    summarize(fields.items, 170), summarize(fields.notes || 'None', 110),
  ];
  try {
    const response = await fetch(`https://graph.facebook.com/${version}/${phoneId}/messages`, {
      method:'POST', headers: {
        'content-type':'application/json',
        'authorization':`Bearer ${token}`,
      }, body:JSON.stringify({
        messaging_product:'whatsapp', recipient_type:'individual', to, type:'template',
        template: {
          name:template, language:{code:language},
          components:[{type:'body', parameters: vals.map(text => ({type:'text',text}))}],
        },
      }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body.messages?.[0]?.id) {
      console.error('WilliamsLarry WhatsApp provider returned status', response.status);
      return 'failed';
    }
    return 'accepted';
  } catch {
    console.error('WilliamsLarry WhatsApp transport unavailable');
    return 'failed';
  }
}
function resultMessage(channels) {
  if (channels.email === 'accepted' && channels.whatsapp === 'accepted') {
    return 'Your enquiry was accepted for email and WhatsApp notification. Our team will follow up.';
  }
  if (channels.email === 'accepted') {
    return 'Your enquiry was accepted for email notification. WhatsApp notification is not yet confirmed. Contact us directly if urgent.';
  }
  if (channels.whatsapp === 'accepted') {
    return 'Your enquiry was accepted for WhatsApp notification. Email notification is not yet confirmed. Contact us directly if urgent.';
  }
  return 'Your enquiry could not be submitted. Please contact us directly via WhatsApp or phone.';
}
async function digest(input) {
  const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(input));
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Cloudflare Pages Functions entry point, POST only. */
export async function onRequestPost({request, env, customerRequest = false}) {
  if (!env.ENQUIRY_KV) return error(503, 'Enquiries are temporarily unavailable. Please contact us on WhatsApp.');

  // Same-origin form only. Not a replacement for additional bot controls.
  const siteOrigin = new URL(request.url).origin;
  const origin = request.headers.get('Origin');
  if (origin && origin !== siteOrigin) return error(403, 'Form origin not permitted.');
  if (request.headers.get('sec-fetch-site') === 'cross-site') return error(403, 'Cross-site submissions are not allowed.');
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    return error(415, 'Please submit your enquiry using the website.');
  }
  if (Number(request.headers.get('content-length')) > MAX_BODY_BYTES) {
    return error(413, 'Your enquiry is too long. Please shorten the details.');
  }

  let raw;
  try {
    raw = await request.text();
    if (encoder.encode(raw).length > MAX_BODY_BYTES) return error(413, 'Your enquiry is too long. Please shorten the details.');
  } catch { return error(400, 'Your request could not be read.'); }
  let data;
  try { data = JSON.parse(raw); } catch { return error(400, 'Your request could not be read.'); }
  // A browser/password manager can autofill a legacy honeypot. Never report
  // success for a discarded request. Accept both guard names during rollout.
  if ([data?.company_website, data?.wll_guard_7f].some(value =>
    value != null && (typeof value !== 'string' || value.trim() !== ''))) {
    console.warn('WilliamsLarry enquiry blocked by form guard');
    return error(422, 'Your enquiry could not be submitted. Please refresh the page and enter the details again. If this continues, contact us directly on WhatsApp.');
  }

  let fields;
  try { fields = cleanFields(data); }
  catch (e) { return error(422, e instanceof Error ? e.message : 'Invalid form submission.'); }

  // Basic abuse controls: best-effort KV quotas, and three-minute deduplication.
  // KV is eventually consistent, so this is NOT a strict distributed lock.
  const clientIP = request.headers.get('CF-Connecting-IP') || 'unknown';
  const ipHash = await digest(`${env.RATE_LIMIT_PEPPER || 'wll-public'}:${clientIP}`);
  const quotaKey = `quota:${ipHash}:${Math.floor(Date.now() / 600_000)}`;
  const fingerprint = await digest(`${ipHash}:${JSON.stringify(fields)}`);
  const dedupKey = `dedupe:${fingerprint}`;
  try {
    const [existing, quota] = await Promise.all([
      env.ENQUIRY_KV.get(dedupKey, 'json'),
      env.ENQUIRY_KV.get(quotaKey),
    ]);
    if (existing) return json(200, {
      ok:true, message:'This enquiry was already submitted recently. Please check with our team before resending.',
      reference:existing.reference,channels:existing.channels,submittedAt:existing.submittedAt || null,
    });
    if (Number(quota || 0) >= 5) return error(429, 'Too many enquiries. Please try later or contact us on WhatsApp.');
    await env.ENQUIRY_KV.put(quotaKey, String(Number(quota || 0) + 1), {expirationTtl: 1200});
  } catch {
    console.error('WilliamsLarry KV unavailable');
    return error(503, 'Enquiries are temporarily unavailable. Please contact us on WhatsApp.');
  }

  if (!env.RESEND_API_KEY && !env.WHATSAPP_ACCESS_TOKEN) {
    return error(503, 'Automatic notifications are not active yet. Please contact us directly on WhatsApp.');
  }

  const reference = `WL-${crypto.randomUUID().replace(/-/g,'').slice(0,10).toUpperCase()}`;
  const submittedAt = new Date().toISOString();
  let durableRequest = null;
  if (env.SHIPMENTS_DB && !customerRequest && await hasGuestRequestTable(env.SHIPMENTS_DB)) {
    try {
      durableRequest = await createGuestRequest(env.SHIPMENTS_DB, fields, reference, fingerprint);
      if (!durableRequest.created) {
        return json(200, {
          ok: true,
          message: 'This enquiry was already submitted. Please check with our team before resending.',
          reference: durableRequest.request.requestReference,
          channels: durableRequest.request.channels,
          submittedAt: durableRequest.request.createdAt || submittedAt,
        });
      }
    } catch {
      console.error('WilliamsLarry guest enquiry persistence unavailable');
      return error(503, 'Enquiries are temporarily unavailable. Please contact us on WhatsApp.');
    }
  }
  const [email, whatsapp] = await Promise.all([
    sendEmail(env,fields,reference,submittedAt), sendWhatsApp(env,fields,reference),
  ]);
  const channels = {email,whatsapp};
  if (durableRequest?.request?.id) {
    try {
      await recordGuestNotificationResult(env.SHIPMENTS_DB, durableRequest.request.id, channels);
    } catch {
      // Provider acceptance remains authoritative for the customer response;
      // the failed ledger update is safe to reconcile from the admin queue.
      console.error('WilliamsLarry guest enquiry status persistence unavailable');
    }
  }
  if (email !== 'accepted' && whatsapp !== 'accepted') {
    return error(email === 'not_configured' && whatsapp === 'not_configured' ? 503 : 502, resultMessage(channels));
  }
  try {
    await env.ENQUIRY_KV.put(dedupKey, JSON.stringify({reference,channels,submittedAt}), {expirationTtl:180});
  } catch {
    // Provider acceptance has occurred; do NOT tell users to resend due to a KV write issue.
    console.error('WilliamsLarry post-send dedupe persistence unavailable');
  }
  return json(200, {ok:true,reference,channels,submittedAt,message:resultMessage(channels)});
}

export function onRequest() {
  return error(405, 'This endpoint accepts form submissions only.', {'allow':'POST'});
}
