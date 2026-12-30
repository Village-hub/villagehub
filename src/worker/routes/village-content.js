/**
 * Village feed, RSS, listing submissions, group pages, and feed posting routes.
 */
import { facilities } from '../lib/listing-features.js';
import { categoryField, profileFields, parseProfile } from '../lib/profile.js';
import { notifyReviewers } from '../lib/review-mail.js';
import { getFirst, listingCategories, publishedNamesakes, suggestListing, publicPosts, publishPost, authorPosts, changeAuthorPost } from '../lib/db.js';
import { upsertUser, sha256Hex } from '../lib/auth.js';
import { villageTrail } from '../lib/navigation.js';
import { layout, escapeHtml, formProblem } from '../lib/html.js';
import { isHttpUrl } from '../lib/validate.js';
import { parseUtc } from '../lib/dates.js';
import { buildRssFeed, toRfc822 } from '../lib/rss.js';
import { clientIp, hitRateLimit, submitPerHour } from '../lib/rate-limit.js';
import {
  getSessionEmail,
  publisherAccess,
  canPublishAs,
  organiserSelect,
  activityCards,
  formatEventWhen,
  htmlPage,
  invalidForm,
  missingPage,
  redirect,
} from './village-shared.js';

export function feedSelection(url) {
  const size = 6;
  const type = url.searchParams.get('feed');
  const filter = ['posts', 'events'].includes(type) ? type : 'all';
  const raw = url.searchParams.get('page');
  const page = /^[1-9]\d{0,5}$/.test(raw) ? Number(raw) : 1;
  return { size, filter, page, offset: (page - 1) * size };
}

export function postFeedQuery({ filter, page }) {
  return '?feed=' + filter + (page > 1 ? '&page=' + page : '');
}

export function villageFeed(village, url, canPost, { size, filter, page }, rows, challenge = '') {
  function link(kind, number) {
    const params = new URLSearchParams();
    for (const key of ['q', 'kind', 'category', 'month', 'directoryPage']) {
      if (url.searchParams.has(key)) params.set(key, url.searchParams.get(key));
    }
    for (const [key] of facilities) {
      if (url.searchParams.has('facility', key)) params.append('facility', key);
    }
    if (url.searchParams.get('open') === '1') params.set('open', '1');
    params.set('feed', kind);
    if (number > 1) params.set('page', number);
    return '/?' + escapeHtml(params.toString()) + '#village-feed';
  }
  return `<section id="village-feed" tabindex="-1">
    ${challenge}
    <div class="news-heading"><h2>Village feed</h2>
      ${canPost ? '<a class="btn btn-green" href="/post">Write a post</a>' : ''}
    </div>
    <nav class="feed-links" aria-label="Filter village feed">
      ${['all', 'posts', 'events'].map(kind => `<a href="${link(kind, 1)}"${kind === filter ? ' aria-current="true"' : ''}>${kind[0].toUpperCase() + kind.slice(1)}</a>`).join('')}
    </nav>
    ${activityCards(rows.slice(0, size), village, postFeedQuery({ filter, page })) || `<p class="card">No updates here yet. <a href="/events">See upcoming events</a>.
      ${filter !== 'all' || page > 1 ? `<a href="${link('all', 1)}">Show all updates</a>` : '<a href="#directory">Explore local businesses and groups</a>'}</p>`}
    ${page > 1 || rows.length > size ? `<nav class="feed-links" aria-label="Village feed pages">
      ${page > 1 ? `<a href="${link(filter, page - 1)}">Newer updates</a>` : ''}
      <span>Page ${page}</span>
      ${rows.length > size ? `<a href="${link(filter, page + 1)}">Older updates</a>` : ''}
    </nav>` : ''}
  </section>`;
}

/** GET /feed - RSS 2.0 of recent feed posts for this village (reader subscription). */
export async function handleFeedRss(env, village, url) {
  const posts = await publicPosts(env, village.id, 30);
  const base = url.origin + (env.previewPrefix || '');
  const items = posts.map((p) => ({
    title: p.starts_at ? p.body : p.publisher || (p.featured ? '📌 Village post (pinned)' : 'Village post'),
    link: p.starts_at ? `${base}/events/${p.id}` : `${base}/posts/${p.id}`,
    guid: `${p.starts_at ? 'event' : 'post'}-${village.slug}-${p.id}`,
    pubDate: toRfc822(parseUtc(p.created_at)),
    description: p.starts_at ? formatEventWhen(p.starts_at) : p.body,
  }));

  const xml = buildRssFeed({
    title: `${village.name} - Village Hub feed`,
    link: base,
    description: `Recent posts from the ${village.name} village feed.`,
    items,
  });
  return new Response(xml, {
    headers: { 'Content-Type': 'application/rss+xml; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export async function handleListingSubmission(request, env, village, url) {
  if (request.method !== 'POST') return renderSubmitForm(village, url, await listingCategories(env, village.id));

  // PR-2 abuse hardening (PREPROD_PLAN Decision 4): per-IP hourly cap on anonymous /submit floods -
  // 'auto' villages publish instantly, so an unthrottled form is a free directory-spam vector. Only
  // enforced when the client IP is known; see lib/rate-limit.js for the bucket/window design.
  const ip = clientIp(request);
  if (ip) {
    const rl = await hitRateLimit(env, `submit:${ip}`, submitPerHour(env));
    if (!rl.allowed) {
      return new Response(
        layout({
          title: 'Too many suggestions',
          body: `<h1>Slow down</h1><div class="banner err">You've suggested too many listings from this address recently - please try again later.</div><p><a href="/submit">← Back to the form</a></p>`,
        }),
        { status: 429, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
      );
    }
  }

  // POST: create a listing. No auth required - the village's moderation_level decides whether it
  // publishes instantly ('auto') or waits in the owner's queue. Credit the signed-in
  // submitter independently of ownership, including suggestions left unclaimed.
  const formData = await request.formData().catch(() => null);
  if (!formData) return invalidForm();
  const categories = await listingCategories(env, village.id);
  const categoryId = formData.get('category_id') ? Number(formData.get('category_id')) : null;
  if (categoryId !== null && !categories.some(c => c.id === categoryId)) {
    return renderSubmitForm(village, url, categories, formData, 'Choose a category from this village.', [], 'category');
  }
  const title = String(formData.get('title') || '').trim().slice(0, 200);
  const description = String(formData.get('description') || '').trim().slice(0, 2000);
  const urlField = String(formData.get('url') || '').trim();
  if (urlField.length > 500) return renderSubmitForm(village, url, categories, formData, 'Website links must be 500 characters or fewer.', [], 'url');

  if (!title) return renderSubmitForm(village, url, categories, formData, 'Please enter a title.', [], 'title');
  // Fleet review 2026-12-11 (High): only absolute http(s) links are accepted - escapeHtml stops
  // attribute breakout but not javascript:/data: schemes inside <a href>. The scheme gate lives in
  // lib/validate.js; the village-page render re-checks stored rows as defence in depth.
  if (urlField && !isHttpUrl(urlField)) return renderSubmitForm(village, url, categories, formData, 'Website link must start with http:// or https://.', [], 'url');

  const kind = formData.get('kind') || 'business';
  if (!['business', 'group'].includes(kind)) return renderSubmitForm(village, url, categories, formData, 'Choose a business or group.', [], 'kind');
  const profile = parseProfile(formData);
  if (profile.error) return renderSubmitForm(village, url, categories, formData, profile.error);
  const matches = await publishedNamesakes(env, village.id, title);
  if (matches.length && formData.get('distinct') !== 'yes') {
    return renderSubmitForm(village, url, categories, formData, '', matches);
  }
  const instant = village.moderation_level === 'auto';
  const email = await getSessionEmail(request, env);
  const actor = email ? await upsertUser(env, email) : null;
  const ownerId = formData.get('unclaimed') === 'yes' ? null : actor;
  const key = actor ? await sha256Hex(JSON.stringify([
    kind, title.toLowerCase(), description, urlField, categoryId, profile.json,
  ])) : null;
  const result = await suggestListing(env, village.id, {
    title, description, url: urlField, status: instant ? 'published' : 'pending', kind, categoryId,
    ownerId, profile: profile.json, actor, key,
  });
  if (!result.meta.changes) return htmlPage('Already suggested',
    '<h1>Already suggested</h1><p>We already have this suggestion. <a href="/manage?contributions=1">View my contributions</a></p>');
  if (!instant) await notifyReviewers(env, village, 'listing');

  const body = `
    <h1>Thank you!</h1>
    ${actor ? '<p><a href="/manage?contributions=1">View my contributions</a></p>' : ''}
    ${instant
      ? `<div class="banner ok">Your listing for <strong>${escapeHtml(village.name)}</strong> is live on the village page.</div>`
      : `<div class="banner ok">Your suggestion for <strong>${escapeHtml(village.name)}</strong> has been submitted and is awaiting review.</div>`}
    <p><a href="/">← Back to ${escapeHtml(village.name)}</a></p>`;
  return htmlPage('Suggestion received', body);
}

function renderSubmitForm(village, url, categories, formData, error, matches = [], field = 'profile-details') {
  if (!formData) formData = new URLSearchParams({
    title: (url.searchParams.get('title') || '').slice(0, 200),
    kind: url.searchParams.get('kind') || 'business',
  });
  const value = key => escapeHtml(String(formData?.get(key) || '').slice(0, 2000));
  const invalid = key => error && field === key ? ' aria-invalid="true" aria-describedby="suggestion-error"' : '';
  const correction = key => error && field === key
    ? `<p class="banner err" id="suggestion-error">${escapeHtml(error)}</p>` : '';
  const body = `
    <h1>Suggest a listing for ${escapeHtml(village.name)}</h1>
    <p>Check for an existing page first. Only enter public details. If you do not represent the organisation, leave the page unclaimed.</p>
    ${error ? formProblem(error, field) : ''}
    <div class="card">
      ${matches.length ? `<div class="banner err" role="alert"><strong>Is this already listed?</strong>
        ${matches.map(l => `<p><a href="/listings/${l.id}">${escapeHtml(l.title)}</a>
          ${l.available ? ` · <a href="/manage?claim=${l.id}">Claim this listing</a>` : ' · Already claimed'}</p>`).join('')}</div>` : ''}
      <form class="suggestion" method="post" action="/submit">
        <label for="kind">Type</label><select id="kind" name="kind"${invalid('kind')}><option value="business">Business</option><option value="group"${formData?.get('kind') === 'group' ? ' selected' : ''}>Club or group</option></select>
        ${correction('kind')}
        ${categoryField(categories, formData.get('category_id'), field === 'category' ? 'suggestion-error' : '')}
        ${correction('category')}
        <label for="title">Title *</label>
        <input id="title" name="title" type="text" required maxlength="200" autocomplete="off" value="${value('title')}" placeholder="e.g. Village Walkers Group"${invalid('title')}>
        ${correction('title')}
        <label for="description">Description</label>
        <textarea id="description" name="description" rows="4" maxlength="2000" style="width:100%;padding:.6rem .75rem;border:1px solid #c9c2b0;border-radius:8px;font-size:1rem;font-family:inherit">${value('description')}</textarea>
        <label for="url">Website or social link</label>
        <input id="url" name="url" type="url" maxlength="500" autocomplete="off" value="${value('url')}" placeholder="https://…"${invalid('url')}>
        ${correction('url')}
        <div id="profile-details" tabindex="-1">${correction('profile-details')}${profileFields(null, formData)}</div>
        <p>Signed-in suggestions are linked to your account. If you are adding a place for someone else, leave it open for them to claim. Signed-out suggestions are always unclaimed.</p>
        <label><input type="checkbox" name="unclaimed" value="yes"${formData?.get('unclaimed') === 'yes' ? ' checked' : ''}> Leave this listing unclaimed</label>
        ${matches.length ? '<label><input type="checkbox" name="distinct" value="yes" required> This is a different organisation</label>' : ''}
        <button type="submit">Submit suggestion</button>
      </form>
      <p class="muted">${village.moderation_level === 'auto' ? 'This village publishes listings instantly.' : 'Listings are reviewed by the village owners before appearing on the village page.'}</p>
    </div>
    <p><a href="/">← Back to ${escapeHtml(village.name)}</a></p>`;
  return htmlPage('Suggest a listing', body);
}

/** GET /groups/<slug> - structured group page (about, meets, activities, contacts, how-to-join). */
export async function handleGroupPage(env, village, url, gSlug) {
  const group = await getFirst(
    env,
    `SELECT * FROM group_pages WHERE village_id = ? AND slug = ?`,
    [village.id, gSlug],
  );
  if (!group) return missingPage('Group');

  // Structured optional fields - only render rows that have content (migration 0003 design note).
  const fieldRows = [];
  const pushRow = (label, value) => {
    const text = String(value || '').trim();
    if (text) fieldRows.push(`<dt style="font-weight:600;color:#2d4a22">${escapeHtml(label)}</dt><dd style="margin:0 0 .75rem;white-space:pre-wrap">${escapeHtml(text)}</dd>`);
  };
  pushRow('About', group.about);
  pushRow('Meets', group.meets);
  pushRow('Activities', group.activities);
  pushRow('Contacts', group.contacts);
  pushRow('How to join', group.how_to_join);

  const body = `
    ${villageTrail(url, env, village, group.title)}
    <h1>${escapeHtml(group.title)}</h1>
    <p class="muted">A group in ${escapeHtml(village.name)}</p>
    ${fieldRows.length ? `<dl class="card" style="margin:1rem 0">${fieldRows.join('\n        ')}</dl>` : '<div class="card"><p class="muted">No details yet. <a href="/#directory">Explore other local groups</a>.</p></div>'}
    <p><a href="/">← Back to ${escapeHtml(village.name)}</a></p>`;

  return htmlPage(group.title, body);
}

export async function handleFeedPost(request, env, village, url) {
  const email = await getSessionEmail(request, env);
  const access = await publisherAccess(env, village.id, email);
  if (!access) return htmlPage('Sign in required', '<p>Only Village Owners and listing owners can post here.</p><a href="/manage?task=post">Sign in</a>');
  if (url.searchParams.has('manage')) return manageAuthorPosts(request, env, village, url, access);
  if (request.method !== 'POST') return renderPostForm(village, access, Number(url.searchParams.get('listing_id')));
  const formData = await request.formData().catch(() => null);
  if (!formData) return invalidForm();
  const raw = formData.get('listing_id');
  const id = raw ? Number(raw) : null;
  if (!canPublishAs(access, id)) return invalidForm();
  const body = String(formData.get('body') || '').trim().slice(0, 2000);
  if (!body) return renderPostForm(village, access, id, 'Please write something first.');
  if (formData.get('action') === 'preview') return renderPostForm(village, access, id, '', body);
  const result = await publishPost(env, village.id, email, body, id);
  const bodyHtml = `
    <h1>Posted!</h1>
    <div class="banner ok">Your post is live on the ${escapeHtml(village.name)} feed.</div>
    ${result.meta?.last_row_id ? `<a href="/posts/${result.meta.last_row_id}">View published post</a>` : ''}
    <p><a href="/">← Back to ${escapeHtml(village.name)}</a></p>`;
  return htmlPage('Posted', bodyHtml);
}

async function manageAuthorPosts(request, env, village, url, access) {
  const selected = Number(url.searchParams.get('listing_id')) || null;
  if (selected && !canPublishAs(access, selected)) return missingPage('Listing');
  const base = '/post?manage=1' + (selected ? '&listing_id=' + selected : '');
  if (request.method === 'POST') {
    const data = await request.formData().catch(() => null);
    const id = Number(data?.get('post_id'));
    const action = data?.get('action');
    const body = String(data?.get('body') || '').trim();
    if (!Number.isSafeInteger(id) || id < 1 || !['save', 'delete'].includes(action)) return invalidForm();
    if (action === 'save' && (!body || body.length > 2000)) return invalidForm();
    const result = await changeAuthorPost(env, village.id, access, id, action === 'delete' ? null : body);
    if (!result.meta.changes) return missingPage('Post');
    return redirect(base + '&done=' + action);
  }
  const page = /^\d{1,6}$/.test(url.searchParams.get('page')) ? Number(url.searchParams.get('page')) : 0;
  const posts = await authorPosts(env, village.id, access, selected, page * 10);
  const done = url.searchParams.get('done');
  return htmlPage('My posts', `
    <p><a href="/manage">Back to Manage</a> · <a href="/post${selected ? '?listing_id=' + selected : ''}">New post</a></p>
    <h1>My posts</h1>
    ${done === 'save' || done === 'delete' ? `<p role="status">Post ${done === 'save' ? 'updated' : 'deleted'}.</p>` : ''}
    ${posts.slice(0, 10).map(p => `<article class="card">
      <h2>${escapeHtml(access.choices.find(l => l.id === p.listing_id)?.title || village.name)}</h2>
      <p class="muted">${formatEventWhen(p.created_at)}</p>
      <p style="white-space:pre-wrap">${escapeHtml(p.body)}</p>
      <details><summary>Edit post</summary><form method="post" action="${escapeHtml(base)}">
        <input type="hidden" name="post_id" value="${p.id}">
        <label>Post text<textarea name="body" rows="5" required maxlength="2000">${escapeHtml(p.body)}</textarea></label>
        <button name="action" value="save">Save changes</button>
      </form></details>
      <details><summary>Delete post</summary><form method="post" action="${escapeHtml(base)}">
        <input type="hidden" name="post_id" value="${p.id}">
        <p>This removes the post from all feeds and cannot be undone.</p>
        <button class="reject" name="action" value="delete">Confirm deletion</button>
      </form></details>
    </article>`).join('') || '<p>No posts here yet.</p>'}
    ${page ? `<a href="${escapeHtml(base)}&amp;page=${page - 1}">Newer posts</a>` : ''}
    ${posts.length > 10 ? `<a href="${escapeHtml(base)}&amp;page=${page + 1}">Older posts</a>` : ''}`);
}

function renderPostForm(village, access, selected, error, preview = '') {
  const author = access.choices.find(l => l.id === selected)?.title || village.name;
  const body = `
    <h1>Post to the ${escapeHtml(village.name)} feed</h1>
    <p><a href="/post?manage=1">Manage my posts</a></p>
    <p>Anyone can read this post on the village page and in RSS. Only include contact details you have permission to share.</p>
    ${error ? `<div class="banner err" role="alert">${escapeHtml(error)}</div>` : ''}
    <div class="card">
      ${preview ? `<article class="activity"><h2>Preview - not published</h2>
        <strong>Posting as ${escapeHtml(author)} in ${escapeHtml(village.name)}</strong>
        <p style="white-space:pre-wrap;overflow-wrap:anywhere">${escapeHtml(preview)}</p>
        <a href="#body">Edit text</a> · <a href="/">Cancel</a></article>` : ''}
      <form data-warn method="post" action="/post">
        ${organiserSelect(access.choices, selected, access.owner ? 'Village announcement' : '')}
        <label for="body">Your post *</label>
        <textarea id="body" name="body" rows="6" required maxlength="2000" style="width:100%;padding:.6rem .75rem;border:1px solid #c9c2b0;border-radius:8px;font-size:1rem;font-family:inherit">${escapeHtml(preview)}</textarea>
        <button type="submit" name="action" value="preview">Preview post</button>
        <button type="submit">Publish to feed</button>
      </form>
      <p class="muted">Text-first, chronological - no comments or likes by design.</p>
    </div>
    <p><a href="/">← Back to ${escapeHtml(village.name)}</a></p>`;
  return htmlPage('Post to the feed', body);
}
