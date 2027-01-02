/**
 * Village pages.
 *
 * A village lives at /<county>/<place> on the main host (lib/village.js). index.js resolves
 * that address and passes the village's slug in env.previewSlug with the rest of the path, so
 * the routes here see '/', '/events' and so on. No CF-specific APIs and no wildcard DNS
 * (EXIT_PLAN.md rules 2 & 4).
 *
 * Events, feeds, submissions, group pages, and shared helpers live in sibling
 * modules: village-events.js, village-content.js, and village-shared.js.
 */
import { parseUtc } from '../lib/dates.js';
import { countyBySlug } from '../lib/counties.js';
import { directorySelection } from '../lib/directory-selection.js';
import { challengeLine } from './challenges.js';
import { volunteerPage } from './volunteering.js';
import { facilities } from '../lib/listing-features.js';
import { directoryDetails, scheduleClock, publicProfile } from '../lib/profile.js';
import { ratingLink } from '../lib/ratings.js';
import { listingCover, listingLogo, directoryLogo } from './covers.js';
import { reviewPageNumber, listingReviews, moderationPage, reviewAction } from './reviews.js';
import { getFirst, listingPageData, publicPostById, villageHomeData, villageGuideData, recentTitles } from '../lib/db.js';
import { contactAddress, layout, escapeHtml } from '../lib/html.js';
import { villageNotice, villageWelcome } from '../lib/village-content.js';
import { hubHome, villageTrail, PageTemplate } from '../lib/navigation.js';
import { joinControl, residentShortcuts, saveControl } from './residents.js';
import { isFacebookUrl, isInstagramUrl } from '../lib/validate.js';
import { villageDomain } from '../lib/village.js';
import { formatUkDateTime, toUtcString } from '../lib/dates.js';
import { countyName } from '../lib/counties.js';
import {
  getSessionEmail,
  claimLink,
  publicMeta,
  shareLink,
  recentPanel,
  activityCards,
  htmlPage,
  missingPage,
} from './village-shared.js';
import {
  calendarSelection,
  villageCalendar,
  handleEventsRoute,
  handleEventDetailRoute,
  handleEventIcs,
  handleEventsManage,
  handleEventsIcsSubscription,
} from './village-events.js';
import {
  feedSelection,
  villageFeed,
  handleFeedRss,
  handleListingSubmission,
  postFeedQuery,
  handleGroupPage,
  handleFeedPost,
} from './village-content.js';

/**
 * Main entry: returns a Response or PageTemplate for a village address, or null to fall through
 * to static assets / other routes. Called from index.js before the ASSETS fallback.
 */
export async function handleVillageHost(request, env) {
  const url = new URL(request.url);
  const slug = env.previewSlug; // set by index.js for requests under a village address
  if (!slug) return null; // not a village address → let other routes/assets handle it

  if (request.method === 'GET' && url.pathname === '/' && !url.search && !request.headers.has('cookie')) {
    return renderVillagePage(null, env, url, null, slug);
  }
  const village = env.previewVillage; // the row index.js read to resolve the address
  const unavailable = villageProblem(village, url, slug, env);
  if (unavailable) return unavailable;

  const email = await getSessionEmail(request, env);

  const path = url.pathname.replace(/\/+$/, '') || '/'; // normalise trailing slashes
  if (path === '/recent' && request.method === 'POST') {
    const items = request.headers.get('X-Recent') || '';
    if (!/^(?:listings|events)\/[1-9]\d{0,14}(?:,(?:listings|events)\/[1-9]\d{0,14}){0,4}$/.test(items)) {
      return new Response(null, { status: 400 });
    }
    return Response.json(await recentTitles(env, village.id, items.split(',')), {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  }
  const review = path.match(/^\/listings\/([1-9]\d*)\/reviews$/);
  if (review && Number.isSafeInteger(+review[1])) {
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    return reviewAction(request, env, village, +review[1], email);
  }
  const formRoute = ['/submit', '/post', '/volunteer', '/events/manage', '/api/listings/create', '/api/posts/create'].includes(path);
  if (!['GET', 'HEAD'].includes(request.method) && !(formRoute && request.method === 'POST')) {
    return new Response('Method not allowed', {
      status: 405, headers: { Allow: formRoute ? 'GET, HEAD, POST' : 'GET, HEAD' },
    });
  }
  if (path === '/' || path === '') return renderVillagePage(village, env, url, email);
  if (path === '/guide') return renderVillageGuide(village, env, url);
  if (path === '/reviews') return moderationPage(env, village, email, url);
  if (path === '/volunteer') return volunteerPage(request, env, village, email, url);
  const post = path.match(/^\/posts\/([1-9]\d*)$/);
  if (post && Number.isSafeInteger(+post[1])) {
    const item = await publicPostById(env, village.id, +post[1]);
    if (!item) return missingPage('Post');
    const selection = feedSelection(url);
    const back = ['all', 'posts'].includes(url.searchParams.get('feed'))
      ? '/' + postFeedQuery(selection) + '#feed-post-' + item.id : '/#village-feed';
    return htmlPage('Village update', `
      ${villageTrail(url, env, village, 'Update', [back, 'Village news'])}
      <h1>Update from ${escapeHtml(item.publisher || village.name)}</h1>
      <section class="card">${activityCards([item], village)}</section>
      <p><a class="back-link" href="${escapeHtml(back)}">Back to village feed</a></p>`,
      { headMeta: '<link rel="stylesheet" href="/village.css">' +
        publicMeta(url, env, '/posts/' + item.id, 'Update from ' + (item.publisher || village.name), item.body) });
  }
  const listing = path.match(/^\/listings\/([1-9]\d*)$/);
  if (listing && Number.isSafeInteger(+listing[1])) {
    return renderListingPage(env, village, +listing[1], email, url);
  }
  if (path === '/events') return handleEventsRoute(request, env, village, url);
  const icsMatch = path.match(/^\/events\/(\d+)\/ics\.ics$/);
  if (icsMatch && Number.isSafeInteger(+icsMatch[1])) return handleEventIcs(env, village, +icsMatch[1]);
  // Event management is scoped to the village or owned listings.
  if (path === '/events/manage' || /^\/events\/manage\/\d+$/.test(path)) {
    return handleEventsManage(request, env, village, url);
  }
  if (/^\/events\/\d+$/.test(path)) return handleEventDetailRoute(request, env, village, url, path);
  // Phase 6: subscription feeds - RSS for readers, aggregate .ics for calendar apps.
  if (path === '/feed') return handleFeedRss(env, village, url);
  if (path === '/events.ics') return handleEventsIcsSubscription(env, village);
  if (path === '/submit' || path === '/api/listings/create') return handleListingSubmission(request, env, village, url);
  // Phase 5: public group pages rendered from structured fields (/groups/<slug>).
  const groupMatch = path.match(/^\/groups\/([a-z0-9]+(-[a-z0-9]+)*)$/);
  if (groupMatch) return handleGroupPage(env, village, url, groupMatch[1]);
  // Phase 5: feed posting - owners only; everyone else gets the login nudge.
  if (path === '/post' || path === '/api/posts/create') return handleFeedPost(request, env, village, url);

  // Unknown paths under a village address → village-specific 404.
  return missingPage('Page');
}

/* ---------- village home page ---------- */

function villageProblem(village, url, slug, env) {
  if (!village) {
    return missingVillage(url, slug, env);
  }

  if (village.status === 'suspended') {
    return new Response(layout({ title: 'Village unavailable',
      body: '<h1>Village temporarily unavailable</h1><p>This village is taking a break. Please check back later.</p><p><a href="' + escapeHtml(hubHome(url, env)) + '#villages">Find another village</a></p>' }),
      { status: 403, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
  }
}

// Rebuild a local directory query. Never carry arbitrary parameters or a return URL.
function directoryQuery({ kind, onlyOpen, query, selected, requestedPage }, category) {
  const params = new URLSearchParams();
  if (query) params.set('q', query);
  if (kind) params.set('kind', kind);
  if (category) params.set('category', category);
  for (const [key] of selected) params.append('facility', key);
  if (onlyOpen) params.set('open', '1');
  if (requestedPage > 1) params.set('directoryPage', requestedPage);
  return params.size ? '?' + params.toString() : '';
}

function directoryRequest(url, now) {
  const filters = directorySelection(url.searchParams);
  const localClock = scheduleClock(now);
  const directory = {
    clock: filters.onlyOpen ? localClock : null, kind: filters.kind,
    facilities: filters.selected.map(([key]) => key), category: url.searchParams.get('category'),
    query: filters.query.toLowerCase(), size: 24, page: filters.requestedPage,
  };
  return { directory, filters, localClock };
}

async function renderVillageGuide(village, env, url) {
  const now = Date.now();
  const { directory, filters, localClock } = directoryRequest(url, now);
  const stamp = toUtcString(now);
  const { listings, events } = await villageGuideData(env, village.id, directory, stamp);
  const total = listings[0]?.total || 0;
  const page = Math.min(directory.page, Math.ceil(total / directory.size) || 1);
  const start = (page - 1) * directory.size;
  const filtered = directory.query || directory.kind || directory.category || directory.clock || directory.facilities.length;
  const back = escapeHtml(directoryQuery({ ...filters, requestedPage: page }, directory.category));
  const name = escapeHtml([village.name, countyName(village.county)].filter(Boolean).join(', '));
  return htmlPage(village.name + ' village guide', `
    <div class="print-help"><a class="back-link" href="/${back}#directory">Back to the directory</a>
      <p>Use your browser's Print option. Turn off headers and footers to leave out the web address and search terms.</p></div>
    <section class="village-guide">
      <h1>${name} village guide</h1>
      <p>Prepared ${formatUkDateTime(stamp)}. All times are UK local time.</p>
      <h2>${filtered ? 'Filtered directory' : 'Directory'}</h2>
      ${total ? `<p>Showing ${start + 1}-${start + listings.length} of ${total} listings.</p>` : '<p>No matching listings.</p>'}
      ${listings.map(l => `<article><h3>${escapeHtml(l.title)} · ${escapeHtml(l.category_name || 'Other')}</h3>
        ${directoryDetails(l, localClock)}</article>`).join('')}
      <h2>Upcoming village events</h2>
      <p>${events.length ? 'Next 10 events or fewer, including cancellations. Directory filters do not apply.' : 'No upcoming events.'}</p>
      ${events.map(e => `<article><h3>${escapeHtml(e.title)}</h3><p>${formatUkDateTime(e.starts_at)}
        ${e.location ? ' · ' + escapeHtml(e.location) : ''}</p></article>`).join('')}
    </section>`, { headMeta: '<meta name="robots" content="noindex">' });
}

async function renderVillagePage(knownVillage, env, url, email, slug) {
  const now = Date.now();
  const { directory, filters: filtersFromUrl, localClock } = directoryRequest(url, now);
  const { kind, onlyOpen, query, selected } = filtersFromUrl;
  const { size } = directory;
  const dates = calendarSelection(url.searchParams.get('month'), now);
  const selection = feedSelection(url);
  const { village, listings, categories, pins, counts, events, later, groups, posts, resident } =
    await villageHomeData(env, knownVillage, email, directory, dates, selection, slug);
  if (!knownVillage) {
    const unavailable = villageProblem(village, url, slug, env);
    if (unavailable) return unavailable;
  }
  const calendar = villageCalendar(dates, counts, events, later);
  const canPost = Boolean(resident.can_post);
  const challenge = await challengeLine(env, village, email, now);
  const feed = villageFeed(village, url, canPost, selection, posts, challenge);

  const category = categories.find(c => c === directory.category);
  const resultCount = listings[0]?.total || 0;
  const pages = Math.ceil(resultCount / size);
  const page = Math.min(directory.page, pages || 1);
  const listingQuery = escapeHtml(directoryQuery({ ...filtersFromUrl, requestedPage: page }, category));
  const offset = (page - 1) * size;
  const byCategory = new Map();
  for (const l of listings) {
    const key = l.category_name || 'Other';
    if (!byCategory.has(key)) byCategory.set(key, []);
    byCategory.get(key).push(l);
  }
  const filters = [
    ['q', query, query],
    ['kind', kind, kind === 'group' ? 'Groups' : 'Businesses'],
    ['category', category, category],
    ...selected.map(([key, label]) => ['facility', key, label]),
    ['open', onlyOpen && '1', 'Businesses open now'],
  ].filter(([, value]) => value);
  const returnId = url.searchParams.get('returnListing');
  const returning = listings.find(l => String(l.id) === returnId);
  const fallback = !returning && /^[1-9]\d*$/.test(returnId || '');
  const suggestion = onlyOpen ? 'Show all opening times to include closed businesses and those without listed hours.'
    : query ? 'Check the spelling or remove the search term.'
    : selected.length ? 'Try removing a facility to see more places.'
    : 'Try removing a filter.';
  function withoutFilter(key, removed) {
    const params = new URLSearchParams();
    for (const [name, value] of filters) {
      if (name !== key || value !== removed) params.append(name, value);
    }
    return '/' + (params.size ? '?' + escapeHtml(params.toString()) : '') + '#directory';
  }
  function directoryPage(number) {
    const params = new URLSearchParams({ directoryPage: String(number) });
    for (const [key] of selected) params.append('facility', key);
    for (const name of ['q', 'kind', 'category', 'open', 'month', 'feed', 'page']) {
      if (url.searchParams.has(name)) params.set(name, url.searchParams.get(name));
    }
    return '/?' + escapeHtml(params.toString()) + '#directory';
  }

  const home = hubHome(url, env);
  const content = JSON.parse(village.content_json || '{}');
  const county = countyBySlug(village.county);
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
    <main id="main" tabindex="-1">
    <section class="village-banner"><div class="wrap">
      <div>
        ${county ? `<a class="village-county" href="${escapeHtml(home + county.slug)}">${escapeHtml(county.name)}</a>` : ''}
        <h1>${escapeHtml(village.name)}</h1>
        <nav class="village-sections" aria-label="Village sections">
          <a href="#directory">Directory</a>
          ${feed ? '<a href="#village-feed">Village news</a>' : ''}
          <a href="#calendar">Events</a>
        </nav>
        ${joinControl(village, email, resident, url.origin + (env.previewPrefix || '') + '/')}
        ${content.description ? `<p>${escapeHtml(content.description)}</p>` : ''}
        <nav aria-label="Village"><a class="btn btn-honey" href="/submit">Suggest a listing</a>
        ${facebook ? `<a href="${escapeHtml(facebook)}" rel="noopener"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M14 22v-9h3l.5-3H14V8c0-1 .3-2 2-2h2V2.5C17.4 2.3 16 2 14.5 2 11.6 2 10 4 10 7v3H7v3h3v9z"/></svg> ${facebook.includes('/groups/') ? 'Village Facebook group' : 'Find us on Facebook'} ↗</a>` : ''}
        ${isInstagramUrl(village.instagram_url) ? `<a href="${escapeHtml(village.instagram_url)}" rel="noopener">Instagram ↗</a>` : ''}
        </nav>
      </div>
      <img src="/img/hero-village.webp" alt="" width="1493" height="640">
    </div></section>
    ${recentPanel(village, env)}
    ${email ? `<div class="wrap village-tools"><span>Signed in as <strong>${escapeHtml(resident.display_name || 'a Village Hub member')}</strong></span>
      <nav class="resident-shortcuts" aria-label="Resident shortcuts">${residentShortcuts()}</nav>
      ${canPost ? '<a href="/post">Post to feed</a><a href="/events/manage">Manage events</a>' : ''}</div>` : ''}
    <nav class="wrap village-tools" aria-label="Explore the village">
      <a href="/volunteer">Ways to help</a>
      <a href="/?kind=business#directory"${kind === 'business' ? ' aria-current="true"' : ''}>Businesses</a>
      <a href="/?kind=group#directory"${kind === 'group' ? ' aria-current="true"' : ''}>Clubs &amp; groups</a>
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

    ${villageNotice(content, now)}
    ${pins.length ? `<section class="card"><h2>Pinned by the village</h2>
      <nav class="village-pins" aria-label="Pinned listings">${pins.map(l =>
        `<a href="/listings/${l.id}">${escapeHtml(l.title)}</a>`).join('')}</nav>
    </section>` : ''}
    ${feed}
    </div>
    ${calendar}

    <section id="directory" tabindex="-1"><h2>Local businesses &amp; groups</h2>
    <a class="print-guide" href="/guide${listingQuery}">Printable directory and upcoming events</a>
    ${categories.length ? `<form class="directory-filter" action="/#directory" method="get" role="search">
      <details class="facilities"${selected.length ? ' open' : ''}>
        <summary>Access and facilities${selected.length ? ' (' + selected.length + ')' : ''}</summary>
        <fieldset><legend>Show places with all selected facilities</legend>
          ${facilities.map(([key, label]) => `<label><input type="checkbox" name="facility" value="${key}"${directory.facilities.includes(key) ? ' checked' : ''}> ${escapeHtml(label)}</label>`).join('')}
        </fieldset>
      </details>
      <label class="directory-query">Search businesses and groups in ${escapeHtml(village.name)}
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
      <label class="open-filter"><input type="checkbox" name="open" value="1"${onlyOpen ? ' checked' : ''}> Businesses open now (ignored for groups)</label>
      <button class="btn btn-green" type="submit">Search</button>
    </form>` : ''}
    ${fallback ? '<p id="directory-return" tabindex="-1">That listing is no longer on this page. Check the current results below.</p>' : ''}
    ${categories.length ? `<div class="directory-results"><strong>${resultCount} ${resultCount === 1 ? 'result' : 'results'}</strong>
      ${!resultCount ? `<p>No listings match these filters. ${suggestion}</p>` : ''}
      ${filters.map(([key, value, label]) => `<a href="${withoutFilter(key, value)}">${key === 'open' ? 'Show all opening times' : 'Remove: ' + escapeHtml(label)}</a>`).join('')}
      ${filters.length > 1 ? '<a href="/#directory">Clear filters</a>' : ''}
      ${email && filters.length ? `<a href="/manage?saved=1&amp;create=1&amp;village=${village.id}&amp;${listingQuery.slice(1)}">Save this search</a>` : ''}</div>` : ''}
    ${pages > 1 ? `<p>Showing ${offset+1}-${Math.min(resultCount, offset+size)} of ${resultCount}</p>` : ''}
    ${[...byCategory.entries()].map(([catName, items]) => `
      <h3 class="directory-heading">${escapeHtml(catName)} <span>${items.length}</span></h3>
      <div class="directory-list">
        ${items.map(l => `
        <article>
          ${directoryLogo(l, village.slug)}
          <span class="category">${l.kind === 'group' ? 'Group' : 'Business'}${l.featured ? ' · Featured' : ''}${l.is_new ? ' <span class="listing-new">New</span>' : ''}</span>
          <h4><a${l === returning ? ' id="directory-return"' : ''} href="/listings/${l.id}${listingQuery}">${escapeHtml(l.title)}</a></h4>
          ${l.checked ? '<strong class="category">Owner-confirmed details</strong>' : ''}
          ${ratingLink(l.average, l.review_count, l.id)}
          ${directoryDetails(l, localClock)}
          ${l.description ? `<p>${escapeHtml(shortSummary(l.description))}</p>` : ''}
          ${claimLink(l)}
        </article>`).join('\n        ')}
      </div>`).join('\n    ') || (categories.length ? ''
        : '<p class="muted">No published listings yet - be the first to <a href="/submit">suggest one</a>.</p>')}
    ${pages > 1 ? `<nav class="feed-links" aria-label="Directory pages">
      ${page > 1 ? `<a href="${directoryPage(page-1)}">Previous listings</a>` : ''}
      <span>Page ${page} of ${pages}</span>
      ${page < pages ? `<a href="${directoryPage(page+1)}">Next listings</a>` : ''}
    </nav>` : ''}
    </section></div></main>

    <footer class="wrap village-footer">
      <a href="${escapeHtml(home)}help">Help</a> · <a href="${escapeHtml(home)}help#contact">Report a problem</a> ·
      <a href="${escapeHtml(home)}">← Village Hub home</a> · <a href="/events">Events</a> · <a href="/submit">Suggest a listing</a>${email ? ` · <a href="/manage">Manage</a>` : ''} · <a href="/feed">RSS feed</a> · <a href="/privacy">Privacy</a>
    </footer>`;

  // PR-4 launch readiness: per-village SEO/OG. Canonical + Open Graph/Twitter cards so links shared
  // into social/messaging apps unfurl with the village name and description; RSS discovery link in
  // <head> (layout() renders it) so feed readers can find /feed automatically.
  const origin = url.origin + (env.previewPrefix || '');
  const description = content.description || `Community hub for ${village.name}: local events, listings and news.`;
  const headMeta = publicMeta(url, env, '/', village.name, description);

  return new PageTemplate(`<!doctype html><html lang="en-GB"><head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(village.name)} · Village Hub</title>${headMeta}
    <link rel="icon" href="/img/favicon.png">
    <link rel="apple-touch-icon" href="/img/apple-touch-icon.png">
    <link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/village.css">
    <link rel="alternate" type="application/rss+xml" title="${escapeHtml(village.name)} feed" href="${escapeHtml(origin)}/feed">
    <script src="/app.js" defer></script></head><body>${body}</body></html>`);
}

function shortSummary(text) {
  if (text.length <= 110) return text;
  const chars = Array.from(text.slice(0, 222));
  return chars.length > 110 ? chars.slice(0, 109).join('').trimEnd() + '…' : text;
}

async function renderListingPage(env, village, id, email, url) {
  const filters = directoryQuery(directorySelection(url.searchParams), url.searchParams.get('category'));
  const directory = '/' + filters + '#directory';
  const back = filters ? '/' + filters + '&returnListing=' + id + '#directory-return' : directory;
  const page = reviewPageNumber(url);
  const { listing, posts, rows, viewer } = await listingPageData(env, village.id, id, email, page);
  if (!listing) return missingPage('Listing');
  const reviews = listingReviews(village, id, email, url, page, rows, viewer);
  // Listing timelines put the next scheduled event first, ahead of past activity.
  const next = listing.kind === 'group' && parseUtc(posts[0]?.starts_at) >= Date.now() ? posts.shift() : null;
  const publish = viewer?.owns || viewer?.village_owner;
  const { ownsPage } = reviews;
  const reference = village.slug + ' #' + id;
  const inbox = contactAddress(env);
  const correction = 'mailto:' + inbox + '?subject=' + encodeURIComponent('Listing correction: ' + reference)
    + '&body=' + encodeURIComponent('What needs changing?\r\n\r\nSuggested correction:\r\n\r\nPublic source (optional):\r\n');
  return htmlPage(`${listing.title} · ${village.name}`, `
    ${villageTrail(url, env, village, listing.title, [directory, 'Directory'])}
    <a class="back-link" href="${escapeHtml(back)}">← Back to ${escapeHtml(village.name)} directory</a>
    ${recentPanel(village, env, 'listings/' + id)}
    ${ownsPage ? `<nav class="manage-nav" aria-label="Page owner">
      <a class="page-action" href="/manage?listings=${encodeURIComponent(village.slug)}&amp;edit=${id}">Manage page</a>
      <a href="/manage?section=business#owned-pages">My businesses and groups</a>
    </nav>` : ''}
    <article class="card public-listing">
      <div class="place-heading">
        ${listingLogo(listing, village.slug, false, Boolean(viewer?.moderator))}
        <div class="place-intro"><span class="category">${listing.kind === 'group' ? 'Group' : 'Business'} in ${escapeHtml(village.name)}</span>
          ${shareLink('/listings/' + id, 'Listing')}
        </div>
        <h1>${escapeHtml(listing.title)}</h1>
        ${listing.checked ? `<p><strong>Owner-confirmed details</strong> · ${escapeHtml(listing.checked.slice(0,10))}</p>` : ''}
        ${reviews.summary}
        <div class="place-actions">
          ${await saveControl(env, email, 'listing', id, Boolean(viewer?.saved))}
        </div>
      </div>
      ${await listingCover(env, village, id, email, { ownsPage, listing, moderator: Boolean(viewer?.moderator) })}
    </article>
    <nav class="place-tabs" aria-label="On this page">
      <a href="#about">About</a><a href="#updates">Updates &amp; events</a><a href="#reviews">Reviews</a>
      <a href="#correction">Suggest a correction</a>
    </nav>
    <div class="place-layout">
    <section class="card" id="about">
      <h2>About</h2>
      ${listing.description ? `<p>${escapeHtml(listing.description)}</p>` : ''}
      ${publicProfile(listing, Date.now(), listing.url)}
      <h3 id="correction" tabindex="-1">Suggest a correction</h3>
      <p>Tell Village Hub what needs changing and what it should say. Include only public information.
        We review suggestions. You do not need to sign in or claim this page.</p>
      <a class="back-link" href="${escapeHtml(correction)}">Email a correction</a>
      <details class="correction-contact">
        <summary>Using webmail? Copy the address and reference</summary>
        <label>Village Hub email<input type="text" readonly value="${escapeHtml(inbox)}"></label>
        <label>Listing reference<input type="text" readonly value="${escapeHtml(reference)}"></label>
      </details>
      ${claimLink(listing)}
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
    { headMeta: '<link rel="stylesheet" href="/village.css">' +
      publicMeta(url, env, '/listings/' + id, listing.title + ' · ' + village.name,
        listing.description || 'Find ' + listing.title + ' in ' + village.name + '.') });
}

function missingVillage(url, slug, env) {
  const directory = 'https://' + villageDomain(env);
  const body = `
    <h1>Village not found</h1>
    <div class="banner err">We could not find a village at this address. Check the spelling or search by postcode.</div>
    <p><a class="back-link" href="${escapeHtml(directory)}/#villages">Find a village</a> or <a href="${escapeHtml(directory)}/request-village">request a village page</a>.</p>
    <p><a href="${escapeHtml(directory)}/">← Village Hub home</a></p>`;
  return htmlPage('Village not found', body, { status: 404 });
}
