/**
 * Shared auth, access, and HTML rendering helpers for village routes.
 */
import { eventOrganisers, ownedOrganisers } from '../lib/db.js';
export { getSessionEmail } from '../lib/auth.js';
import { isVillageOwner } from '../lib/roles.js';
import { layout, escapeHtml } from '../lib/html.js';
import { formatUkDateTime as formatEventWhen } from '../lib/dates.js';
export { formatEventWhen };

export async function publisherAccess(env, villageId, email) {
  if (!email) return null;
  const owner = await isVillageOwner(env, email, villageId);
  const choices = owner ? await eventOrganisers(env, villageId) : await ownedOrganisers(env, villageId, email);
  return owner || choices.length ? { email, owner, choices } : null;
}

export function canPublishAs(access, id) {
  return Boolean(access && (id === null ? access.owner : access.choices.some(l => l.id === id)));
}

export function organiserSelect(choices, selected, empty) {
  return `<label for="organiser">Organiser</label>
    <select class="organiser" id="organiser" name="listing_id">${empty ? `<option value="">${empty}</option>` : ''}
    ${choices.map(l => `<option value="${l.id}"${l.id === selected ? ' selected' : ''}>${escapeHtml(l.title)}</option>`).join('')}
    </select>`;
}

export function claimLink(listing) {
  return listing.owner_user_id ? '' : `<p class="muted">Unclaimed · <a href="/manage?claim=${listing.id}">Claim this listing</a></p>`;
}

// Build social metadata only from public content and a server-selected permalink.
export function publicMeta(url, env, path, title, description) {
  const href = escapeHtml(url.origin + env.previewPrefix + path);
  const image = escapeHtml(url.origin + '/img/og-villagehub.png');
  const name = escapeHtml(title + ' · Village Hub');
  const text = escapeHtml(Array.from(description.replace(/\s+/g, ' ').trim()).slice(0, 180).join(''));
  return `<link rel="canonical" href="${href}">
    <meta name="description" content="${text}">
    <meta property="og:type" content="website">
    <meta property="og:site_name" content="Village Hub">
    <meta property="og:title" content="${name}">
    <meta property="og:description" content="${text}">
    <meta property="og:url" content="${href}">
    <meta property="og:image" content="${image}">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:image" content="${image}">
    <meta name="twitter:title" content="${name}">
    <meta name="twitter:description" content="${text}">`;
}

export function recentPanel(village, env, item = '') {
  return `<details hidden class="wrap" data-recent="${village.id}" data-prefix="${escapeHtml(env.previewPrefix || '')}" data-item="${escapeHtml(item)}">
    <summary>Recently viewed</summary>
    <p>Remember up to five listings and events in this village in this tab. Opening this list checks which pages are still public.</p>
    <button type="button" data-switch>Turn on</button>
    <button type="button" data-clear hidden>Clear</button>
    <p role="status"></p><ul></ul>
  </details>`;
}

export function shareLink(path, label, text = label + ' link') {
  return `<span class="share-actions"><a data-share href="${path}">${escapeHtml(text)}</a></span>`;
}

export function activityCards(items, village, feedQuery = '') {
  return items.map(p => {
    const publisher = p.publisher || village.name;
    const event = Boolean(p.starts_at);
    const path = (event ? '/events/' : '/posts/') + p.id;
    const fromFeed = !event && Boolean(feedQuery);
    const postHref = path + escapeHtml(feedQuery);
    const shortened = fromFeed && p.body.length > 480;
    const text = shortened ? Array.from(p.body).slice(0, 460).join('').trimEnd() + '…' : p.body;
    return `<article class="activity"${fromFeed ? ` id="feed-post-${p.id}" tabindex="-1"` : ''}>
      <header class="byline">
        <span class="publisher-icon" aria-hidden="true">${escapeHtml(Array.from(publisher)[0].toUpperCase())}</span>
        <div><strong>${p.publisher
          ? `<a href="/listings/${p.listing_id}">${escapeHtml(publisher)}</a>`
          : escapeHtml(publisher)}</strong>
          ${p.featured ? '<span class="pinned">📌 Pinned</span>' : ''}
          <div class="post-date">${event ? 'Event posted' : 'Update'} · ${event ? formatEventWhen(p.created_at) : `<a href="${postHref}">${formatEventWhen(p.created_at)}</a>`}</div>
        </div>
        ${shareLink(path, event ? 'Event' : 'Post')}
      </header>
      ${event ? `<div class="event-preview">
        <strong><a href="${path}">${escapeHtml(p.body)}</a></strong>
        <div>${formatEventWhen(p.starts_at)}</div>
        ${p.location ? `<div>${escapeHtml(p.location)}</div>` : ''}
      </div>` : `<p class="post-text">${escapeHtml(text)}</p>`}
      ${shortened ? `<a href="${postHref}">Read full update</a>` : ''}
    </article>`;
  }).join('');
}

/** PR-4: shared page shell wrapper. headMeta/feedHref pass through to layout() (SEO/OG + RSS discovery). */
export function htmlPage(title, body, { headMeta = '', feedHref = '', status = 200 } = {}) {
  return new Response(layout({ title, body, headMeta, feedHref }), { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

export function invalidForm() {
  return htmlPage('Invalid form', '<h1>Invalid form</h1><p>Return to the form and submit it again.</p>', { status: 400 });
}

export function missingPage(kind) {
  const title = kind + ' not found';
  return htmlPage(title, `<h1>${title}</h1>
    <p>This page may have moved or been removed. Check the address or try one of these links.</p>
    <p><a class="back-link" href="/#directory">Find a business or group</a> · <a class="back-link" href="/#village-feed">Village news</a></p>
    <p><a href="/">Village home</a> · <a href="/events">Events calendar</a></p>`, { status: 404 });
}

export function redirect(path) {
  return new Response(null, { status: 302, headers: { Location: path } });
}
