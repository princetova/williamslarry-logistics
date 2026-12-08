(() => {
  'use strict';

  const root = document.querySelector('#google-reviews');
  if (!root) return;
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
