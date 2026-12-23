import { useEffect, useState } from 'react';
import { reviews } from '../data';
import { GoogleG, RatingStars } from './ReviewCard';

// Short, punchy opening lines from real Google reviews: short enough to sit on one line
// under the hero buttons without crowding them.
const firstSentence = (t: string) => t.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? t;
const QUOTES = reviews.reviews
  .map((r) => ({ id: r.id, name: r.name, quote: firstSentence(r.text).trim().replace(/[.!]+$/, (m) => (m.includes('!') ? '!' : '')) }))
  .filter((r) => r.quote.length >= 24 && r.quote.length <= 72)
  .slice(0, 12);
const INTERVAL_MS = 6800;

/** Social proof under the hero buttons: the live Google rating, then one real quote at a time. */
export function HeroProof() {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (QUOTES.length < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => {
      if (!document.hidden) setI((n) => (n + 1) % QUOTES.length);
    }, INTERVAL_MS);
    return () => window.clearInterval(id);
  }, []);
  const q = QUOTES[i];

  return (
    <a
      className="hero-proof"
      href={reviews.profileUrl}
      target="_blank"
      rel="noopener"
      aria-label={`Rated ${reviews.rating} out of 5 from ${reviews.count} Google reviews`}
    >
      <span className="hero-proof__score">
        <GoogleG size={16} />
        <b>{reviews.rating.toFixed(1)}</b>
        <RatingStars rating={reviews.rating} />
        <span className="hero-proof__count">{reviews.count} Google reviews</span>
      </span>
      {q ? (
        <span className="hero-proof__quote" aria-hidden="true">
          <span key={q.id} className="hero-proof__quote-text">
            “{q.quote}” <span className="hero-proof__name">{q.name}</span>
          </span>
        </span>
      ) : null}
    </a>
  );
}
