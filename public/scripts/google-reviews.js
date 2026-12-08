(() => {
  'use strict';

  const root = document.querySelector('#google-reviews');
  if (!root) return;
  const style = document.createElement('style');
  style.textContent = '.motion-mini.reviews-card{height:auto;min-height:173px;width:52%;bottom:-5px;right:-18px;padding:22px 18px 16px;border:8px solid #fff;background:linear-gradient(145deg,#101114,#172238 72%,#007bff);color:#fff;overflow:hidden}.reviews-legacy-media{display:none!important}.reviews-card .motion-mini-label{position:static;display:flex;justify-content:space-between;gap:10px;margin:0 0 10px;background:transparent;color:#fff;padding:0;font-size:10px;letter-spacing:.08em}.reviews-verified{color:#ffea00;white-space:nowrap}.reviews-card h2{margin:0 0 10px;font-size:clamp(18px,2.2vw,26px);line-height:1.05;max-width:13ch}.reviews-card .reviews-deck{min-height:64px}.review-slide{display:grid;gap:5px}.review-slide-fallback p{margin:0;color:rgba(255,255,255,.9);font-size:13px;line-height:1.35}.review-slide-fallback small{color:rgba(255,255,255,.65)}.reviews-stars{color:#ffea00;letter-spacing:.08em;font-size:13px}.reviews-controls{display:flex;gap:5px;margin-top:7px}.reviews-controls button,.reviews-card a{min-height:36px;border-radius:999px}.reviews-controls button{width:36px;border:1px solid rgba(255,255,255,.35);background:rgba(0,0,0,.25);color:#fff}.reviews-card .reviews-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}.reviews-card .reviews-actions a{display:inline-flex;align-items:center;padding:0 11px;text-decoration:none;background:#fff;color:#101114;font-size:11px;font-weight:750}.reviews-card .reviews-actions a[data-reviews-write]{background:#ffea00}.reviews-card .reviews-actions a.is-disabled{opacity:.56;pointer-events:none}@media(max-width:700px){.motion-mini.reviews-card{position:relative;inset:auto;width:100%;min-height:210px;border-width:5px;padding:18px 14px}.reviews-card h2{font-size:21px}.reviews-card .reviews-actions a{min-height:40px}}@media(prefers-reduced-motion:reduce){.reviews-card *{transition:none!important;animation:none!important}}';
  document.head.append(style);
  root.style.setProperty('background', 'linear-gradient(145deg,#101114,#172238 72%,#007bff)', 'important');
  root.style.setProperty('color', '#fff', 'important');
  if (window.matchMedia?.('(max-width: 700px)').matches) {
    root.style.setProperty('position', 'absolute', 'important'); root.style.setProperty('left', '14px', 'important'); root.style.setProperty('right', 'auto', 'important'); root.style.setProperty('bottom', '0', 'important'); root.style.setProperty('width', 'calc(100vw - 28px)', 'important'); root.style.setProperty('min-height', '135px', 'important'); root.style.setProperty('z-index', '4', 'important'); root.style.setProperty('transform', 'none', 'important');
  }
  const config = window.WLLGoogleReviews || {};
  const profileUrl = config.profileUrl || 'https://maps.app.goo.gl/LWrSa688Eubwz62A6';
  const reviewUrl = typeof config.reviewUrl === 'string' ? config.reviewUrl : '';
  const reviews = Array.isArray(config.reviews) ? config.reviews.filter(item => item && item.text && item.reviewerName) : [];
  const deck = root.querySelector('[data-reviews-deck]');
  const profileLink = root.querySelector('[data-reviews-profile]');
  const writeLink = root.querySelector('[data-reviews-write]');
  const prev = root.querySelector('[data-review-prev]');
  const next = root.querySelector('[data-review-next]');
  if (profileLink) profileLink.href = profileUrl;
  if (writeLink && reviewUrl) {
    writeLink.href = reviewUrl;
    writeLink.removeAttribute('aria-disabled');
    writeLink.classList.remove('is-disabled');
  }

  const render = item => {
    const article = document.createElement('article');
    article.className = 'review-slide';
    const stars = document.createElement('span');
    stars.className = 'reviews-stars';
    stars.textContent = `${'★'.repeat(Math.max(1, Math.min(5, Number(item.rating) || 5)))}${'☆'.repeat(Math.max(0, 5 - (Number(item.rating) || 5)))}`;
    stars.setAttribute('aria-label', `${Number(item.rating) || 5} out of 5 stars`);
    const quote = document.createElement('blockquote');
    quote.textContent = item.text;
    const attribution = document.createElement('cite');
    attribution.textContent = `${item.reviewerName}${item.date ? ` · ${item.date}` : ''}`;
    article.append(stars, quote, attribution);
    return article;
  };

  if (!deck) return;
  if (!reviews.length) {
    const fallback = document.createElement('article');
    fallback.className = 'review-slide review-slide-fallback';
    fallback.innerHTML = '<span class="reviews-stars" aria-hidden="true">★★★★★</span><p>Genuine customer reviews will appear here once the approved Google Business Profile review feed is connected.</p><small>Read the verified profile for current feedback.</small>';
    deck.replaceChildren(fallback);
    prev?.setAttribute('disabled', 'disabled');
    next?.setAttribute('disabled', 'disabled');
    return;
  }

  let index = 0;
  let timer = 0;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const show = () => {
    deck.replaceChildren(render(reviews[index]));
    deck.querySelector('.review-slide')?.focus?.();
  };
  const stop = () => { if (timer) window.clearInterval(timer); timer = 0; };
  const start = () => { stop(); if (!reduced && reviews.length > 1) timer = window.setInterval(() => { index = (index + 1) % reviews.length; show(); }, 6500); };
  const move = delta => { index = (index + delta + reviews.length) % reviews.length; show(); start(); };
  prev?.addEventListener('click', () => move(-1));
  next?.addEventListener('click', () => move(1));
  root.addEventListener('mouseenter', stop);
  root.addEventListener('mouseleave', start);
  root.addEventListener('focusin', stop);
  root.addEventListener('focusout', event => { if (!root.contains(event.relatedTarget)) start(); });
  show();
  start();
})();
