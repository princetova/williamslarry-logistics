/*
 * WilliamsLarry Logistics — shared website interactions.
 * Features: mobile navigation, quote dialog, contact submission, reveal motion.
 * API endpoint: /api/enquiry (Cloudflare Pages Function).
 * All behavior preserved from V2.4.
 */
(() => {
  'use strict';
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  // Keep public search metadata consistent without exposing portal routes.
  const publicPath = window.location.pathname.replace(/\/+$/, '') || '/';
  const publicUrl = `https://williamslarrylogistics.com${publicPath === '/' ? '/' : publicPath}`;
  const pageTitle = document.title;
  const pageDescription = $('meta[name="description"]')?.content || 'WilliamsLarry Logistics — connecting businesses and delivering success in Nigeria.';
  const socialImage = $('meta[property="og:image"]')?.content || 'https://williamslarrylogistics.com/assets/company/rider-on-bike.webp';
  const addMeta = (attribute, key, content) => {
    if (!content || document.head.querySelector(`meta[${attribute}="${key}"]`)) return;
    const meta = document.createElement('meta'); meta.setAttribute(attribute, key); meta.content = content; document.head.append(meta);
  };
  addMeta('name', 'robots', 'index,follow');
  addMeta('name', 'twitter:card', 'summary_large_image');
  addMeta('name', 'twitter:title', pageTitle);
  addMeta('name', 'twitter:description', pageDescription);
  addMeta('name', 'twitter:image', socialImage);
  addMeta('property', 'og:url', publicUrl);
  addMeta('property', 'og:site_name', 'WilliamsLarry Logistics');
  const schema = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'Organization', '@id': 'https://williamslarrylogistics.com/#organization', name: 'WilliamsLarry Logistics', url: 'https://williamslarrylogistics.com/', logo: 'https://williamslarrylogistics.com/assets/logo-mark.png', areaServed: 'Nigeria', sameAs: ['https://www.instagram.com/williamslarry_logistics/', 'https://www.tiktok.com/@williamslarrylogistics'], contactPoint: [{ '@type': 'ContactPoint', telephone: '+2349038704667', contactType: 'customer service' }, { '@type': 'ContactPoint', telephone: '+2349117056556', contactType: 'customer service' }] },
    { '@type': 'LocalBusiness', '@id': 'https://williamslarrylogistics.com/#local-business', name: 'WilliamsLarry Logistics', image: 'https://williamslarrylogistics.com/assets/logo-mark.png', url: 'https://williamslarrylogistics.com/', telephone: '+2349038704667', email: 'info@williamslarrylogistics.com', hasMap: 'https://maps.app.goo.gl/LWrSa688Eubwz62A6', address: { '@type': 'PostalAddress', streetAddress: 'No. 2A Aba Road, opposite Post Office', addressLocality: 'Umuahia', addressRegion: 'Abia State', addressCountry: 'NG' }, areaServed: 'Nigeria', openingHoursSpecification: [{ '@type': 'OpeningHoursSpecification', dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], opens: '08:00', closes: '18:00' }], parentOrganization: { '@id': 'https://williamslarrylogistics.com/#organization' } },
    { '@type': publicPath === '/' ? 'WebSite' : 'WebPage', '@id': `${publicUrl}#page`, name: pageTitle, description: pageDescription, url: publicUrl, isPartOf: { '@id': 'https://williamslarrylogistics.com/#website' } },
  ] };
  if (publicPath !== '/') schema['@graph'].push({ '@type': 'WebSite', '@id': 'https://williamslarrylogistics.com/#website', name: 'WilliamsLarry Logistics', url: 'https://williamslarrylogistics.com/', publisher: { '@id': 'https://williamslarrylogistics.com/#organization' } });
  if (publicPath === '/services.html') schema['@graph'].push({ '@type': 'ItemList', name: 'WilliamsLarry Logistics services', itemListElement: [
    ['Relocation Services', '/relocation-services'], ['Pickup & Delivery', '/pickup-and-delivery'], ['Handling & Assistance', '/handling-and-assistance'], ['Packaging & Preparation', '/packaging-and-preparation'], ['Special Logistics', '/special-logistics'],
  ].map(([name, url], index) => ({ '@type': 'ListItem', position: index + 1, name, url: `https://williamslarrylogistics.com${url}` })) });
  const schemaScript = document.createElement('script'); schemaScript.type = 'application/ld+json'; schemaScript.textContent = JSON.stringify(schema); document.head.append(schemaScript);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const menu = $('#main-nav');
  const menuButton = $('#menu-toggle');
  const dialog = $('#quote-dialog');
  const quoteForm = $('#quote-form');
  const portalSelector = document.createElement('div');
  portalSelector.className = 'portal-selector';
  const portalScrim = document.createElement('div');
  portalScrim.className = 'portal-scrim';
  portalScrim.hidden = true;
  document.body.append(portalScrim);
  const portalToggle = document.createElement('button');
  portalToggle.type = 'button';
  portalToggle.className = 'nav-link portal-toggle';
  portalToggle.textContent = 'LOGIN';
  portalToggle.setAttribute('aria-label', 'Login, choose a portal');
  portalToggle.setAttribute('aria-expanded', 'false');
  portalToggle.setAttribute('aria-controls', 'portal-options');
  const portalChevron = document.createElement('span');
  portalChevron.className = 'portal-chevron';
  portalChevron.setAttribute('aria-hidden', 'true');
  portalChevron.textContent = '⌄';
  portalToggle.append(portalChevron);
  const portalPanel = document.createElement('div');
  portalPanel.className = 'portal-popover';
  portalPanel.id = 'portal-options';
  portalPanel.hidden = true;
  portalPanel.setAttribute('role', 'region');
  portalPanel.setAttribute('aria-label', 'Choose a protected workspace');
  const portalLabel = document.createElement('span');
  portalLabel.className = 'portal-panel-label';
  portalLabel.textContent = 'PROTECTED WORKSPACES';
  portalPanel.append(portalLabel);
  const portalClose = document.createElement('button');
  portalClose.type = 'button';
  portalClose.className = 'portal-panel-close';
  portalClose.textContent = 'Close';
  portalClose.addEventListener('click', () => closePortal(true));
  portalPanel.append(portalClose);
  function addPortalOption(entry, before = null) {
    const link = document.createElement('a');
    link.className = `portal-option${entry.guest ? ' portal-guest-option' : ''}`;
    link.href = entry.href;
    const title = document.createElement('strong'); title.textContent = entry.title;
    const description = document.createElement('span'); description.textContent = entry.description;
    const direction = document.createElement('span'); direction.className = 'portal-option-direction';
    direction.setAttribute('aria-hidden', 'true'); direction.textContent = '↗';
    link.append(title, description, direction);
    portalPanel.insertBefore(link, before);
    return link;
  }
  const portalEntries = [
    {href: '/admin/', title: 'Admin Portal', description: 'Management and administration'},
    {href: '/staff/', title: 'Staff Portal', description: 'Delivery workers and field operations'},
    {href: '/track-shipment.html', title: 'Track without an account', description: 'Use a tracking number for public shipment updates', guest: true}
  ];
  for (const entry of portalEntries) addPortalOption(entry);
  // Reveal customer login only after the server confirms complete readiness.
  fetch('/api/customer-portal/status', {credentials: 'same-origin', headers: {accept: 'application/json'}})
    .then(response => response.ok ? response.json() : null)
    .then(status => {
      if (!status?.available) return;
      addPortalOption({href: '/customer/', title: 'Customer Portal', description: 'Your delivery requests and shipment updates'}, portalPanel.querySelector('.portal-guest-option'));
    })
    .catch(() => {});
  fetch('/api/vendor-portal/status', {credentials: 'same-origin', headers: {accept: 'application/json'}})
    .then(response => response.ok ? response.json() : null)
    .then(status => { if (status?.available) addPortalOption({href: '/vendor/', title: 'Vendor Portal', description: 'Submit and monitor approved fulfilment orders'}, portalPanel.querySelector('.portal-guest-option')); })
    .catch(() => {});
  fetch('/api/ceo/status', {credentials: 'same-origin', headers: {accept: 'application/json'}})
    .then(response => response.ok ? response.json() : null)
    .then(status => { if (status?.available) addPortalOption({href: '/ceo/', title: 'C.E.O. Command Centre', description: 'Company-wide executive oversight'}, portalPanel.querySelector('.portal-guest-option')); })
    .catch(() => {});
  portalSelector.append(portalToggle, portalPanel);
  menu.insertBefore(portalSelector, $('.nav-mobile-cta', menu));

  function closePortal(restoreFocus = false) {
    if (portalPanel.hidden) return;
    portalPanel.hidden = true;
    portalToggle.setAttribute('aria-expanded', 'false');
    portalSelector.classList.remove('is-open');
    portalScrim.hidden = true;
    portalPanel.classList.remove('is-sheet');
    portalPanel.setAttribute('role', 'region');
    portalPanel.removeAttribute('aria-modal');
    if (portalPanel.parentElement === document.body) portalSelector.append(portalPanel);
    if (restoreFocus) portalToggle.focus();
  }
  function openPortal() {
    portalPanel.hidden = false;
    portalToggle.setAttribute('aria-expanded', 'true');
    const isMobile = window.matchMedia('(max-width: 970px)').matches;
    portalSelector.classList.toggle('is-open', isMobile);
    portalPanel.setAttribute('role', isMobile ? 'dialog' : 'region');
    if (isMobile) {
      portalPanel.setAttribute('aria-modal', 'true');
      portalPanel.classList.add('is-sheet');
      portalScrim.hidden = false;
      document.body.append(portalPanel);
      portalPanel.querySelector('.portal-option')?.focus();
    }
  }

  const year = $('#year');
  if (year) year.textContent = String(new Date().getFullYear());
  const dateInput = $('#delivery-date');
  if (dateInput) {
    const now = new Date();
    const localToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    dateInput.min = localToday;
  }
  function closeMenu() {
    closePortal();
    menu.classList.remove('open');
    menuButton.setAttribute('aria-expanded', 'false');
    menuButton.setAttribute('aria-label', 'Open navigation');
  }
  menuButton.addEventListener('click', () => {
    const open = menu.classList.toggle('open');
    menuButton.setAttribute('aria-expanded', String(open));
    menuButton.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
  });
  menu.addEventListener('click', event => {
    if (event.target.closest('a')) closeMenu();
  });
  portalToggle.addEventListener('click', () => {
    if (portalPanel.hidden) openPortal();
    else closePortal();
  });
  portalToggle.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (portalPanel.hidden) openPortal();
      $('.portal-option', portalPanel).focus();
    }
  });
  portalPanel.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closePortal(true);
    } else if (event.key === 'Tab' && portalPanel.getAttribute('role') === 'dialog') {
      const items = [...portalPanel.querySelectorAll('a[href],button:not([disabled])')];
      const first = items[0]; const last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  });
  portalScrim.addEventListener('click', () => closePortal());
  document.addEventListener('click', event => {
    if (event.target === portalSelector && portalSelector.classList.contains('is-open')) closePortal();
    if (menu.classList.contains('open') && !event.target.closest('.site-header')) closeMenu();
    if (!portalSelector.contains(event.target)) closePortal();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      if (!portalPanel.hidden) closePortal(true);
      closeMenu();
    }
  });

  function openQuote() {
    closeMenu();
    $('#quote-result').hidden = true;
    if (!dialog.open) dialog.showModal();
  }
  $$('[data-open-quote]').forEach(button => button.addEventListener('click', () => {
    const service = button.dataset.service;
    if (service && quoteForm.elements.service) quoteForm.elements.service.value = service;
    openQuote();
  }));
  $('#quote-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });

  function formattedEnquiry(data) {
    const value = key => String(data.get(key) || '').trim();
    return `WILLIAMSLARRY LOGISTICS — DELIVERY ENQUIRY\n\n` +
      `SENDER\nName: ${value('sender')}\nPhone: ${value('sender_phone')}\nPickup address: ${value('pickup')}\n\n` +
      `RECEIVER\nName: ${value('receiver')}\nPhone: ${value('receiver_phone')}\nDrop-off address: ${value('destination')}\n\n` +
      `ITEM(S)\n${value('items')}` +
      (value('service') ? `\n\nSERVICE REQUESTED\n${value('service')}` : '') +
      (value('notes') ? `\n\nSPECIAL INSTRUCTIONS\n${value('notes')}` : '') +
      `\n\nPlease confirm service availability, delivery arrangements and pricing.`;
  }
  // Submit through our serverless Pages Function. Provider API keys stay on the server.
  // The copy-details UI remains a fallback when messaging is unavailable.
  async function sendEnquiry(form, source, resultSelector, textSelector) {
    if (!form.reportValidity()) return;
    const data = new FormData(form);
    const preparedText = formattedEnquiry(data);
    const result = $(resultSelector);
    const preview = $(textSelector);
    const copyButton = result.querySelector('button[type="button"]');
    const message = result.querySelector('p');
    const submitButton = form.querySelector('[type="submit"]');
    if (!result || !preview || !copyButton || !message || !submitButton) return;
    // Cancel a previous success timer before any new request. A rapid failed
    // resubmission must never be followed by an earlier WhatsApp redirect.
    try {
      window.WLLWhatsAppFollowup?.cancelPending?.(result);
    } catch {
      console.warn('Optional WhatsApp follow-up reset unavailable');
    }
    const initialHtml = submitButton.innerHTML;
    result.hidden = false;
    preview.textContent = preparedText;
    preview.hidden = true;
    copyButton.hidden = true;
    message.classList.remove('result-error');
    message.classList.add('result-success');
    message.textContent = 'Sending your enquiry securely…';
    submitButton.disabled = true;
    submitButton.textContent = 'SENDING ENQUIRY…';
    submitButton.setAttribute('aria-busy', 'true');
    try {
      // A file:// preview cannot run Pages Functions; tell the visitor the truth and keep a copy option.
      if (window.location.protocol === 'file:') {
        throw new Error('Automatic notifications require a deployed website with the Cloudflare API configured. Copy the details below for now.');
      }
      const body = Object.fromEntries(data.entries());
      body.source = source;
      const response = await fetch('/api/enquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body)
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload || payload.ok !== true) {
        throw new Error(payload?.message || 'Your enquiry could not be submitted. Please try again or contact us on WhatsApp.');
      }
      // Email is the authoritative notification channel. The retired paid
      // WhatsApp provider must never turn an email failure into false success.
      if (typeof payload.reference !== 'string' || !/^WL-[A-F0-9]{10}$/.test(payload.reference) ||
          payload.channels?.email !== 'accepted') {
        throw new Error('Notification delivery could not be confirmed. Please contact us directly or copy your enquiry details.');
      }
      message.textContent = `${payload.message || 'Your enquiry was accepted for notification delivery.'} Reference: ${payload.reference}`;
      if (payload.channels?.email === 'accepted') {
        try {
          window.WLLWhatsAppFollowup?.onEmailAccepted({payload, formData: data, source, result});
        } catch {
          // Email acceptance is already confirmed. Keep the enquiry successful
          // even if the optional customer-side WhatsApp handoff is unavailable.
          console.warn('Optional WhatsApp follow-up unavailable');
        }
      }
    } catch (error) {
      message.classList.remove('result-success');
      message.classList.add('result-error');
      message.textContent = error instanceof Error ? error.message : 'The enquiry could not be sent.';
      preview.hidden = false;
      copyButton.hidden = false;
    } finally {
      submitButton.disabled = false;
      submitButton.removeAttribute('aria-busy');
      submitButton.innerHTML = initialHtml;
      result.scrollIntoView({ block: 'nearest', behavior: reducedMotion.matches ? 'instant' : 'smooth' });
    }
  }

  quoteForm.addEventListener('submit', event => {
    event.preventDefault();
    sendEnquiry(quoteForm, 'quote', '#quote-result', '#quote-text');
  });

  async function copyText(text, button, defaultText) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const temporary = document.createElement('textarea');
        temporary.value = text;
        temporary.style.position = 'fixed';
        temporary.style.opacity = '0';
        document.body.appendChild(temporary);
        temporary.select();
        const didCopy = document.execCommand('copy');
        temporary.remove();
        if (!didCopy) throw new Error('Copy not supported');
      }
      button.textContent = '✓ COPIED TO CLIPBOARD';
      setTimeout(() => { button.textContent = defaultText; }, 2200);
    } catch {
      button.textContent = 'SELECT THE TEXT ABOVE TO COPY';
    }
  }
  const copyQuote = $('#copy-quote');
  copyQuote.addEventListener('click', () => copyText($('#quote-text').textContent, copyQuote, 'COPY DETAILS'));

  const contactForm = $('#contact-form');
  if (contactForm) {
    const requestedService = new URLSearchParams(window.location.search).get('service');
    const serviceField = contactForm.elements.service;
    if (requestedService && serviceField && [...serviceField.options].some(option => option.value === requestedService || option.textContent === requestedService)) serviceField.value = requestedService;
    contactForm.addEventListener('submit', event => {
      event.preventDefault();
      sendEnquiry(contactForm, 'contact', '#contact-result', '#contact-text');
    });
    const copyContact = $('#copy-contact');
    copyContact.addEventListener('click', () => copyText($('#contact-text').textContent, copyContact, 'COPY MESSAGE'));
  }

  const reveals = $$('.reveal');
  if ('IntersectionObserver' in window && !reducedMotion.matches) {
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    }, {threshold: .085, rootMargin: '0px 0px -16px 0px'});
    reveals.forEach(node => observer.observe(node));
  } else {
    reveals.forEach(node => node.classList.add('is-visible'));
  }
  const progress = $('#progress');
  let ticking = false;
  function updateProgress() {
    const total = document.documentElement.scrollHeight - window.innerHeight;
    progress.style.width = `${total > 0 ? (window.scrollY / total) * 100 : 0}%`;
    ticking = false;
  }
  window.addEventListener('scroll', () => {
    if (!ticking) { ticking = true; requestAnimationFrame(updateProgress); }
  }, {passive: true});
  updateProgress();

  // Respect reduced-motion preferences and avoid playing background media offscreen.
  const videos = $$('video[data-motion-video]');
  const mobileViewport = window.matchMedia('(max-width: 700px)');
  function updateVideoMotion() {
    const allowMotion = !reducedMotion.matches && !mobileViewport.matches;
    videos.forEach(video => {
      if (!allowMotion) video.pause();
      else video.play().catch(() => { /* poster remains visible if autoplay is blocked */ });
    });
  }
  updateVideoMotion();
  if (reducedMotion.addEventListener) reducedMotion.addEventListener('change', updateVideoMotion);
  if (mobileViewport.addEventListener) mobileViewport.addEventListener('change', updateVideoMotion);
  if ('IntersectionObserver' in window) {
    const mediaObserver = new IntersectionObserver(entries => entries.forEach(entry => {
      const video = entry.target;
      if (reducedMotion.matches || mobileViewport.matches || !entry.isIntersecting) video.pause();
      else video.play().catch(() => {});
    }), {threshold: .07});
    videos.forEach(video => mediaObserver.observe(video));
  }
})();
