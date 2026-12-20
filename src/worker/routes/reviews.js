import { reviewPage, reviewViewer, writeReview, removeReview, reportReview, reviewQueue, moderateReview, publicListing } from '../lib/db.js';
import { canModerateVillage, isSiteOwner } from '../lib/roles.js';
import { governanceEvent, GOVERNANCE_ACTIONS } from '../lib/governance.js';
import { escapeHtml as esc } from '../lib/html.js';
import { formatUkDate } from '../lib/dates.js';
import { htmlPage, redirect, invalidForm, missingPage } from './village-shared.js';

const positive = value => /^[1-9]\d*$/.test(value) && Number.isSafeInteger(+value) ? +value : 0;
const styles = { headMeta: '<link rel="stylesheet" href="/village.css">' };
const decisions = { hide: 'Hide review', restore: 'Restore review', dismiss: 'Keep published' };

async function reviewModerator(env, email, villageId) {
  return !!email && (await canModerateVillage(env, email, villageId) || await isSiteOwner(env, email));
}

function actionForm(listing, row, action, label, queue = false) {
  return `<form method="post" action="/listings/${listing}/reviews">
    <input type="hidden" name="id" value="${row.id}">
    <input type="hidden" name="revision" value="${row.revision}">
    ${queue ? '<input type="hidden" name="queue" value="1">' : ''}
    <button name="action" value="${action}">${label}</button></form>`;
}

function editor(listing, row) {
  return `<form class="review-editor" method="post" action="/listings/${listing}/reviews">
    <h3>${row.id ? 'Edit your review' : 'Write a review'}</h3>
    <p>Your name below, rating and review will be public. You can use a nickname. Leave out contact details.</p>
    ${row.id ? `<input type="hidden" name="id" value="${row.id}"><input type="hidden" name="revision" value="${row.revision}">` : ''}
    <label>Public display name<input name="name" required maxlength="40" value="${esc(row.display_name || '')}"></label>
    <fieldset><legend>Your rating</legend>
      ${['Poor', 'Fair', 'Good', 'Very good', 'Excellent'].map((word, i) => `<label>
        <input required type="radio" name="rating" value="${i+1}"${row.rating === i+1 ? ' checked' : ''}>
        <span><span class="stars" aria-hidden="true">${'★'.repeat(i+1)}</span>
        ${i+1} ${i ? 'stars' : 'star'} · ${word}</span></label>`).join('')}
    </fieldset>
    <label>Your review (up to 600 characters)<textarea name="body" required rows="4" maxlength="600">${esc(row.body || '')}</textarea></label>
    <button name="action" value="save">${row.id ? 'Update review' : 'Publish review'}</button>
  </form>`;
}

function card(row, actions) {
  return `<article class="review"><h3>${esc(row.display_name)}</h3>
    <span class="stars" aria-hidden="true">${'★'.repeat(row.rating)}${'☆'.repeat(5-row.rating)}</span>
    ${row.rating} out of 5 · ${esc(formatUkDate(row.updated_at))}
    <p>${esc(row.body)}</p>${actions}</article>`;
}

export async function listingReviews(env, village, id, email, url) {
  const page = Math.min(positive(url.searchParams.get('reviews')) || 1, 100000);
  const offset = (page-1)*5;
  const [rows, viewer] = await Promise.all([
    reviewPage(env, id, offset), reviewViewer(env, email, village.id, id),
  ]);
  const moderator = viewer?.moderator;
  const { total, average } = rows[0];
  const link = n => `/listings/${id}?reviews=${n}#reviews`;
  const summary = total ? `<span class="stars" aria-hidden="true">★</span> ${average.toFixed(1)} out of 5 · ${total} ${total === 1 ? 'review' : 'reviews'}` : 'No reviews yet';
  const form = viewer?.hidden ? '<p>Your review has been hidden by a moderator.</p>' :
    viewer?.joined ? editor(id, viewer) : viewer
      ? `<p><a href="/#residency">Join ${esc(village.name)}</a> to write a review.</p>`
      : '<p><a href="/manage">Sign in</a> and join this village to review this page. Sign in to report a review.</p>';
  const list = rows.filter(r => r.id).map(r => {
    const report = viewer && r.id !== viewer.id ? actionForm(id, r, 'report', 'Report review') : '';
    return card(r, report + (moderator ? actionForm(id, r, 'hide', decisions.hide) : ''));
  }).join('');
  return {
    summary: `<p><a href="#reviews">${summary}</a></p>`,
    section: `<section class="card" id="reviews"><h2>Resident reviews (${total})</h2>
      ${url.searchParams.get('reported') === '1' ? '<p role="status">Review reported to village moderators.</p>' : ''}
      ${moderator ? '<a href="/reviews">Moderate reviews</a>' : ''}
      ${list}
      ${page > 1 ? `<a href="${link(page-1)}">Newer reviews</a> · <a href="${link(1)}">Latest reviews</a>` : ''}
      ${offset+5 < total ? `<a href="${link(page+1)}">Older reviews</a>` : ''}
      ${form}
      ${viewer?.id ? `<details><summary>Remove your review</summary>${actionForm(id, viewer, 'remove', 'Confirm removal')}</details>` : ''}
    </section>`,
  };
}

const forbidden = () => htmlPage('Reviews', '<h1>Access unavailable</h1><p>You do not have permission to do this.</p>', { status: 403 });

export async function moderationPage(env, village, email, url) {
  if (!await reviewModerator(env, email, village.id)) return forbidden();
  const hidden = url.searchParams.get('hidden') === '1';
  const rows = await reviewQueue(env, village.id, Number(hidden), positive(url.searchParams.get('after')));
  return htmlPage('Moderate reviews', `<h1>${esc(village.name)} · Moderate reviews</h1>
    <nav class="manage-nav"><a href="/reviews">Reported</a><a href="/reviews?hidden=1">Hidden</a></nav>
    <h2>${hidden ? 'Hidden' : 'Reported'} reviews</h2>
    ${rows.slice(0,20).map(r => `<section class="card"><a href="/listings/${r.listing_id}#reviews">${esc(r.title)}</a>
      ${card(r, (hidden ? ['restore'] : ['dismiss', 'hide']).map(a => actionForm(r.listing_id, r, a, decisions[a], true)).join(''))}</section>`).join('') || '<p>No reviews here.</p>'}
    ${rows.length > 20 ? `<a href="/reviews?hidden=${Number(hidden)}&amp;after=${rows[19].id}">Next reviews</a>` : ''}`, styles);
}

export async function reviewAction(request, env, village, listingId, email) {
  if (!email) return forbidden();
  if (!await publicListing(env, village.id, listingId)) return missingPage('Listing');
  let fields;
  try { fields = await request.formData(); } catch { return invalidForm(); }
  const action = fields.get('action');
  const id = positive(fields.get('id'));
  const revision = positive(fields.get('revision'));
  if ((action !== 'save' || fields.has('id')) && !(id && revision)) return invalidForm();
  const path = '/listings/' + listingId;
  let destination = path + '#reviews';
  let result;
  if (action === 'save') {
    const viewer = await reviewViewer(env, email, village.id, listingId);
    if (!viewer?.joined || viewer.hidden || (id && viewer.id !== id)) return forbidden();
    const name = String(fields.get('name') || '').trim();
    const body = String(fields.get('body') || '').trim();
    const rating = positive(fields.get('rating'));
    if (!name || name.length > 40 || !body || body.length > 600 || !rating || rating > 5 || /[@\x00]/.test(name+body)) {
      return htmlPage('Check your review', `<h1>Check your review</h1><p role="alert">Enter a public name, choose 1 to 5 stars and write a short review. Leave out email addresses and @ signs.</p>
        ${editor(listingId, { id, revision, display_name: name, body, rating })}`, { ...styles, status: 400 });
    }
    if (id && viewer.revision === revision && viewer.display_name === name && viewer.body === body && viewer.rating === rating) {
      return redirect(destination);
    }
    result = await writeReview(env, village.id, listingId, email, { id, revision, name, body, rating });
  } else if (action === 'remove') {
    result = await removeReview(env, village.id, listingId, email, id, revision);
  } else if (action === 'report') {
    result = await reportReview(env, village.id, listingId, email, id, revision);
    destination = path + '?reported=1#reviews';
  } else if (Object.hasOwn(decisions, action)) {
    if (!await reviewModerator(env, email, village.id)) return forbidden();
    const audit = governanceEvent(env, email, GOVERNANCE_ACTIONS.reviewModerated,
      { villageSlug: village.slug, targetType: 'review', targetId: id, detail: action });
    result = await moderateReview(env, village, listingId, id, revision, action, audit);
    if (fields.has('queue')) destination = action === 'restore' ? '/reviews?hidden=1' : '/reviews';
  } else return invalidForm();
  if (!result.meta.changes) return htmlPage('Review unavailable', `<h1>Review unavailable</h1>
    <p>This review may have changed. <a href="${path}#reviews">Reload reviews</a></p>`, { status: 409 });
  return redirect(destination);
}
