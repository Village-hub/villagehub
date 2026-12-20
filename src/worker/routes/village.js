/**
 * Village subdomain routing (Phase 4).
 *
 * <slug>.villagehub.uk → D1 lookup by slug. Pure string logic only — no CF-specific
 * APIs, so this works unchanged on any host that can set a custom domain / wildcard
 * route (EXIT_PLAN.md rules 2 & 4). Local dev uses the *.localhost convention
 * (browsers resolve every <slug>.localhost to loopback; Node does not, so the smoke
 * test overrides DNS lookup per-request — see scripts/smoke-village.mjs) and
 * lib/village.js.
 */
import { openBusiness, profileFields, parseProfile, listingSummary } from '../lib/profile.js';
import { listingCover } from './covers.js';
import { occurrences } from '../lib/recurrence.js';
import { authorPosts, changeAuthorPost } from '../lib/db.js';
import { notifyReviewers } from '../lib/review-mail.js';
import { getFirst, getAll, run, publishedNamesakes, suggestListing, publicListing, publicPosts, publicEvent, upcoming, calendarEvents, eventOrganisers, saveEvent, ownedOrganisers, publishPost, managedEvents, deleteEvent } from '../lib/db.js';
import { verifySession, parseCookies, SESSION_COOKIE, upsertUser } from '../lib/auth.js';
import { isVillageOwner } from '../lib/roles.js';
import { publicPostById } from '../lib/db.js';
import { contactAddress, layout, escapeHtml } from '../lib/html.js';
import { villageNotice, villageWelcome } from '../lib/village-content.js';
import { hubHome, pageTrail } from '../lib/navigation.js';
import { isListingOwner } from '../lib/roles.js';
import { joinControl, saveControl } from './residents.js';
import { isHttpUrl, isFacebookUrl, isInstagramUrl } from '../lib/validate.js';
import { discoveryWindow, formatUkDate, formatUkTime, parseUtc, ukParts, monthGrid, shiftMonthKey, currentUkMonthKey, parseMonthKey, monthKeyLabel, ukLocalToUtc, utcToUkNaive } from '../lib/dates.js';
import { seriesDates } from '../lib/db.js';
import { shiftSeries } from '../lib/recurrence.js';
import { buildEventIcs, buildCalendarIcs } from '../lib/ics.js';
import { buildRssFeed, toRfc822 } from '../lib/rss.js';
import { slugFromHostname, villageDomain } from '../lib/village.js';
import { clientIp, hitRateLimit, submitPerHour } from '../lib/rate-limit.js';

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
  const formRoute = ['/submit', '/post', '/events/manage', '/api/listings/create', '/api/posts/create'].includes(path);
  if (!['GET', 'HEAD'].includes(request.method) && !(formRoute && request.method === 'POST')) {
    return new Response('Method not allowed', {
      status: 405, headers: { Allow: formRoute ? 'GET, HEAD, POST' : 'GET, HEAD' },
    });
  }
  if (path === '/' || path === '') return renderVillagePage(village, env, url, email);
  const post = path.match(/^\/posts\/([1-9]\d*)$/);
  if (post && Number.isSafeInteger(+post[1])) {
    const item = await publicPostById(env, village.id, +post[1]);
    if (!item) return missingPage('Post');
    return htmlPage('Village update', `<h1>Update from ${escapeHtml(item.publisher || village.name)}</h1>
      <section class="card">${activityCards([item], village)}</section>
      <p><a href="/#village-feed">Back to village feed</a></p>`);
  }
  const listing = path.match(/^\/listings\/([1-9]\d*)$/);
  if (listing && Number.isSafeInteger(+listing[1])) {
    return renderListingPage(env, { ...village, hubHome: hubHome(url, env) }, +listing[1], email);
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

/* ---------- session helper (local to this module) ---------- */

async function getSessionEmail(request, env) {
  const cookies = parseCookies(request.headers.get('cookie') || '');
  try {
    return await verifySession(env, cookies[SESSION_COOKIE]);
  } catch (err) {
    console.error('session_verification_failed:village');
    return null;
  }
}

/* ---------- village home page ---------- */

async function renderVillagePage(village, env, url, email) {
  const listings = await getAll(
    env,
    `SELECT l.id, l.title, l.description, l.kind, l.featured, l.pinned, l.pin_order, l.profile_json, l.owner_user_id, c.name AS category_name
       FROM listings l
       LEFT JOIN categories c ON c.id = l.category_id AND c.village_id = l.village_id
      WHERE l.village_id = ? AND l.status = 'published' AND l.archived_at IS NULL
      ORDER BY c.sort_order ASC, c.name ASC, l.featured DESC, l.title ASC`,
    [village.id],
  );
  const calendar = await villageCalendar(env, village.id, url.searchParams.get('month'));
  const pins = listings.filter(l => l.pinned).sort((a, b) => a.pin_order - b.pin_order || a.id - b.id);
  const feed = await villageFeed(env, village, url);
  // Phase 5: group pages for this village (public /groups/<slug> routes) + viewer's moderation rights.
  const groups = await getAll(
    env,
    `SELECT slug, title FROM group_pages WHERE village_id = ? ORDER BY sort_order ASC, title ASC`,
    [village.id],
  );
  const canPost = Boolean(await publisherAccess(env, village.id, email));

  const query = (url.searchParams.get('q') || '').trim().slice(0, 100);
  const needle = query.toLowerCase();
  const categories = [...new Set(listings.map(l => l.category_name || 'Other'))];
  const category = categories.find(c => c === url.searchParams.get('category'));
  const kind = ['business', 'group'].find(k => k === url.searchParams.get('kind'));
  const onlyOpen = url.searchParams.get('open') === '1';
  const now = Date.now();
  const byCategory = new Map();
  for (const l of listings) {
    if (onlyOpen && !openBusiness(l, now)) continue;
    const key = l.category_name || 'Other';
    if ((category && category !== key) || (kind && kind !== l.kind)) continue;
    if (needle && ![l.title, l.description, key].some(s => s?.toLowerCase().includes(needle))) continue;
    if (!byCategory.has(key)) byCategory.set(key, []);
    byCategory.get(key).push(l);
  }

  const home = url.hostname.endsWith('.localhost') ? `${url.protocol}//localhost${url.port ? ':' + url.port : ''}/` : `https://${villageDomain(env)}/`;
  const content = JSON.parse(village.content_json || '{}');
  const facebook = isFacebookUrl(village.facebook_url) ? village.facebook_url : null;
  const body = `
    <a class="skip-link" href="#main">Skip to content</a>
    <header class="site-header"><div class="wrap header-inner">
      <a class="brand" href="${escapeHtml(home)}" aria-label="Village Hub home">
        <img class="brand-mark" src="/img/logo-mark.png" width="28" height="28" alt="">
        <span>Village<b>Hub</b></span>
      </a>
      <a class="btn btn-green" href="${email ? '/manage' : '/manage?home=1'}">${email ? 'Manage' : 'Sign in'}</a>
    </div></header>
    <main id="main">
    <section class="village-banner"><div class="wrap">
      <div><h1>${escapeHtml(village.name)}</h1>
        ${await joinControl(env, village, email)}
        ${content.description ? `<p>${escapeHtml(content.description)}</p>` : ''}
        <a class="directory-jump" href="#directory">Browse businesses and groups ↓</a>
        <nav aria-label="Village"><a class="btn btn-honey" href="/submit">Suggest a listing</a>
        ${facebook ? `<a href="${escapeHtml(facebook)}" rel="noopener"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M14 22v-9h3l.5-3H14V8c0-1 .3-2 2-2h2V2.5C17.4 2.3 16 2 14.5 2 11.6 2 10 4 10 7v3H7v3h3v9z"/></svg> ${facebook.includes('/groups/') ? 'Village Facebook group' : 'Find us on Facebook'} ↗</a>` : ''}
        ${isInstagramUrl(village.instagram_url) ? `<a href="${escapeHtml(village.instagram_url)}" rel="noopener">Instagram ↗</a>` : ''}
        </nav>
      </div>
      <img src="/img/hero-village.webp" alt="" width="1493" height="640">
    </div></section>
    ${email ? `<div class="wrap village-tools"><span>Signed in as <strong>${escapeHtml(email)}</strong></span>
      ${canPost ? '<a href="/post">Post to feed</a><a href="/events/manage">Manage events</a>' : ''}</div>` : ''}
    <nav class="wrap village-tools" aria-label="Explore the village">
      ${feed ? '<a href="#village-feed">Feed</a>' : ''}
      <a href="#calendar">Events</a>
      <a href="/?kind=business#directory">Businesses</a>
      <a href="/?kind=group#directory">Clubs &amp; groups</a>
    </nav>
    <div class="wrap village-grid">
    ${calendar}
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

    <section id="directory" tabindex="-1"><h2>Local businesses &amp; groups</h2>
    ${listings.length ? `<form class="directory-filter" action="/#directory" method="get" role="search">
      <input type="search" name="q" aria-label="Search local listings" placeholder="Search local listings" maxlength="100" value="${escapeHtml(query)}">
      <select name="kind" aria-label="Listing type">
        <option value="">All types</option>
        <option value="business"${kind === 'business' ? ' selected' : ''}>Businesses</option>
        <option value="group"${kind === 'group' ? ' selected' : ''}>Groups</option>
      </select>
      <select name="category" aria-label="Category"><option value="">All categories</option>
        ${categories.map(c => `<option${category === c ? ' selected' : ''}>${escapeHtml(c)}</option>`).join('')}
      </select>
      <label class="open-filter"><input type="checkbox" name="open" value="1"${onlyOpen ? ' checked' : ''}> Businesses open now</label>
      <button class="btn btn-green" type="submit">Search</button>
    </form>` : ''}
    ${query || kind || category || onlyOpen ? '<p><a href="/#directory">Clear filters</a></p>' : ''}
    ${[...byCategory.entries()].map(([catName, items]) => `
      <h3 class="directory-heading">${escapeHtml(catName)} <span>${items.length}</span></h3>
      <div class="directory-list">
        ${items.map(l => `
        <article>
          <span class="category">${l.kind === 'group' ? 'Group' : 'Business'}${l.featured ? ' · Featured' : ''}</span>
          <h4><a href="/listings/${l.id}">${escapeHtml(l.title)}</a></h4>
          ${l.description ? `<p>${escapeHtml(shortSummary(l.description))}</p>` : ''}
          ${claimLink(l)}
        </article>`).join('\n        ')}
      </div>`).join('\n    ') || (listings.length ? '<p>No listings match these filters.</p>' : '<p class="muted">No published listings yet — be the first to <a href="/submit">suggest one</a>.</p>')}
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
    <link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/village.css">
    <link rel="alternate" type="application/rss+xml" title="${escapeHtml(village.name)} feed" href="${escapeHtml(origin)}/feed">
    <script src="/app.js" defer></script></head><body>${body}</body></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

function shortSummary(text) {
  const chars = Array.from(text);
  return chars.length > 110 ? chars.slice(0, 109).join('').trimEnd() + '…' : text;
}

function claimLink(listing) {
  return listing.owner_user_id ? '' : `<p class="muted">Unclaimed · <a href="/manage?claim=${listing.id}">Claim this listing</a></p>`;
}

async function publisherAccess(env, villageId, email) {
  if (!email) return null;
  const owner = await isVillageOwner(env, email, villageId);
  const choices = owner ? await eventOrganisers(env, villageId) : await ownedOrganisers(env, villageId, email);
  return owner || choices.length ? { email, owner, choices } : null;
}

function canPublishAs(access, id) {
  return Boolean(access && (id === null ? access.owner : access.choices.some(l => l.id === id)));
}

async function villageFeed(env, village, url) {
  const size = 6;
  const type = url.searchParams.get('feed');
  const filter = ['posts', 'events'].includes(type) ? type : 'all';
  const raw = url.searchParams.get('page');
  const page = /^[1-9]\d{0,5}$/.test(raw) ? Number(raw) : 1;
  const rows = await publicPosts(env, village.id, size + 1, null, { filter, offset: (page - 1) * size });
  if (!rows.length && filter === 'all' && page === 1) return '';
  function link(kind, number) {
    const params = new URLSearchParams();
    for (const key of ['q', 'kind', 'category', 'month']) {
      if (url.searchParams.has(key)) params.set(key, url.searchParams.get(key));
    }
    params.set('feed', kind);
    if (number > 1) params.set('page', number);
    return '/?' + escapeHtml(params.toString()) + '#village-feed';
  }
  return `<section class="card" id="village-feed" tabindex="-1">
    <h2>Village feed</h2>
    <nav class="feed-links" aria-label="Filter village feed">
      ${['all', 'posts', 'events'].map(kind => `<a href="${link(kind, 1)}"${kind === filter ? ' aria-current="true"' : ''}>${kind[0].toUpperCase() + kind.slice(1)}</a>`).join('')}
    </nav>
    ${activityCards(rows.slice(0, size), village) || '<p>No items here yet.</p>'}
    ${page > 1 || rows.length > size ? `<nav class="feed-links" aria-label="Village feed pages">
      ${page > 1 ? `<a href="${link(filter, page - 1)}">Previous</a>` : ''}
      <span>Page ${page}</span>
      ${rows.length > size ? `<a href="${link(filter, page + 1)}">Next</a>` : ''}
    </nav>` : ''}
  </section>`;
}

function shareLink(path, label) {
  return `<span class="share-actions"><a data-share href="${path}">${label} link</a></span>`;
}

function activityCards(items, village) {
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

async function renderListingPage(env, village, id, email) {
  const listing = await publicListing(env, village.id, id);
  if (!listing) return missingPage('Listing');
  const posts = await publicPosts(env, village.id, 20, id);
  const publish = canPublishAs(await publisherAccess(env, village.id, email), id);
  const ownsPage = await isListingOwner(env, email, id);
  return htmlPage(`${listing.title} · ${village.name}`, `
    ${pageTrail([[village.hubHome, 'Village Hub'], ['/', village.name], ['/#directory', 'Directory']], listing.title)}
    ${ownsPage ? `<nav class="manage-nav" aria-label="Page owner">
      <a class="page-action" href="/manage?listings=${encodeURIComponent(village.slug)}&amp;edit=${id}">Manage page</a>
      <a href="/manage#owned-pages">My businesses and groups</a>
    </nav>` : ''}
    <article class="card public-listing">
      ${await listingCover(env, village, id, email, { ownsPage })}
      ${listingSummary(listing, village)}
      ${await saveControl(env, email, 'listing', id)}
      ${claimLink(listing)}
      <p>${shareLink('/listings/' + id, 'Listing')}</p>
      <p><a href="mailto:${contactAddress(env)}?subject=${encodeURIComponent('Listing correction: ' + village.slug + ' #' + id)}">Report incorrect information by email</a></p>
    </article>
    <section class="card">
      <h2>Updates &amp; events</h2>
      ${publish ? `<p><a href="/post?listing_id=${id}">Post an update</a> · <a href="/events/manage?listing_id=${id}#add-event">Add or manage events</a></p>` : ''}
      ${activityCards(posts, village) || '<p>No updates or upcoming events yet.</p>'}
      <p><a href="/events?listing_id=${id}">View events hosted by ${escapeHtml(listing.title)}</a></p>
    </section>`,
    { headMeta: '<link rel="stylesheet" href="/village.css">' });
}

async function villageCalendar(env, villageId, requested) {
  const current = currentUkMonthKey();
  const month = parseMonthKey(requested) && requested >= '1900-01' && requested <= '9998-12' ? requested : current;
  const parsed = parseMonthKey(month);
  const today = ukParts(Date.now());
  const next = shiftMonthKey(month, 1);
  const until = ukLocalToUtc(next + '-01T00:00');
  const events = await calendarEvents(env, villageId, null, ukLocalToUtc(month + '-01T00:00'), until);
  const later = month === current ? (await upcoming(env, villageId, 10)).filter(e => e.starts_at >= until) : [];
  const days = new Map();
  for (const event of events) {
    const date = ukParts(parseUtc(event.starts_at));
    if (!date) continue;
    if (!days.has(date.day)) days.set(date.day, []);
    days.get(date.day).push(event);
  }
  function cell(day) {
    if (!day) return '<td></td>';
    const items = days.get(day);
    const mark = month === current && day === today.day ? ' aria-current="date"' : '';
    return `<td${mark}>${items
      ? `<a href="#day-${day}" aria-label="${day} ${monthKeyLabel(month)}, ${items.length} event${items.length === 1 ? '' : 's'}">${day}</a>`
      : `<span>${day}</span>`}</td>`;
  }
  return `<aside class="card diary" id="calendar" aria-label="Events calendar">
    <h2>Events calendar</h2>
    <nav aria-label="Calendar month">
      <a href="?month=${shiftMonthKey(month,-1)}#calendar" aria-label="Previous month">←</a>
      <strong>${monthKeyLabel(month)}</strong>
      <a href="?month=${next}#calendar" aria-label="Next month">→</a>
    </nav>
    <table><caption class="sr-only">${monthKeyLabel(month)} events</caption>
      <thead><tr>${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d => `<th scope="col">${d}</th>`).join('')}</tr></thead>
      <tbody>${monthGrid(parsed.year, parsed.month).map(week => `<tr>${week.map(d => cell(d?.day)).join('')}</tr>`).join('')}</tbody>
    </table>
    ${month !== current ? '<a href="/#calendar">Back to this month</a>' : ''}
    ${[...days].map(([day, items]) => `<div id="day-${day}">${items.map(e =>
      `<p><a href="/events/${e.id}">${escapeHtml(e.title)}</a><br>${formatEventWhen(e.starts_at)}${e.location ? ' · ' + escapeHtml(e.location) : ''}${hostedBy(e)}</p>`).join('')}</div>`).join('') || '<p>No events this month.</p>'}
    ${later.length ? `<h3>Coming up</h3>${later.map(e => `<p><a href="/events/${e.id}">${escapeHtml(e.title)}</a><br>${formatEventWhen(e.starts_at)}</p>`).join('')}` : ''}
    <a href="/events?month=${month}">Full calendar →</a>
  </aside>`;
}

/* ---------- events routes ---------- */

function hostedBy(event) {
  return event.organiser ? ` · Hosted by ${escapeHtml(event.organiser)}` : '';
}

function calendarDescription(event) {
  return [event.description, event.organiser && 'Hosted by ' + event.organiser].filter(Boolean).join('\n');
}

function organiserSelect(choices, selected, empty) {
  return `<label for="organiser">Organiser</label>
    <select class="organiser" id="organiser" name="listing_id">${empty ? `<option value="">${empty}</option>` : ''}
    ${choices.map(l => `<option value="${l.id}"${l.id === selected ? ' selected' : ''}>${escapeHtml(l.title)}</option>`).join('')}
    </select>`;
}

async function handleEventsRoute(request, env, village, url) {
  const monthKey = url.searchParams.get('month') || currentUkMonthKey();
  const parsed = parseMonthKey(monthKey);
  if (!parsed) return redirect('/events'); // bad param → default month

  const email = await getSessionEmail(request, env);
  const canManageEvents = Boolean(await publisherAccess(env, village.id, email));

  const choices = await eventOrganisers(env, village.id);
  const selected = Number(url.searchParams.get('listing_id')) || null;
  if (selected && !choices.some(l => l.id === selected)) return redirect('/events');
  const filter = selected ? '&amp;listing_id=' + selected : '';
  const range = url.searchParams.get('range');
  const window = discoveryWindow(range);
  const periods = {today: 'Today', tomorrow: 'Tomorrow', weekend: 'This weekend', upcoming: 'Upcoming (30 days)'};
  const filters = `<nav class="manage-nav" aria-label="Find events">
    <a href="/events?month=${escapeHtml(monthKey)}${filter}">Month</a>
    ${Object.entries(periods).map(([key, name]) => `<a href="/events?range=${key}${filter}"${key === range ? ' aria-current="page"' : ''}>${name}</a>`).join('')}
    </nav>`;
  const choose = choices.length ? `<form method="get" action="/events">
    <input type="hidden" name="month" value="${escapeHtml(monthKey)}">
    ${window ? `<input type="hidden" name="range" value="${range}">` : ''}
    ${organiserSelect(choices, selected, 'All organisers')}
    <button>Filter calendar</button></form>` : '';
  if (window) {
    const items = await calendarEvents(env, village.id, selected, ...window);
    return htmlPage(periods[range], `<h1>${escapeHtml(village.name)} events</h1>${filters}${choose}
      <h2>${periods[range]}</h2>
      ${items.map(e => `<article class="card"><h3><a href="/events/${e.id}">${escapeHtml(e.title)}</a></h3>
        <p>${formatEventWhen(e.starts_at)}${hostedBy(e)}</p>${escapeHtml(e.location)}</article>`).join('') || '<p>No events in this period.</p>'}
      <a href="/">Village home</a>`);
  }
  const midnight = month => ukLocalToUtc(month + '-01T00:00');
  const events = await calendarEvents(env, village.id, selected, midnight(monthKey), midnight(shiftMonthKey(monthKey, 1)));

  // Group by day for the calendar grid.
  const byDay = new Map();
  for (const e of events) {
    const ms = parseUtc(e.starts_at);
    if (Number.isNaN(ms)) continue;
    const p = ukParts(ms);
    if (!p || p.year !== parsed.year || p.month !== parsed.month) continue;
    const key = `${parsed.year}-${String(parsed.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key).push(e);
  }

  const weeks = monthGrid(parsed.year, parsed.month);
  const prevMonth = shiftMonthKey(monthKey, -1);
  const nextMonth = shiftMonthKey(monthKey, +1);
  const monthLabel = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(parsed.year, parsed.month - 1, 1)));

  const calendarHtml = `
    <table style="width:100%;border-collapse:collapse;margin-top:1rem">
      <caption class="sr-only">${escapeHtml(village.name)} events, ${escapeHtml(monthLabel)}</caption>
      <thead><tr>${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d => `<th scope="col" style="padding:.4rem;text-align:center;font-size:.85rem;color:#6b7261">${d}</th>`).join('')}</tr></thead>
      <tbody>
        ${weeks.map(week => `
        <tr>${week.map(cell => {
          if (!cell) return '<td style="padding:.4rem;border:1px solid #e3ddcf;background:#faf6ee"></td>';
          const key = `${parsed.year}-${String(parsed.month).padStart(2, '0')}-${String(cell.day).padStart(2, '0')}`;
          const dayEvents = byDay.get(key) || [];
          return `<td style="padding:.4rem;border:1px solid #e3ddcf;vertical-align:top;min-width:80px">
            <div style="font-weight:600;font-size:.9rem;color:#2d4a22">${cell.day}</div>
            ${dayEvents.map(e => `<div style="margin-top:.25rem"><a href="/events/${e.id}" style="display:block;background:#eef6e8;border-radius:4px;padding:.15rem .3rem;font-size:.8rem;text-decoration:none;color:#2d4a22">${escapeHtml(e.title)}${hostedBy(e)}</a></div>`).join('')}
          </td>`;
        }).join('')}</tr>`).join('\n        ')}
      </tbody>
    </table>`;

  const body = `
    <h1>${escapeHtml(village.name)} events</h1>
    <p class="muted">All times shown in UK local time. <a href="/events.ics">Subscribe to the calendar (.ics)</a> — works with Outlook, Apple Calendar and Google Calendar.</p>
    ${filters}${choose}
    <nav class="month-nav" aria-label="Choose month">
      <a href="/events?month=${prevMonth}${filter}" class="btn" aria-label="Previous month, ${escapeHtml(monthKeyLabel(prevMonth))}" style="background:#6b7261;color:#fff;padding:.4rem .9rem;font-size:.9rem"><span aria-hidden="true">←</span> ${escapeHtml(monthKeyLabel(prevMonth))}</a>
      <strong style="font-size:1.1rem">${escapeHtml(monthLabel)}</strong>
      <a href="/events?month=${nextMonth}${filter}" class="btn" aria-label="Next month, ${escapeHtml(monthKeyLabel(nextMonth))}" style="background:#6b7261;color:#fff;padding:.4rem .9rem;font-size:.9rem">${escapeHtml(monthKeyLabel(nextMonth))} <span aria-hidden="true">→</span></a>
    </nav>
    <div class="agenda">
      ${events.length ? events.map(e => `<article class="card">
        <strong>${formatEventWhen(e.starts_at)}</strong>
        <h2><a href="/events/${e.id}">${escapeHtml(e.title)}</a></h2>
        ${e.location ? escapeHtml(e.location) : ''}${e.organiser ? '<p>Hosted by ' + escapeHtml(e.organiser) + '</p>' : ''}
      </article>`).join('') : '<p>No events match this month and organiser.</p>'}
    </div>
    <div class="table-scroll calendar-grid" role="region" aria-label="Monthly calendar" tabindex="0">${calendarHtml}</div>
    <p style="margin-top:1.5rem"><a href="/">← Village home</a>${canManageEvents ? ` · <a href="/events/manage">Manage events</a>` : ''} · <a href="/privacy">Privacy</a></p>`;

  return htmlPage(`${village.name} events`, body);
}

async function handleEventDetailRoute(request, env, village, url, path) {
  const id = path.split('/').pop();
  if (!Number.isSafeInteger(+id)) return missingPage('Event');

  const event = await publicEvent(env, village.id, +id);
  if (!event) return missingPage('Event');

  const email = await getSessionEmail(request, env);
  const canManageEvents = canPublishAs(await publisherAccess(env, village.id, email), event.listing_id);

  const body = `
    <h1>${escapeHtml(event.title)}</h1>
    ${await saveControl(env, email, 'event', +id)}
    <p class="muted">${formatEventWhen(event.starts_at)}${event.ends_at ? ` – ${formatUkTime(event.ends_at)}` : ''}${event.location ? ` · ${escapeHtml(event.location)}` : ''}${hostedBy(event)}</p>
    ${event.description ? `<div class="card" style="white-space:pre-wrap">${escapeHtml(event.description)}</div>` : ''}
    <p>${shareLink('/events/' + event.id, 'Event')}</p>
    <p><a href="/events/${event.id}/ics.ics" download>Download .ics</a></p>
    ${canManageEvents ? `<p><a href="/events/manage/${event.id}">Edit this event</a></p>` : ''}
    <p><a href="/events">← Back to calendar</a></p>`;

  return htmlPage(event.title, body);
}

/** GET /events/<id>/ics.ics — downloadable calendar file for one event (RFC 5545). */
async function handleEventIcs(env, village, id) {
  const event = await publicEvent(env, village.id, +id);
  if (!event) return missingPage('Event');

  let ics;
  try {
    ics = buildEventIcs({
      uid: `event-${event.id}@villagehub.uk`,
      startsAtUtc: event.starts_at,
      endsAtUtc: event.ends_at || null,
      title: event.title,
      description: calendarDescription(event),
      location: event.location,
    });
  } catch {
    return new Response('Event has an invalid start time', { status: 500 });
  }

  return new Response(ics, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `attachment; filename="${village.slug}-event-${event.id}.ics"`,
      'Cache-Control': 'no-store',
    },
  });
}

/* ---------- Phase 6: event creation & management UI (moderator-gated) ---------- */

/**
 * /events/manage — Village Owners manage the calendar, listing owners only their events.
 */
async function handleEventsManage(request, env, village, url) {
  const email = await getSessionEmail(request, env);
  const access = await publisherAccess(env, village.id, email);
  if (!access) {
    return htmlPage('Sign in required', `
      <h1>Managing ${escapeHtml(village.name)} events</h1>
      <div class="banner err">Only Village Owners and listing owners can manage events. Sign in with an account that has one of those roles for this village.</div>
      <p><a href="/">← Back to ${escapeHtml(village.name)}</a></p>`);
  }

  if (request.method !== 'POST') {
    const editMatch = url.pathname.replace(/\/+$/, '').match(/^\/events\/manage\/(\d+)$/);
    if (editMatch) return renderEventForm(village, access, (await managedEvents(env, village.id, access, +editMatch[1]))[0], url.searchParams.get('err'));
    return renderEventsManageList(env, village, access, Number(url.searchParams.get('listing_id')), url.searchParams.get('msg'), url.searchParams.get('err'));
  }

  // POST: create / update / delete. All mutations redirect back to the list with a status param.
  const formData = await request.formData().catch(() => null);
  if (!formData) return invalidForm();
  const action = String(formData.get('action') || '');

  const scope = formData.get('scope') || 'one';
  if (!['one', 'following', 'all'].includes(scope)) return invalidForm();
  const idField = String(formData.get('id') || '');
  const id = idField ? Number(idField) : null;
  const selected = Number.isSafeInteger(id) && id > 0
    ? (await managedEvents(env, village.id, access, id))[0] : null;
  if ((idField || action === 'delete' || scope !== 'one') && !selected) return redirect('/events/manage?err=missing-id');
  if (scope !== 'one' && !selected.series_id) return invalidForm();

  if (action === 'delete') {
    const result = await deleteEvent(env, village.id, selected, scope, access);
    if (!result.meta.changes) return redirect('/events/manage?err=missing-id');
    return redirect('/events/manage?msg=deleted');
  }

  const title = String(formData.get('title') || '').trim().slice(0, 200);
  const description = String(formData.get('description') || '').trim().slice(0, 2000);
  const location = String(formData.get('location') || '').trim().slice(0, 300);
  // datetime-local submits naive UK wall time; convert to the UTC storage format here.
  const startsUtc = ukLocalToUtc(String(formData.get('starts_at') || ''));
  const endsRaw = String(formData.get('ends_at') || '').trim();
  const endsUtc = endsRaw ? ukLocalToUtc(endsRaw) : '';

  const draft = (code, dates) => {
    if (code && !formData.has('editor') && action !== 'preview') return redirect('/events/manage?err=' + code);
    const content = code ? `<p class="banner err" role="alert">${escapeHtml(eventErrorText(code))}</p>` :
      `<article class="card"><h2>${escapeHtml(title)}</h2><p>${escapeHtml(location)}</p>
      <p style="white-space:pre-wrap">${escapeHtml(description)}</p>
      <p>${escapeHtml(access.choices.find(l => l.id === Number(formData.get('listing_id')))?.title || village.name)}</p>
      <ol>${dates.map(d => `<li>${formatEventWhen(d.start)}${d.end ? ' – ' + formatEventWhen(d.end) : ''}</li>`).join('')}</ol>
      <strong>Preview only. Nothing has been saved.</strong></article>`;
    return htmlPage('Event details', `<h1>${code ? 'Check your event' : 'Event preview'}</h1>${content}
      <section class="card">${eventFormInner(access, selected, null, formData)}</section>`);
  };
  if (!title) return draft('title-required');
  if (!startsUtc) return draft('starts-invalid');
  if (endsRaw && !endsUtc) return draft('ends-invalid');
  if (endsUtc && endsUtc <= startsUtc) return draft('ends-before-starts');

  const raw = formData.get('listing_id');
  const organiser = raw ? Number(raw) : null;
  if (!canPublishAs(access, organiser)) {
    return draft('organiser');
  }
  const repeat = formData.get('repeat');
  let dates = occurrences(startsUtc, endsUtc || null, repeat, Number(formData.get('count')));
  if (!dates || (id && repeat)) return draft('repeat');
  if (scope !== 'one') {
    if (organiser !== selected.listing_id) return draft('series-organiser');
    const rows = await seriesDates(env, village.id, selected, scope, access);
    rows.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    dates = shiftSeries(rows, selected.starts_at, startsUtc, endsUtc);
    if (!dates) return draft('repeat');
  }
  if (action === 'preview') return draft(null, dates);
  const result = await saveEvent(env, village.id, id, {
    series: scope === 'one' ? null : selected.series_id,
    title, description, location, start: startsUtc, end: endsUtc || null, organiser, dates,
  }, access);
  if (!result.meta.changes) return redirect('/events/manage?err=missing-id');
  return redirect('/events/manage?msg=' + (id ? 'updated' : 'created'));
}


/* ---------- Phase 6: subscription feeds (/feed RSS, /events.ics) ---------- */

/** GET /feed — RSS 2.0 of recent feed posts for this village (reader subscription). */
async function handleFeedRss(env, village, url) {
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
    title: `${village.name} — Village Hub feed`,
    link: base,
    description: `Recent posts from the ${village.name} village feed.`,
    items,
  });
  return new Response(xml, {
    headers: { 'Content-Type': 'application/rss+xml; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

/** GET /events.ics — aggregate calendar subscription for all upcoming events in this village. */
async function handleEventsIcsSubscription(env, village) {
  const events = await upcoming(env, village.id, 200);
  const ics = buildCalendarIcs({
    calendarName: `${village.name} — Village Hub events`,
    events: events.map((e) => ({
      uid: `event-${e.id}@villagehub.uk`, // same UID scheme as the per-event download → calendar apps de-duplicate correctly
      startsAtUtc: e.starts_at,
      endsAtUtc: e.ends_at || null,
      title: e.title,
      description: calendarDescription(e),
      location: e.location,
    })),
  });
  return new Response(ics, {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

/* ---------- listing submission (public suggest-a-listing form) ---------- */

async function handleListingSubmission(request, env, village, url) {
  if (request.method !== 'POST') return renderSubmitForm(village, url);

  // PR-2 abuse hardening (PREPROD_PLAN Decision 4): per-IP hourly cap on anonymous /submit floods —
  // 'auto' villages publish instantly, so an unthrottled form is a free directory-spam vector. Only
  // enforced when the client IP is known; see lib/rate-limit.js for the bucket/window design.
  const ip = clientIp(request);
  if (ip) {
    const rl = await hitRateLimit(env, `submit:${ip}`, submitPerHour(env));
    if (!rl.allowed) {
      return new Response(
        layout({
          title: 'Too many suggestions',
          body: `<h1>Slow down</h1><div class="banner err">You've suggested too many listings from this address recently — please try again later.</div><p><a href="/submit">← Back to the form</a></p>`,
        }),
        { status: 429, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
      );
    }
  }

  // POST: create a listing. No auth required — the village's moderation_level decides whether it
  // publishes instantly ('auto') or waits in the owner's queue (Phase 5). Signed-in submitters are
  // stamped as owner_user_id: the emergent business/group-owner identity (migration 0004) that lets
  // one organisation apply to appear in several villages.
  const formData = await request.formData().catch(() => null);
  if (!formData) return invalidForm();
  const title = String(formData.get('title') || '').trim().slice(0, 200);
  const description = String(formData.get('description') || '').trim().slice(0, 2000);
  const urlField = String(formData.get('url') || '').trim();
  if (urlField.length > 500) return renderSubmitForm(village, url, formData, 'Website links must be 500 characters or fewer.');

  if (!title) return renderSubmitForm(village, url, formData, 'Please enter a title.');
  // Fleet review 2026-12-11 (High): only absolute http(s) links are accepted — escapeHtml stops
  // attribute breakout but not javascript:/data: schemes inside <a href>. The scheme gate lives in
  // lib/validate.js; the village-page render re-checks stored rows as defence in depth.
  if (urlField && !isHttpUrl(urlField)) return renderSubmitForm(village, url, formData, 'Website link must start with http:// or https://.');

  const kind = formData.get('kind') || 'business';
  if (!['business', 'group'].includes(kind)) return renderSubmitForm(village, url, formData, 'Choose a business or group.');
  const profile = parseProfile(formData);
  if (profile.error) return renderSubmitForm(village, url, formData, profile.error);
  const matches = await publishedNamesakes(env, village.id, title);
  if (matches.length && formData.get('distinct') !== 'yes') {
    return renderSubmitForm(village, url, formData, '', matches);
  }
  const instant = village.moderation_level === 'auto';
  const email = await getSessionEmail(request, env);
  const ownerId = email && formData.get('unclaimed') !== 'yes' ? await upsertUser(env, email) : null;
  const listingId = await suggestListing(env, village.id, {
    title, description, url: urlField, status: instant ? 'published' : 'pending', kind, ownerId, profile: profile.json,
  });
  // Migration 0006 invariant: the primary pointer always has a matching listing_owners row.
  if (ownerId && Number.isInteger(listingId)) {
    await run(env, `INSERT OR IGNORE INTO listing_owners (listing_id, user_id) VALUES (?, ?)`, [listingId, ownerId]);
  }
  if (!instant) await notifyReviewers(env, village, 'listing');

  const body = `
    <h1>Thank you!</h1>
    ${instant
      ? `<div class="banner ok">Your listing for <strong>${escapeHtml(village.name)}</strong> is live on the village page.</div>`
      : `<div class="banner ok">Your suggestion for <strong>${escapeHtml(village.name)}</strong> has been submitted and is awaiting review.</div>`}
    <p><a href="/">← Back to ${escapeHtml(village.name)}</a></p>`;
  return htmlPage('Suggestion received', body);
}

function renderSubmitForm(village, url, formData, error, matches = []) {
  if (!formData) formData = new URLSearchParams({
    title: (url.searchParams.get('title') || '').slice(0, 200),
    kind: url.searchParams.get('kind') || 'business',
  });
  const value = key => escapeHtml(String(formData?.get(key) || '').slice(0, 2000));
  const body = `
    <h1>Suggest a listing for ${escapeHtml(village.name)}</h1>
    ${error ? `<div class="banner err" role="alert">${escapeHtml(error)}</div>` : ''}
    <div class="card">
      ${matches.length ? `<div class="banner err" role="alert"><strong>Is this already listed?</strong>
        ${matches.map(l => `<p><a href="/listings/${l.id}">${escapeHtml(l.title)}</a>
          ${l.available ? ` · <a href="/manage?claim=${l.id}">Claim this listing</a>` : ' · Already claimed'}</p>`).join('')}</div>` : ''}
      <form class="suggestion" method="post" action="/submit">
        <label for="kind">Type</label><select id="kind" name="kind"><option value="business">Business</option><option value="group"${formData?.get('kind') === 'group' ? ' selected' : ''}>Club or group</option></select>
        <label for="title">Title *</label>
        <input id="title" name="title" type="text" required maxlength="200" autocomplete="off" value="${value('title')}" placeholder="e.g. Village Walkers Group">
        <label for="description">Description</label>
        <textarea id="description" name="description" rows="4" maxlength="2000" style="width:100%;padding:.6rem .75rem;border:1px solid #c9c2b0;border-radius:8px;font-size:1rem;font-family:inherit">${value('description')}</textarea>
        <label for="url">Website or social link</label>
        <input id="url" name="url" type="url" maxlength="500" autocomplete="off" value="${value('url')}" placeholder="https://…">
        ${profileFields(null, formData)}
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

/* ---------- Phase 5: public group pages + feed posting ---------- */

/** GET /groups/<slug> — structured group page (about, meets, activities, contacts, how-to-join). */
async function handleGroupPage(env, village, url, gSlug) {
  const group = await getFirst(
    env,
    `SELECT * FROM group_pages WHERE village_id = ? AND slug = ?`,
    [village.id, gSlug],
  );
  if (!group) return missingPage('Group');

  // Structured optional fields — only render rows that have content (migration 0003 design note).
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
    <h1>${escapeHtml(group.title)}</h1>
    <p class="muted">A group in ${escapeHtml(village.name)}</p>
    ${fieldRows.length ? `<dl class="card" style="margin:1rem 0">${fieldRows.join('\n        ')}</dl>` : '<div class="card"><p class="muted">This group page has no details yet — its owners can add them from the Manage dashboard.</p></div>'}
    <p><a href="/">← Back to ${escapeHtml(village.name)}</a></p>`;

  return htmlPage(group.title, body);
}

async function handleFeedPost(request, env, village, url) {
  const email = await getSessionEmail(request, env);
  const access = await publisherAccess(env, village.id, email);
  if (!access) return htmlPage('Sign in required', '<p>Only Village Owners and listing owners can post here.</p><a href="/manage">Sign in</a>');
  if (url.searchParams.has('manage')) return manageAuthorPosts(request, env, village, url, access);
  if (request.method !== 'POST') return renderPostForm(village, access, Number(url.searchParams.get('listing_id')));
  const formData = await request.formData().catch(() => null);
  if (!formData) return invalidForm();
  const raw = formData.get('listing_id');
  const id = raw ? Number(raw) : null;
  if (!canPublishAs(access, id)) return invalidForm();
  const body = String(formData.get('body') || '').trim().slice(0, 2000);
  if (!body) return renderPostForm(village, access, id, 'Please write something first.');
  await publishPost(env, village.id, email, body, id);
  const bodyHtml = `
    <h1>Posted!</h1>
    <div class="banner ok">Your post is live on the ${escapeHtml(village.name)} feed.</div>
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

function renderPostForm(village, access, selected, error) {
  const body = `
    <h1>Post to the ${escapeHtml(village.name)} feed</h1>
    <p><a href="/post?manage=1">Manage my posts</a></p>
    <p>Anyone can read this post on the village page and in RSS. Only include contact details you have permission to share.</p>
    ${error ? `<div class="banner err" role="alert">${escapeHtml(error)}</div>` : ''}
    <div class="card">
      <form method="post" action="/post">
        ${organiserSelect(access.choices, selected, access.owner ? 'Village announcement' : '')}
        <label for="body">Your post *</label>
        <textarea id="body" name="body" rows="6" required maxlength="2000" style="width:100%;padding:.6rem .75rem;border:1px solid #c9c2b0;border-radius:8px;font-size:1rem;font-family:inherit"></textarea>
        <button type="submit">Publish to feed</button>
      </form>
      <p class="muted">Text-first, chronological — no comments or likes by design.</p>
    </div>
    <p><a href="/">← Back to ${escapeHtml(village.name)}</a></p>`;
  return htmlPage('Post to the feed', body);
}

/** GET /events/manage — list every event with edit/delete actions + a "new event" form. */
async function renderEventsManageList(env, village, access, selected, msg, err) {
  const events = await managedEvents(env, village.id, access);

  const banner = msg === 'created'
    ? `<div class="banner ok">Event created — it now appears on the calendar.</div>`
    : msg === 'updated'
      ? `<div class="banner ok">Event updated.</div>`
      : msg === 'deleted'
        ? `<div class="banner ok">Event deleted.</div>`
        : '';
  const errBanner = err
    ? `<div class="banner err">${escapeHtml(eventErrorText(err))}</div>`
    : '';

  const rows = events.length ? `
    <table style="width:100%;border-collapse:collapse;margin-top:.5rem">
      <thead><tr>
        <th scope="col" style="text-align:left;padding:.4rem;font-size:.85rem;color:#6b7261">When (UK)</th>
        <th scope="col" style="text-align:left;padding:.4rem;font-size:.85rem;color:#6b7261">Event</th>
        <th scope="col" style="padding:.4rem">Actions</th>
      </tr></thead>
      <tbody>${events.map((e) => `
      <tr style="border-top:1px solid #e3ddcf">
        <td style="padding:.5rem .4rem;white-space:nowrap">${formatEventWhen(e.starts_at)}</td>
        <td style="padding:.5rem .4rem"><strong>${escapeHtml(e.title)}</strong>${e.location ? `<div class="muted">${escapeHtml(e.location)}</div>` : ''}</td>
        <td style="padding:.5rem .4rem;white-space:nowrap;text-align:right">
          <a href="/events/manage/${e.id}" aria-label="Edit ${escapeHtml(e.title)}">Edit</a> ·
          <form method="post" action="/events/manage" style="display:inline" data-confirm="Delete “${escapeHtml(e.title)}” for the selected dates? This cannot be undone.">
            <input type="hidden" name="action" value="delete"><input type="hidden" name="id" value="${e.id}">
            ${seriesScope(e)}
            <button type="submit" class="reject" aria-label="Delete ${escapeHtml(e.title)}" style="padding:.2rem .6rem;font-size:.85rem;margin:0">Delete</button>
          </form>
        </td>
      </tr>`).join('')}</tbody>
    </table>` : '<p class="muted">No events yet — create the first one below.</p>';

  const body = `
    <h1>${escapeHtml(village.name)} events</h1>
    ${banner}${errBanner}
    <section class="card">
      <h2 style="margin-top:0">Calendar entries (${events.length})</h2>
      <div class="table-scroll event-list" role="region" aria-label="Calendar entries" tabindex="0">${rows}</div>
    </section>
    <section class="card">
      <h2 id="add-event" style="margin-top:0">Add an event</h2>
      ${eventFormInner(access, null, selected)}
    </section>
    <p><a href="/">← Back to ${escapeHtml(village.name)}</a></p>`;

  return htmlPage(`${village.name} events — manage`, body);
}

/** GET /events/manage/<id> — edit form pre-filled from the stored event (UK wall time). */
function renderEventForm(village, access, event, err) {
  if (!event) {
    const body = `
      <h1>Event not found</h1>
      <div class="banner err">No event with that id exists in ${escapeHtml(village.name)}.</div>
      <p><a href="/events/manage">← Back to event management</a></p>`;
    return htmlPage('Event not found', body, { status: 404 });
  }

  const body = `
    <h1>Edit: ${escapeHtml(event.title)}</h1>
    ${err ? `<div class="banner err">${escapeHtml(eventErrorText(err))}</div>` : ''}
    <section class="card">
      ${eventFormInner(access, event)}
    </section>
    <p><a href="/events/manage">← Back to all events</a></p>`;

  return htmlPage(`Edit event — ${village.name}`, body);
}

/** Shared form fields for create + edit. datetime-local values are naive UK wall time. */
function seriesScope(event, scope) {
  return event?.series_id ? `<label>Apply to
    <select name="scope"><option value="one">This date only</option>
      <option value="following"${scope === 'following' ? ' selected' : ''}>This and all later dates</option>
      <option value="all"${scope === 'all' ? ' selected' : ''}>Entire series, including past dates</option>
    </select></label>` : '';
}

function eventFormInner(access, event, selected, draft) {
  const read = (field, stored) => draft?.get(field) ?? stored ?? '';
  const startsValue = read('starts_at', event ? utcToUkNaive(event.starts_at) : '');
  const endsValue = read('ends_at', event && event.ends_at ? utcToUkNaive(event.ends_at) : '');
  return `
    <form method="post" class="event-editor" action="/events/manage">
      <input type="hidden" name="editor" value="1">
      ${event ? `<input type="hidden" name="id" value="${event.id}">` : ''}
      <label for="title">Title *</label>
      <input id="title" name="title" type="text" required maxlength="200" autocomplete="off" value="${escapeHtml(read('title', event?.title))}" placeholder="e.g. Village litter pick">
      ${organiserSelect(access.choices, Number(read('listing_id', event?.listing_id ?? selected)), access.owner ? 'No organiser listed' : '')}
      <label for="starts_at">Starts (UK time) *</label>
      <input id="starts_at" name="starts_at" type="datetime-local" required value="${escapeHtml(startsValue)}">
      <label for="ends_at">Ends (UK time — leave blank if open-ended)</label>
      <input id="ends_at" name="ends_at" type="datetime-local" value="${escapeHtml(endsValue)}">
      ${event ? seriesScope(event, read('scope')) + (event.series_id ? '<p>Series changes replace details and duration across the selected dates. Moving the start shifts them together in UK time. Change organisers one date at a time.</p>' : '<p>Changes apply to this date only.</p>') : `
      <label>Repeat
        <select name="repeat"><option value="">One-off event</option>
          <option value="weekly"${read('repeat') === 'weekly' ? ' selected' : ''}>Weekly</option><option value="fortnightly"${read('repeat') === 'fortnightly' ? ' selected' : ''}>Fortnightly</option>
          <option value="monthly"${read('repeat') === 'monthly' ? ' selected' : ''}>Monthly on the same date</option>
        </select>
      </label>
      <label>Total dates if repeating (including the first)
        <input type="number" name="count" min="2" max="52" value="${escapeHtml(read('count', 4))}">
      </label>
      <p class="muted">Each date can be edited or cancelled separately. Monthly events skip months without that date.</p>`}
      <label for="location">Location</label>
      <input id="location" name="location" type="text" maxlength="300" autocomplete="off" value="${escapeHtml(read('location', event?.location))}" placeholder="e.g. St Mary's Church hall">
      <label for="description">Description</label>
      <textarea id="description" name="description" rows="4" maxlength="2000" style="width:100%;padding:.6rem .75rem;border:1px solid #c9c2b0;border-radius:8px;font-size:1rem;font-family:inherit">${escapeHtml(read('description', event?.description))}</textarea>
      <button type="submit">${event ? 'Save changes' : 'Add event'}</button>
      <button type="submit" name="action" value="preview">Preview event</button>
    </form>`;
}

/** Human text for the PRG error params used by /events/manage. */
function eventErrorText(code) {
  switch (code) {
    case 'title-required': return 'Please give the event a title.';
    case 'starts-invalid': return 'Enter a valid UK start date and time. Check the clock change in March.';
    case 'ends-invalid': return 'The end date/time is invalid — check the format.';
    case 'ends-before-starts': return 'The end time must be after the start time.';
    case 'organiser': return 'Choose a published listing in this village.';
    case 'series-organiser': return 'Keep the current organiser when editing multiple dates.';
    case 'repeat': return 'Choose 2–52 dates and check that every time exists across the UK clock change.';
    case 'missing-id': return 'That action was missing a valid event id.';
    default: return `Something went wrong (${escapeHtml(code)}).`;
  }
}

/* ---------- shared render helpers ---------- */

function formatEventWhen(utc) {
  const d = formatUkDate(utc);
  const t = formatUkTime(utc);
  return d && t ? `${d}, ${t}` : d || t;
}

/** PR-4: shared page shell wrapper. headMeta/feedHref pass through to layout() (SEO/OG + RSS discovery). */
function htmlPage(title, body, { headMeta = '', feedHref = '', status = 200 } = {}) {
  return new Response(layout({ title, body, headMeta, feedHref }), { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

function invalidForm() {
  return htmlPage('Invalid form', '<h1>Invalid form</h1><p>Return to the form and submit it again.</p>', { status: 400 });
}

function missingPage(kind) {
  const title = kind + ' not found';
  return htmlPage(title, `<h1>${title}</h1>
    <p>This page may have moved or been removed.</p>
    <p><a href="/">Village home</a> · <a href="/events">Events calendar</a></p>`, { status: 404 });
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

function redirect(path) {
  return new Response(null, { status: 302, headers: { Location: path } });
}
