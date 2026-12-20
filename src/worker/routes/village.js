/**
 * Village subdomain routing (Phase 4).
 *
 * <slug>.villagehub.uk → D1 lookup by slug. Pure string logic only — no CF-specific
 * APIs, so this works unchanged on any host that can set a custom domain / wildcard
 * route (EXIT_PLAN.md rules 2 & 4). Local dev uses the *.localhost convention
 * (browsers resolve every <slug>.localhost to loopback; Node does not, so the smoke
 * test overrides DNS lookup per-request — see scripts/smoke-village.mjs) and
 * lib/village.js.
 *
 * Events, feeds, submissions, group pages, and shared helpers live in sibling
 * modules: village-events.js, village-content.js, and village-shared.js.
 */
import { parseUtc } from '../lib/dates.js';
import { openBusinessAt, listingOverview } from '../lib/profile.js';
import { ratingLink } from '../lib/ratings.js';
import { directoryListings } from '../lib/db.js';
import { listingCover } from './covers.js';
import { listingReviews, moderationPage, reviewAction } from './reviews.js';
import { getFirst, getAll, publicListing, publicPosts, publicPostById, residentStatus } from '../lib/db.js';
import { contactAddress, layout, escapeHtml } from '../lib/html.js';
import { villageNotice, villageWelcome } from '../lib/village-content.js';
import { hubHome, pageTrail } from '../lib/navigation.js';
import { isListingOwner } from '../lib/roles.js';
import { joinControl, saveControl } from './residents.js';
import { isFacebookUrl, isInstagramUrl } from '../lib/validate.js';
import { slugFromHostname, villageDomain } from '../lib/village.js';
import {
  getSessionEmail,
  publisherAccess,
  canPublishAs,
  claimLink,
  shareLink,
  activityCards,
  htmlPage,
  missingPage,
} from './village-shared.js';
import {
  villageCalendar,
  handleEventsRoute,
  handleEventDetailRoute,
  handleEventIcs,
  handleEventsManage,
  handleEventsIcsSubscription,
} from './village-events.js';
import {
  villageFeed,
  handleFeedRss,
  handleListingSubmission,
  handleGroupPage,
  handleFeedPost,
} from './village-content.js';

/**
 * Main entry: returns a Response for village subdomains, or null to fall through
 * to static assets / other routes. Called from index.js before the ASSETS fallback.
 */
export async function handleVillageHost(request, env) {
  const url = new URL(request.url);
  const slug = env.previewSlug || slugFromHostname(url.hostname, env);
  if (!slug) return null; // not a village subdomain → let other routes/assets handle it

  const village = await getFirst(env, `SELECT * FROM villages WHERE slug = ?`, [slug]);
  if (!village) {
    return missingVillage(url, slug, env);
  }

  if (village.status === 'suspended') {
    return new Response(layout({ title: 'Village unavailable',
      body: '<h1>Village temporarily unavailable</h1><p>This village is taking a break. Please check back later.</p>' }),
      { status: 403, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
  }

  const email = await getSessionEmail(request, env);

  const path = url.pathname.replace(/\/+$/, '') || '/'; // normalise trailing slashes
  const review = path.match(/^\/listings\/([1-9]\d*)\/reviews$/);
  if (review && Number.isSafeInteger(+review[1])) {
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    return reviewAction(request, env, village, +review[1], email);
  }
  const formRoute = ['/submit', '/post', '/events/manage', '/api/listings/create', '/api/posts/create'].includes(path);
  if (!['GET', 'HEAD'].includes(request.method) && !(formRoute && request.method === 'POST')) {
    return new Response('Method not allowed', {
      status: 405, headers: { Allow: formRoute ? 'GET, HEAD, POST' : 'GET, HEAD' },
    });
  }
  if (path === '/' || path === '') return renderVillagePage(village, env, url, email);
  if (path === '/reviews') return moderationPage(env, village, email, url);
  const post = path.match(/^\/posts\/([1-9]\d*)$/);
  if (post && Number.isSafeInteger(+post[1])) {
    const item = await publicPostById(env, village.id, +post[1]);
    if (!item) return missingPage('Post');
    return htmlPage('Village update', `<h1>Update from ${escapeHtml(item.publisher || village.name)}</h1>
      <section class="card">${activityCards([item], village)}</section>
      <p><a href="/#village-feed">Back to village feed</a></p>`,
      { headMeta: '<link rel="stylesheet" href="/village.css">' });
  }
  const listing = path.match(/^\/listings\/([1-9]\d*)$/);
  if (listing && Number.isSafeInteger(+listing[1])) {
    return renderListingPage(env, { ...village, hubHome: hubHome(url, env) }, +listing[1], email, url);
  }
  if (path === '/events') return handleEventsRoute(request, env, village, url);
  const icsMatch = path.match(/^\/events\/(\d+)\/ics\.ics$/);
  if (icsMatch && Number.isSafeInteger(+icsMatch[1])) return handleEventIcs(env, village, +icsMatch[1]);
  // Event management is scoped to the village or owned listings.
  if (path === '/events/manage' || /^\/events\/manage\/\d+$/.test(path)) {
    return handleEventsManage(request, env, village, url);
  }
  if (/^\/events\/\d+$/.test(path)) return handleEventDetailRoute(request, env, village, url, path);
  // Phase 6: subscription feeds — RSS for readers, aggregate .ics for calendar apps.
  if (path === '/feed') return handleFeedRss(env, village, url);
  if (path === '/events.ics') return handleEventsIcsSubscription(env, village);
  if (path === '/submit' || path === '/api/listings/create') return handleListingSubmission(request, env, village, url);
  // Phase 5: public group pages rendered from structured fields (/groups/<slug>).
  const groupMatch = path.match(/^\/groups\/([a-z0-9]+(-[a-z0-9]+)*)$/);
  if (groupMatch) return handleGroupPage(env, village, url, groupMatch[1]);
  // Phase 5: feed posting — owners only; everyone else gets the login nudge.
  if (path === '/post' || path === '/api/posts/create') return handleFeedPost(request, env, village, url);

  // Unknown paths on a village subdomain → village-specific 404.
  return missingPage('Page');
}

/* ---------- village home page ---------- */

async function renderVillagePage(village, env, url, email) {
  const onlyOpen = url.searchParams.get('open') === '1';
  const listings = await directoryListings(env, village.id, onlyOpen);
  const calendar = await villageCalendar(env, village.id, url.searchParams.get('month'));
  const pins = listings.filter(l => l.pinned).sort((a, b) => a.pin_order - b.pin_order || a.id - b.id);
  // Phase 5: group pages for this village (public /groups/<slug> routes) + viewer's moderation rights.
  const groups = await getAll(
    env,
    `SELECT slug, title FROM group_pages WHERE village_id = ? ORDER BY sort_order ASC, title ASC`,
    [village.id],
  );
  const canPost = Boolean(await publisherAccess(env, village.id, email));
  const feed = await villageFeed(env, village, url, canPost);
  const resident = await residentStatus(env, village.id, email);

  const query = (url.searchParams.get('q') || '').trim().slice(0, 100);
  const needle = query.toLowerCase();
  const categories = [...new Set(listings.map(l => l.category_name || 'Other'))];
  const category = categories.find(c => c === url.searchParams.get('category'));
  const kind = ['business', 'group'].find(k => k === url.searchParams.get('kind'));
  const isOpen = onlyOpen ? openBusinessAt() : null;
  const matches = listings.filter(l => {
    const key = l.category_name || 'Other';
    if ((category && category !== key) || (kind && kind !== l.kind)) return false;
    if (needle && ![l.title, l.description, key].some(s => s?.toLowerCase().includes(needle))) return false;
    return !isOpen || isOpen(l);
  });
  const resultCount = matches.length;
  const size = 24;
  const pages = Math.ceil(resultCount / size);
  const rawPage = url.searchParams.get('directoryPage');
  const page = /^[1-9]\d{0,5}$/.test(rawPage) ? Math.min(+rawPage, pages || 1) : 1;
  const offset = (page - 1) * size;
  const byCategory = new Map();
  for (const l of matches.slice(offset, offset + size)) {
    const key = l.category_name || 'Other';
    if (!byCategory.has(key)) byCategory.set(key, []);
    byCategory.get(key).push(l);
  }
  function directoryPage(number) {
    const params = new URLSearchParams({ directoryPage: String(number) });
    for (const name of ['q', 'kind', 'category', 'open', 'month', 'feed', 'page']) {
      if (url.searchParams.has(name)) params.set(name, url.searchParams.get(name));
    }
    return '/?' + escapeHtml(params.toString()) + '#directory';
  }

  const home = url.hostname.endsWith('.localhost') ? `${url.protocol}//localhost${url.port ? ':' + url.port : ''}/` : `https://${villageDomain(env)}/`;
  const content = JSON.parse(village.content_json || '{}');
  const facebook = isFacebookUrl(village.facebook_url) ? village.facebook_url : null;
  const body = `
    <a class="skip-link" href="#main">Skip to content</a>
    <header class="site-header"><div class="wrap header-inner">
      <a class="brand" href="${escapeHtml(home)}" aria-label="Village Hub home">
        <img class="brand-mark" src="/img/logo-mark.png" width="44" height="44" alt="">
        <span>Village<b>Hub</b></span>
      </a>
      <a class="btn btn-green" href="${email ? '/manage' : '/manage?home=1'}">${email ? 'Manage' : 'Sign in'}</a>
    </div></header>
    <main id="main">
    <section class="village-banner"><div class="wrap">
      <div><h1>${escapeHtml(village.name)}</h1>
        ${joinControl(village, email, resident)}
        ${content.description ? `<p>${escapeHtml(content.description)}</p>` : ''}
        <a class="directory-jump" href="#directory">Browse businesses and groups ↓</a>
        <nav aria-label="Village"><a class="btn btn-honey" href="/submit">Suggest a listing</a>
        ${facebook ? `<a href="${escapeHtml(facebook)}" rel="noopener"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M14 22v-9h3l.5-3H14V8c0-1 .3-2 2-2h2V2.5C17.4 2.3 16 2 14.5 2 11.6 2 10 4 10 7v3H7v3h3v9z"/></svg> ${facebook.includes('/groups/') ? 'Village Facebook group' : 'Find us on Facebook'} ↗</a>` : ''}
        ${isInstagramUrl(village.instagram_url) ? `<a href="${escapeHtml(village.instagram_url)}" rel="noopener">Instagram ↗</a>` : ''}
        </nav>
      </div>
      <img src="/img/hero-village.webp" alt="" width="1493" height="640">
    </div></section>
    ${email ? `<div class="wrap village-tools"><span>Signed in as <strong>${escapeHtml(resident.display_name || 'a Village Hub member')}</strong></span>
      ${canPost ? '<a href="/post">Post to feed</a><a href="/events/manage">Manage events</a>' : ''}</div>` : ''}
    <nav class="wrap village-tools" aria-label="Explore the village">
      ${feed ? '<a href="#village-feed">Village news</a>' : ''}
      <a href="#calendar">Events</a>
      <a href="/?kind=business#directory">Businesses</a>
      <a href="/?kind=group#directory">Clubs &amp; groups</a>
    </nav>
    <div class="wrap village-grid">
    <div class="village-content">
    ${villageWelcome(content)}

    ${groups.length ? `
    <section class="card">
      <h2>Groups &amp; organisations</h2>
      <ul style="padding-left:1.2rem;margin:.5rem 0">
        ${groups.map(g => `<li><a href="/groups/${escapeHtml(g.slug)}">${escapeHtml(g.title)}</a></li>`).join('\n        ')}
      </ul>
    </section>` : ''}

    ${villageNotice(content)}
    ${pins.length ? `<section class="card"><h2>Pinned by the village</h2>
      <nav class="village-pins" aria-label="Pinned listings">${pins.map(l =>
        `<a href="/listings/${l.id}">${escapeHtml(l.title)}</a>`).join('')}</nav>
    </section>` : ''}
    ${feed}
    </div>
    ${calendar}

    <section id="directory" tabindex="-1"><h2>Local businesses &amp; groups</h2>
    ${listings.length ? `<form class="directory-filter" action="/#directory" method="get" role="search">
      <label class="directory-query">Search in ${escapeHtml(village.name)}
        <input type="search" name="q" placeholder="Name or keyword" maxlength="100" value="${escapeHtml(query)}">
      </label>
      <label>Listing type
      <select name="kind">
        <option value="">All types</option>
        <option value="business"${kind === 'business' ? ' selected' : ''}>Businesses</option>
        <option value="group"${kind === 'group' ? ' selected' : ''}>Groups</option>
      </select></label>
      <label>Category
      <select name="category"><option value="">All categories</option>
        ${categories.map(c => `<option${category === c ? ' selected' : ''}>${escapeHtml(c)}</option>`).join('')}
      </select></label>
      <label class="open-filter"><input type="checkbox" name="open" value="1"${onlyOpen ? ' checked' : ''}> Businesses open now</label>
      <button class="btn btn-green" type="submit">Search</button>
    </form>` : ''}
    ${query || kind || category || onlyOpen ? `<p class="directory-results"><strong>${resultCount} ${resultCount === 1 ? 'result' : 'results'}</strong>
      <a href="/#directory">Clear filters</a></p>` : ''}
    ${pages > 1 ? `<p>Showing ${offset+1}–${Math.min(resultCount, offset+size)} of ${resultCount}</p>` : ''}
    ${[...byCategory.entries()].map(([catName, items]) => `
      <h3 class="directory-heading">${escapeHtml(catName)} <span>${items.length}</span></h3>
      <div class="directory-list">
        ${items.map(l => `
        <article>
          <span class="category">${l.kind === 'group' ? 'Group' : 'Business'}${l.featured ? ' · Featured' : ''}</span>
          <h4><a href="/listings/${l.id}">${escapeHtml(l.title)}</a></h4>
          ${ratingLink(l.average, l.review_count, l.id)}
          ${l.description ? `<p>${escapeHtml(shortSummary(l.description))}</p>` : ''}
          ${claimLink(l)}
        </article>`).join('\n        ')}
      </div>`).join('\n    ') || (listings.length
        ? (onlyOpen && kind === 'group' ? '<p>To see groups, untick “Businesses open now” and search again.</p>' : '<p>No listings match these filters.</p>')
        : '<p class="muted">No published listings yet — be the first to <a href="/submit">suggest one</a>.</p>')}
    ${pages > 1 ? `<nav class="feed-links" aria-label="Directory pages">
      ${page > 1 ? `<a href="${directoryPage(page-1)}">Previous listings</a>` : ''}
      <span>Page ${page} of ${pages}</span>
      ${page < pages ? `<a href="${directoryPage(page+1)}">Next listings</a>` : ''}
    </nav>` : ''}
    </section></div></main>

    <footer class="wrap village-footer">
      <a href="${escapeHtml(home)}">← Village Hub home</a> · <a href="/events">Events</a> · <a href="/submit">Suggest a listing</a>${email ? ` · <a href="/manage">Manage</a>` : ''} · <a href="/feed">RSS feed</a> · <a href="/privacy">Privacy</a>
    </footer>`;

  // PR-4 launch readiness: per-village SEO/OG. Canonical + Open Graph/Twitter cards so links shared
  // into social/messaging apps unfurl with the village name and description; RSS discovery link in
  // <head> (layout() renders it) so feed readers can find /feed automatically.
  const origin = url.origin + (env.previewPrefix || '');
  const description = content.description || `Community hub for ${village.name}: local events, listings and news.`;
  const headMeta = [
    `<link rel="canonical" href="${escapeHtml(origin)}/">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="Village Hub">`,
    `<meta property="og:title" content="${escapeHtml(village.name)} · Village Hub">`,
    `<meta property="og:description" content="${escapeHtml(description)}">`,
    `<meta property="og:url" content="${escapeHtml(origin)}/">`,
    `<meta name="twitter:card" content="summary">`,
    `<meta name="twitter:title" content="${escapeHtml(village.name)} · Village Hub">`,
    `<meta name="twitter:description" content="${escapeHtml(description)}">`,
  ].join('\n');

  return new Response(`<!doctype html><html lang="en-GB"><head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(village.name)} · Village Hub</title>${headMeta}
    <link rel="icon" href="/img/favicon.png">
    <link rel="apple-touch-icon" href="/img/apple-touch-icon.png">
    <link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/village.css">
    <link rel="alternate" type="application/rss+xml" title="${escapeHtml(village.name)} feed" href="${escapeHtml(origin)}/feed">
    <script src="/app.js" defer></script></head><body>${body}</body></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

function shortSummary(text) {
  const chars = Array.from(text);
  return chars.length > 110 ? chars.slice(0, 109).join('').trimEnd() + '…' : text;
}

async function renderListingPage(env, village, id, email, url) {
  const listing = await publicListing(env, village.id, id);
  if (!listing) return missingPage('Listing');
  const profile = listingOverview(listing);
  const [posts, reviews] = await Promise.all([
    publicPosts(env, village.id, 20, id), listingReviews(env, village, id, email, url),
  ]);
  // Listing timelines put the next scheduled event first, ahead of past activity.
  const next = listing.kind === 'group' && parseUtc(posts[0]?.starts_at) >= Date.now() ? posts.shift() : null;
  const publish = canPublishAs(await publisherAccess(env, village.id, email), id);
  const ownsPage = await isListingOwner(env, email, id);
  return htmlPage(`${listing.title} · ${village.name}`, `
    ${pageTrail([[village.hubHome, 'Village Hub'], ['/', village.name], ['/#directory', 'Directory']], listing.title)}
    ${ownsPage ? `<nav class="manage-nav" aria-label="Page owner">
      <a class="page-action" href="/manage?listings=${encodeURIComponent(village.slug)}&amp;edit=${id}">Manage page</a>
      <a href="/manage#owned-pages">My businesses and groups</a>
    </nav>` : ''}
    <article class="card public-listing">
      <div class="place-heading">
        <span class="category">${listing.kind === 'group' ? 'Group' : 'Business'} in ${escapeHtml(village.name)}</span>
        <h1>${escapeHtml(listing.title)}</h1>
        ${reviews.summary}
        ${profile.overview ? `<div class="place-meta">${profile.overview}</div>` : ''}
        <div class="place-actions">
          ${profile.actions}
          ${await saveControl(env, email, 'listing', id) || '<a href="/manage">Sign in to save</a>'}
        </div>
        ${shareLink('/listings/' + id, 'Listing')}
      </div>
      ${await listingCover(env, village, id, email, { ownsPage })}
    </article>
    <nav class="place-tabs" aria-label="On this page">
      <a href="#about">About</a><a href="#updates">Updates &amp; events</a><a href="#reviews">Reviews</a>
    </nav>
    <div class="place-layout">
    <section class="card" id="about">
      <h2>About</h2>
      ${listing.description ? `<p>${escapeHtml(listing.description)}</p>` : ''}
      ${profile.details}
      ${claimLink(listing)}
      <p><a href="mailto:${contactAddress(env)}?subject=${encodeURIComponent('Listing correction: ' + village.slug + ' #' + id)}">Report incorrect information by email</a></p>
    </section>
    <div class="place-news">
    <section id="updates">
      ${next ? `<h2>Next group event</h2>${activityCards([next], village)}` : ''}
      <h2>Updates &amp; events</h2>
      ${publish ? `<p><a href="/post?listing_id=${id}">Post an update</a> · <a href="/events/manage?listing_id=${id}#add-event">Add or manage events</a></p>` : ''}
      ${activityCards(posts, village) || (next ? '' : '<p>No updates or upcoming events yet.</p>')}
      <p><a href="/events?listing_id=${id}">View events hosted by ${escapeHtml(listing.title)}</a></p>
    </section>
    ${reviews.section}
    </div></div>`,
    { headMeta: '<link rel="stylesheet" href="/village.css">' });
}

function missingVillage(url, slug, env) {
  const directory = url.hostname.endsWith('.localhost') ? url.protocol + '//localhost' + (url.port ? ':' + url.port : '') : 'https://' + villageDomain(env);
  const body = `
    <h1>Village not found</h1>
    <div class="banner err">No village with the slug <span class="slug">${escapeHtml(slug)}</span> exists yet.</div>
    <p><a href="/request-village">Request a page for ${escapeHtml(slug)} →</a> — new villages are approved by a Site Owner.</p>
    <p><a href="${escapeHtml(directory)}/">← Village Hub home</a></p>`;
  return htmlPage('Village not found', body, { status: 404 });
}
