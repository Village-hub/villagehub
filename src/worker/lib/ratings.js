// Only numeric aggregates leave the database for directory cards.
export function ratingLink(average, count, listingId) {
  const target = listingId ? '/listings/' + listingId : '';
  if (!count) return `<a class="rating unrated" href="${target}#reviews">No reviews yet</a>`;
  const score = average.toFixed(1);
  return `<a class="rating" href="${target}#reviews"><span aria-hidden="true" class="rating-stars" style="--fill:${Math.round(score * 20)}%">★★★★★</span>
    <span>${score} out of 5 · ${count} ${count === 1 ? 'review' : 'reviews'}</span></a>`;
}
