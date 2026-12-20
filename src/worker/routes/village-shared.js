/**
 * Shared auth, access, and HTML rendering helpers for village subdomain routes.
 */
import { eventOrganisers, ownedOrganisers } from '../lib/db.js';
import { verifySession, parseCookies, SESSION_COOKIE } from '../lib/auth.js';
import { isVillageOwner } from '../lib/roles.js';
import { layout, escapeHtml } from '../lib/html.js';
import { formatUkDate, formatUkTime } from '../lib/dates.js';

export async function getSessionEmail(request, env) {
  const cookies = parseCookies(request.headers.get('cookie') || '');
  try {
    return await verifySession(env, cookies[SESSION_COOKIE]);
  } catch (err) {
    console.error('session_verification_failed:village');
    return null;
  }
}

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

export function shareLink(path, label) {
  return `<span class="share-actions"><a data-share href="${path}">${label} link</a></span>`;
}

export function activityCards(items, village) {
  return items.map(p => `
    <article class="activity">
      <div class="muted">${p.featured ? '📌 Pinned · ' : ''}${p.publisher
        ? `<a href="/listings/${p.listing_id}">${escapeHtml(p.publisher)}</a>`
        : escapeHtml(village.name)} · ${p.starts_at ? 'Event · ' : ''}${formatEventWhen(p.starts_at || p.created_at)}</div>
      ${p.starts_at ? `<p><strong><a href="/events/${p.id}">${escapeHtml(p.body)}</a></strong></p>`
        : `<p style="white-space:pre-wrap">${escapeHtml(p.body)}</p>`}
      ${shareLink((p.starts_at ? '/events/' : '/posts/') + p.id, p.starts_at ? 'Event' : 'Post')}
    </article>`).join('');
}

export function formatEventWhen(utc) {
  const d = formatUkDate(utc);
  const t = formatUkTime(utc);
  return d && t ? `${d}, ${t}` : d || t;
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
    <p>This page may have moved or been removed.</p>
    <p><a href="/">Village home</a> · <a href="/events">Events calendar</a></p>`, { status: 404 });
}

export function redirect(path) {
  return new Response(null, { status: 302, headers: { Location: path } });
}
