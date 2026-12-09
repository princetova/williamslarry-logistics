import {json} from '../../_lib/http.js';

const PROFILE_URL = 'https://maps.app.goo.gl/LWrSa688Eubwz62A6';
const REVIEW_URL = 'https://share.google/KpqLn3S3cQ8ajtxHz';
const SNAPSHOT_DATE = '2026-12-09';
const MAX_REVIEWS = 50;

function safeUrl(value, fallback = '') {
  if (typeof value !== 'string' || !value.trim()) return fallback;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'https:' ? parsed.href : fallback;
  } catch {
    return fallback;
  }
}

function safeReview(item) {
  if (!item || typeof item !== 'object') return null;
  const text = typeof item.text === 'string' ? item.text.trim().slice(0, 1800) : '';
  const reviewerName = typeof item.reviewerName === 'string' ? item.reviewerName.trim().slice(0, 120) : '';
  const rating = Number(item.rating);
  if (!text || !reviewerName || !Number.isInteger(rating) || rating < 1 || rating > 5) return null;
  return {
    text,
    reviewerName,
    rating,
    date: typeof item.date === 'string' ? item.date.trim().slice(0, 80) : '',
    avatarUrl: safeUrl(item.avatarUrl),
    sourceUrl: safeUrl(item.sourceUrl),
    permissionConfirmed: item.permissionConfirmed === true,
  };
}

function readFeed(env) {
  if (typeof env.GOOGLE_REVIEWS_JSON !== 'string' || !env.GOOGLE_REVIEWS_JSON.trim()) return null;
  try {
    const parsed = JSON.parse(env.GOOGLE_REVIEWS_JSON);
    const items = Array.isArray(parsed) ? parsed : parsed?.reviews;
    if (!Array.isArray(items)) return null;
    return {
      rating: Number.isFinite(Number(parsed?.rating)) ? Number(parsed.rating) : null,
      reviewCount: Number.isInteger(Number(parsed?.reviewCount)) ? Number(parsed.reviewCount) : null,
      verifiedAt: typeof parsed?.verifiedAt === 'string' ? parsed.verifiedAt.slice(0, 40) : null,
      reviews: items.map(safeReview).filter(Boolean).slice(0, MAX_REVIEWS),
    };
  } catch {
    return null;
  }
}

export function onRequestGet({env = {}}) {
  const feed = readFeed(env);
  const reviews = feed?.reviews || [];
  return json(200, {
    ok: true,
    available: reviews.length > 0,
    source: feed ? 'approved-google-business-profile-feed' : null,
    profileUrl: safeUrl(env.GOOGLE_PROFILE_URL, PROFILE_URL),
    reviewUrl: safeUrl(env.GOOGLE_REVIEW_URL, REVIEW_URL),
    rating: feed?.rating ?? 4.9,
    reviewCount: feed?.reviewCount ?? 36,
    snapshotDate: feed?.verifiedAt ?? SNAPSHOT_DATE,
    verifiedAt: feed?.verifiedAt ?? SNAPSHOT_DATE,
    reviews,
  }, {'cache-control': 'no-store'});
}
