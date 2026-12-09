(() => {
  'use strict';

  const root = document.querySelector('#google-reviews');
  if (!root) return;

  const fallbackProfileUrl = 'https://maps.app.goo.gl/LWrSa688Eubwz62A6';
  const fallbackReviewUrl = 'https://share.google/KpqLn3S3cQ8ajtxHz';
  const stage = root.querySelector('[data-reviews-stage]');
  const profileLink = root.querySelector('[data-reviews-profile]');
  const writeLink = root.querySelector('[data-reviews-write]');
  const ratingNode = root.querySelector('[data-reviews-rating]');
  const countNode = root.querySelector('[data-reviews-count]');
  const summaryStars = root.querySelector('[data-reviews-summary-stars]');
  const note = root.querySelector('[data-reviews-note]');
  const verified = root.querySelector('[data-reviews-verified]');
  const toggle = root.querySelector('[data-reviews-toggle]');
  if (!stage) return;

  const previewMotion = window.location.hostname === '127.0.0.1' && new URLSearchParams(window.location.search).get('motion') === 'on';
  const reduced = !previewMotion && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  const localConfig = window.WLLGoogleReviews && typeof window.WLLGoogleReviews === 'object'
    ? window.WLLGoogleReviews : {};
  let currentIndex = 0;
  let currentSlide = null;
  let timer = 0;
  let paused = reduced;
  let reviews = [];
  let reviewUrl = '';

  const safeExternalUrl = value => {
    try {
      const url = new URL(String(value || ''));
      return url.protocol === 'https:' ? url.href : '';
    } catch { return ''; }
  };

  const initials = name => String(name || '?').trim().split(/\s+/).slice(0, 2)
    .map(part => part[0]).join('').toUpperCase() || '?';

  const normalizeReview = (item, allowDraft = false) => {
    if (!item || typeof item !== 'object') return null;
    if (item.permissionConfirmed !== true && !(allowDraft && item.previewDraft === true)) return null;
    const reviewerName = String(item.reviewerName || item.name || '').trim();
    const rating = Number(item.rating);
    if (!reviewerName || !Number.isInteger(rating) || rating < 1 || rating > 5) return null;
    const text = typeof item.text === 'string' ? item.text.trim() : '';
    return {
      ...item,
      reviewerName,
      rating,
      text,
      date: item.dateLabel || item.date || '',
      attributionStatus: item.attributionStatus || '',
      sourceLabel: item.sourceLabel || '',
    };
  };

  const stars = rating => {
    const score = Math.max(1, Math.min(5, Number(rating) || 5));
    return `${'★'.repeat(score)}${'☆'.repeat(5 - score)}`;
  };

  const stop = () => { if (timer) window.clearInterval(timer); timer = 0; };
  const start = () => {
    stop();
    if (!paused && !reduced && reviews.length > 1) {
      timer = window.setInterval(() => transitionTo((currentIndex + 1) % reviews.length), 5000);
    }
  };

  const render = item => {
    const article = document.createElement('article');
    article.className = 'review-slide review-slide--incoming';
    article.tabIndex = -1;
    article.setAttribute('aria-label', `Review from ${item.reviewerName}`);

    const header = document.createElement('div');
    header.className = 'review-slide-header';
    const avatar = document.createElement('span');
    avatar.className = 'review-avatar';
    avatar.textContent = initials(item.reviewerName);
    const avatarUrl = safeExternalUrl(item.avatarUrl);
    if (avatarUrl) {
      const image = document.createElement('img');
      image.src = avatarUrl; image.alt = ''; image.loading = 'lazy';
      image.addEventListener('error', () => image.replaceWith(document.createTextNode(initials(item.reviewerName))), {once: true});
      avatar.replaceChildren(image);
    }
    const identity = document.createElement('div');
    identity.className = 'review-identity';
    const name = document.createElement('strong'); name.textContent = item.reviewerName;
    const date = document.createElement('small'); date.textContent = item.date || 'Verified Google review';
    identity.append(name, date);
    header.append(avatar, identity);

    const score = document.createElement('span');
    score.className = 'reviews-stars review-slide-stars';
    score.textContent = stars(item.rating);
    score.setAttribute('aria-label', `${item.rating} out of 5 stars`);
    const quote = document.createElement('blockquote');
    quote.textContent = item.text || 'No written comment supplied.';
    if (item.contentStatus === 'excerpt') {
      const excerpt = document.createElement('small'); excerpt.className = 'review-content-label'; excerpt.textContent = 'Excerpt from the supplied review';
      article.append(header, score, excerpt, quote);
    } else {
      article.append(header, score, quote);
    }
    if (item.attributionStatus === 'pending') {
      const attribution = document.createElement('small');
      attribution.className = 'review-content-label';
      attribution.textContent = 'Attribution pending verification';
      article.append(attribution);
    }
    const sourceUrl = safeExternalUrl(item.sourceUrl);
    if (sourceUrl) {
      const source = document.createElement('a');
      source.className = 'review-source-link'; source.href = sourceUrl; source.target = '_blank'; source.rel = 'noopener noreferrer';
      source.textContent = item.sourceLabel || (item.sourceUrl ? 'View original Google review ↗' : 'View Google Business Profile ↗');
      article.append(source);
    }
    return article;
  };

  const transitionTo = index => {
    if (!reviews.length || (index === currentIndex && currentSlide)) return;
    currentIndex = index;
    const incoming = render(reviews[index]);
    stage.append(incoming);
    const outgoing = currentSlide;
    window.requestAnimationFrame(() => {
      incoming.classList.add('review-slide--active');
      outgoing?.classList.add('review-slide--outgoing');
    });
    window.setTimeout(() => {
      outgoing?.remove();
      currentSlide = incoming;
    }, reduced ? 0 : 720);
  };

  const showFallback = () => {
    const fallback = document.createElement('article');
    fallback.className = 'review-slide review-slide-fallback review-slide--active';
    const starsNode = document.createElement('span'); starsNode.className = 'reviews-stars'; starsNode.textContent = '★★★★★';
    const message = document.createElement('p'); message.textContent = 'Testimonials are added here only with permission to republish.';
    const detail = document.createElement('small'); detail.textContent = 'Manually verified Google snapshot · 09 Dec 2026.';
    fallback.append(starsNode, message, detail); stage.replaceChildren(fallback); currentSlide = fallback;
  };

  const applyPayload = payload => {
    const config = payload && typeof payload === 'object' ? payload : {};
    const syntheticPreview = config.source === 'synthetic-local-preview';
    const draftPreview = config.source === 'draft-internal-preview';
    const profileUrl = safeExternalUrl(config.profileUrl || localConfig.profileUrl) || fallbackProfileUrl;
    reviewUrl = safeExternalUrl(config.reviewUrl || localConfig.reviewUrl) || fallbackReviewUrl;
    if (profileLink) profileLink.href = profileUrl;
    if (writeLink) {
      if (reviewUrl) {
        writeLink.href = reviewUrl; writeLink.target = '_blank'; writeLink.rel = 'noopener noreferrer';
        writeLink.classList.remove('is-disabled'); writeLink.removeAttribute('aria-disabled');
      } else {
        writeLink.classList.add('is-disabled'); writeLink.setAttribute('aria-disabled', 'true');
        writeLink.removeAttribute('href');
      }
    }
    const configuredReviews = Array.isArray(config.reviews) ? config.reviews : [];
    reviews = configuredReviews.map(item => normalizeReview(item, draftPreview)).filter(Boolean);
    const snapshotDate = config.snapshotDate || localConfig.snapshotDate || '2026-12-09';
    if (Number.isFinite(Number(config.rating))) {
      if (ratingNode) ratingNode.textContent = Number(config.rating).toFixed(1);
      if (summaryStars) summaryStars.textContent = stars(Math.round(Number(config.rating)));
    } else if (ratingNode) ratingNode.textContent = '—';
    if (Number.isInteger(Number(config.reviewCount))) {
      if (countNode) countNode.textContent = `${Number(config.reviewCount)} Google reviews · snapshot ${snapshotDate}`;
    } else if (countNode) countNode.textContent = reviews.length ? `${reviews.length} permissioned testimonials` : `Google snapshot · ${snapshotDate}`;
    if (verified) verified.textContent = syntheticPreview ? 'Synthetic preview' : (draftPreview ? 'Draft internal preview' : (reviews.length ? 'Permissioned testimonials' : 'Manual snapshot'));
    if (reviews.length) {
      if (note) {
        note.hidden = !syntheticPreview && !draftPreview;
        note.textContent = syntheticPreview
          ? 'Synthetic local preview — not production data.'
          : (draftPreview ? 'Internal draft preview — not production data. Publication permission and joined attribution verification are still pending.' : 'Testimonials are published with permission and retain their original Google links.');
      }
      currentIndex = -1; stage.replaceChildren(); currentSlide = null; transitionTo(0); start();
    } else {
      if (note) note.hidden = false;
      showFallback();
    }
  };

  const load = async () => {
    let payload = localConfig;
    const syntheticPreview = window.location.hostname === '127.0.0.1' && new URLSearchParams(window.location.search).get('reviewsPreview') === 'synthetic';
    if (syntheticPreview) {
      applyPayload({source: 'synthetic-local-preview', rating: 4.9, reviewCount: 36, reviews: [
        {reviewerName: 'Preview reviewer', rating: 5, text: 'Synthetic local preview of the approved Switch transition.', date: 'Preview only'},
        {reviewerName: 'Another preview', rating: 5, text: 'No production Google review data is used in this preview.', date: 'Preview only'},
      ]});
      return;
    }
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 5000);
      const response = await fetch('/api/public/google-reviews', {headers: {accept: 'application/json'}, signal: controller.signal, credentials: 'omit'});
      window.clearTimeout(timeout);
      if (response.ok) {
        const remote = await response.json();
        payload = {...localConfig, ...remote};
        if (!Array.isArray(remote.reviews) || remote.reviews.length === 0) payload.reviews = localConfig.reviews || [];
      }
    } catch { /* A missing feed must remain a truthful, usable fallback. */ }
    applyPayload(payload);
  };

  toggle?.addEventListener('click', () => {
    paused = !paused;
    toggle.setAttribute('aria-pressed', String(paused));
    toggle.setAttribute('aria-label', `${paused ? 'Resume' : 'Pause'} review rotation`);
    const label = toggle.querySelector('span'); if (label) label.textContent = paused ? 'Resume' : 'Pause';
    paused ? stop() : start();
  });
  root.addEventListener('mouseenter', stop);
  root.addEventListener('mouseleave', start);
  root.addEventListener('focusin', stop);
  root.addEventListener('focusout', event => { if (!root.contains(event.relatedTarget)) start(); });
  load();
})();
