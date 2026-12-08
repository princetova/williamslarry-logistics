/*
 * WilliamsLarry Logistics — WhatsApp follow-up AFTER the enquiry email is accepted.
 * Browser-global helper intentionally decoupled from the existing enquiry backend.
 * Include before scripts/site.js. Never call on failed submissions.
 */
(function (global) {
  'use strict';

  const BUSINESS_WHATSAPP_DIGITS = '2349038704667'; // Owner: 09038704667, NOT the test customer
  const VALID_REFERENCE = /^WL-[A-F0-9]{10}$/;

  function clean(value, maxLength) {
    return String(value == null ? '' : value)
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLength);
  }

  function field(formData, name, maxLength) {
    if (!formData || typeof formData.get !== 'function') return '';
    return clean(formData.get(name), maxLength);
  }

  function firstField(formData, names, maxLength) {
    for (const name of names) {
      const value = field(formData, name, maxLength);
      if (value) return value;
    }
    return '';
  }

  function add(lines, label, value) {
    if (value) lines.push(`${label}: ${value}`);
  }

  function buildWhatsAppUrl({ reference, formData, source = 'quote', submittedAt } = {}) {
    if (!VALID_REFERENCE.test(String(reference || ''))) {
      throw new TypeError('A verified WilliamsLarry enquiry reference is required.');
    }

    const typeLabel = source === 'contact' ? 'contact enquiry' : 'delivery enquiry';
    const lines = [
      'Hello WilliamsLarry Logistics,',
      `I submitted this ${typeLabel} on the website and would like the team to review it.`,
      '',
      'REQUEST INFORMATION',
    ];
    add(lines, 'Enquiry reference', reference);
    add(lines, 'Submitted (UTC)', clean(submittedAt, 40));
    add(lines, 'Requested service', field(formData, 'service', 80));
    add(lines, 'Preferred collection date', firstField(formData, ['preferred_collection_date', 'collection_date'], 40));
    add(lines, 'Preferred delivery date', firstField(formData, ['preferred_delivery_date', 'delivery_date'], 40));

    lines.push('', 'SENDER INFORMATION');
    add(lines, 'Full name', field(formData, 'sender', 90));
    add(lines, 'Phone', field(formData, 'sender_phone', 24));
    add(lines, 'WhatsApp', firstField(formData, ['sender_whatsapp', 'sender_whatsapp_number'], 24));
    add(lines, 'Email', field(formData, 'sender_email', 254));
    add(lines, 'Pickup address', field(formData, 'pickup', 200));
    add(lines, 'State', firstField(formData, ['sender_state', 'pickup_state'], 80));
    add(lines, 'City', firstField(formData, ['sender_city', 'pickup_city'], 80));
    add(lines, 'Landmark / collection instructions', firstField(formData, ['sender_landmark', 'pickup_landmark'], 250));

    lines.push('', 'RECEIVER INFORMATION');
    add(lines, 'Full name', field(formData, 'receiver', 90));
    add(lines, 'Phone', field(formData, 'receiver_phone', 24));
    add(lines, 'WhatsApp', firstField(formData, ['receiver_whatsapp', 'receiver_whatsapp_number'], 24));
    add(lines, 'Email', field(formData, 'receiver_email', 254));
    add(lines, 'Delivery address', field(formData, 'destination', 200));
    add(lines, 'State', firstField(formData, ['receiver_state', 'destination_state'], 80));
    add(lines, 'City', firstField(formData, ['receiver_city', 'destination_city'], 80));
    add(lines, 'Landmark / delivery instructions', firstField(formData, ['receiver_landmark', 'destination_landmark'], 250));

    lines.push('', 'PARCEL INFORMATION');
    add(lines, 'Item description / quantity', field(formData, 'items', 700));
    add(lines, 'Weight', field(formData, 'weight', 60));
    add(lines, 'Dimensions', field(formData, 'dimensions', 100));
    add(lines, 'Handling requirements', firstField(formData, ['handling_requirements', 'handling'], 250));
    add(lines, 'Additional services', field(formData, 'additional_services', 250));

    lines.push('', 'ADDITIONAL INFORMATION');
    add(lines, 'Requested delivery speed', firstField(formData, ['delivery_speed', 'requested_delivery_speed'], 80));
    add(lines, 'Special instructions / comments', firstField(formData, ['notes', 'comments'], 500));
    lines.push('', 'Please confirm receipt and advise on availability, timing and pricing. I will review the message and tap Send in WhatsApp.');

    return `https://wa.me/${BUSINESS_WHATSAPP_DIGITS}?text=${encodeURIComponent(lines.join('\n'))}`;
  }

  function cancelPending(result, browserWindow = global) {
    if (!result || typeof result.querySelector !== 'function') return false;
    let cancelled = false;
    if (result.__wllWhatsAppTimer != null && typeof browserWindow.clearTimeout === 'function') {
      browserWindow.clearTimeout(result.__wllWhatsAppTimer);
      result.__wllWhatsAppTimer = null;
      cancelled = true;
    }
    const link = result.querySelector('.wll-wa-followup-link');
    if (link) link.hidden = true;
    return cancelled;
  }

  function onEmailAccepted({ payload, formData, source, result, browserWindow = global } = {}) {
    // Must be invoked by the EXISTING successful POST /api/enquiry path only.
    // Provider accepted email != confirmed inbox delivery; don't claim otherwise.
    if (!payload || payload.ok !== true || payload.channels?.email !== 'accepted' ||
        !VALID_REFERENCE.test(String(payload.reference || ''))) return false;
    if (!result || typeof result.appendChild !== 'function') return false;

    const url = buildWhatsAppUrl({reference: payload.reference, formData, source, submittedAt: payload.submittedAt});
    const doc = result.ownerDocument || browserWindow.document;
    cancelPending(result, browserWindow);
    let link = result.querySelector('.wll-wa-followup-link');
    if (!link) {
      link = doc.createElement('a');
      link.className = 'wll-wa-followup-link';
      link.textContent = 'Continue on WhatsApp';
      link.setAttribute('aria-label', 'Continue your confirmed website enquiry on WhatsApp');
      result.appendChild(link);
    }
    link.href = url;
    link.target = '_self'; // same-tab navigation avoids popup blocking after asynchronous fetch
    link.hidden = false;

    const message = result.querySelector('p');
    if (message) {
      message.textContent = `Enquiry accepted for email delivery. Reference: ${payload.reference}. Your submitted delivery details will be included in WhatsApp; please review the draft and tap Send there.`;
    }

    // A small visible confirmation interval; direct same-tab navigation is not a popup.
    // Clear any previous timer to avoid duplicate redirects on repeated submits.
    result.__wllWhatsAppTimer = browserWindow.setTimeout(function () {
      result.__wllWhatsAppTimer = null;
      if (!link.isConnected) return;
      browserWindow.location.assign(url);
    }, 900);
    return true;
  }

  global.WLLWhatsAppFollowup = Object.freeze({
    buildWhatsAppUrl,
    cancelPending,
    onEmailAccepted,
    businessWhatsAppDigits: BUSINESS_WHATSAPP_DIGITS
  });
})(typeof window !== 'undefined' ? window : globalThis);
