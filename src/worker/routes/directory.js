/**
 * Apex landing page - Worker-rendered village directory (Phase 6; warm theme restored).
 *
 * Renders the complete landing document itself - head + the warm & rural /styles.css theme
 * (public/styles.css, served asset-first) - so the homepage keeps its graphics-rich look:
 * sticky brand header, hero frieze, badge pill, card grid, steps and footer. Village cards
 * stay D1-driven with published-listing counts and server-side ?q= search by name or postcode. Same
 * EXIT_PLAN.md rules as the rest of the app: plain SQL through lib/db.js, no CF-specific
 * APIs. layout() (lib/html.js) still shells every other page; the landing intentionally
 * opts out so it can keep its own theme.
 *
 * Wired in index.js for path '/' on apex hosts only - village subdomains never reach here
 * (handleVillageHost answers <slug>.villagehub.uk/ first and returns a Response).
 */
import { getSessionEmail } from '../lib/auth.js';
import { accountProfile, directoryVillages, hasVillage, onboardingVillages } from '../lib/db.js';
import { approximateLocation, nearestFirst, postcodeDistrict, reordered } from '../lib/location.js';
import { contactLink, escapeHtml, layout } from '../lib/html.js';
import { villageDomain, villageHref } from '../lib/village.js';
import { pageTrail } from '../lib/navigation.js';
import { COUNTIES, countyName } from '../lib/counties.js';
import { residentHome } from './residents.js';

function cardName(name) {
  // Preserve intentional mixed case and acronyms.
  return escapeHtml(name === name.toLowerCase() ? name.replace(/(^|[ -])\p{Ll}/gu, s => s.toUpperCase()) : name);
}

function activity(count) {
  return Number(count) ? Number(count) + ' published ' + (Number(count) === 1 ? 'listing' : 'listings')
    : 'Be the first to suggest a listing';
}

function summary(v) {
  const text = Array.from((v.description || '').trim());
  return text.length ? '<p>' + escapeHtml(text.slice(0, 160).join('')) + (text.length > 160 ? '…' : '') + '</p>' : '<p>Explore local news, events and groups.</p>';
}

function countiesFor(villages) {
  const counts = new Map();
  for (const v of villages) counts.set(v.county, (counts.get(v.county) || 0) + 1);
  return COUNTIES.filter(c => counts.has(c.slug)).sort((a,b) => a.name.localeCompare(b.name))
    .map(c => `<a class="back-link" href="/${c.slug}">${escapeHtml(c.name)} (${counts.get(c.slug)})</a>`).join(' ');
}

export async function handleCounties(request, env, county) {
  if (!['GET','HEAD'].includes(request.method)) return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  const url = new URL(request.url);
  const villages = county ? await directoryVillages(env, '', '', county.slug) : await onboardingVillages(env);
  const title = county ? 'Villages in ' + county.name : 'Browse by county';
  const links = [['/', 'Village Hub']];
  if (county) links.push(['/counties', 'Counties']);
  const results = county ? villages.map(v => `<article class="card">
    <h2><a class="back-link" href="${villageHref(v, url, env)}">${cardName(v.name)}</a></h2>
    ${summary(v)}<p>${activity(v.listing_count)}</p></article>`).join('') :
    countiesFor(villages);
  const body = `${pageTrail(links, title)}<h1>${escapeHtml(title)}</h1>
    ${county ? '' : '<p>Choose a county to see its villages. The number shows how many have joined.</p>'}
    ${results ? county ? results : `<nav class="manage-nav" aria-label="Counties">${results}</nav>` : '<p>No villages listed here yet.</p>'}
    <p><a class="back-link" href="/#villages">Find a village</a> or <a class="back-link" href="/request-village">request your village</a>.</p>`;
  const canonical = url.origin + '/' + (county?.slug || 'counties');
  const headMeta = `<link rel="canonical" href="${escapeHtml(canonical)}">${results ? '' : '<meta name="robots" content="noindex">'}`;
  return new Response(layout({ title, body, headMeta }), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

/**
 * GET / (apex host) - hero + search form + one card per live village, ordered by name.
 * ?q=<term> filters cards on village name/slug (literal-escaped LIKE) or postcode district.
 */
export async function handleDirectory(request, env) {
  const email = await getSessionEmail(request, env);
  const personal = await residentHome(env, email, new URL(request.url));
  const url = new URL(request.url);
  const q = String(url.searchParams.get('q') || '').trim().slice(0, 100);

  // Every live village with its published-listing count. A search matches the name or slug,
  // and a postcode matches villages covering its district. Only the district reaches the query.
  const found = await directoryVillages(env, q, postcodeDistrict(q));
  // While browsing, nearer villages come first when the host offers a rough location. It only
  // orders the list and is never stored.
  const villages = q ? found : nearestFirst(found, approximateLocation(request));
  const nearby = !q && reordered(found, villages);
  // Residents, owners and editors already belong to a village, so only accounts with no
  // village at all are offered Find My Village.
  const member = email ? await hasVillage(env, email) : false;
  // The menu shows the account's display name, never its email address.
  const name = email ? (await accountProfile(env, email))?.display_name : '';
  const who = escapeHtml(name || 'a Village Hub member');

  const domain = villageDomain(env);
  const home = escapeHtml((env.DEPLOYMENT_ENV === 'production' ? 'https://' + domain : url.origin) + '/');

  // One warm-themed card per live village. The name links to the village's address and the
  // count line stays close after each href (smoke-directory scans a 300-char window).
  const cards = villages.map((v) => `
          <article class="card village-card">
            <h3><a href="${villageHref(v, url, env)}">${cardName(v.name)}</a></h3>
            ${v.county ? `<p class="village-county">${escapeHtml(countyName(v.county))}</p>` : ''}
            ${summary(v)}
            <p>${activity(v.listing_count)}</p>
          </article>`).join('');

  const ctaCard = `
          <article class="card village-card cta-card">
            <h3>Your village here</h3>
            <p>Give your community a home for local listings and events.</p>
            <a class="btn btn-green" href="/request-village">Request your village</a>
          </article>`;

  // Keep the match count next to the results after the jump.
  const note = q
    ? `${villages.length === 1 ? '1 village matches' : `${villages.length} villages match`} “${escapeHtml(q)}”.`
    : 'Choose a village to see local news, events and listings.';
  const banner = q && !cards
    ? '<div class="banner err">No villages match that search - try a shorter term or the first half of your postcode, or <a href="/request-village">request your village</a>.</div>'
    : '';
  const hints = [
    nearby ? 'Nearer villages are listed first, based on the rough area of your internet connection. We do not store it.' : '',
    email && !member ? '<a href="/manage?home-village=1">Find My Village</a>' : '',
  ].filter(Boolean).map(text => `<p class="results-summary">${text}</p>`).join('');
  // Signed in: a person icon opens the account menu (plain <details>, no script). Signed out: Sign in.
  const accountMenu = email ? `<details class="account-menu">
        <summary aria-label="Account menu. Signed in as ${who}" title="Signed in as ${who}">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><circle cx="12" cy="8" r="4.2" fill="currentColor"/><path d="M3.5 21c.6-4.6 4.1-7.4 8.5-7.4s7.9 2.8 8.5 7.4z" fill="currentColor"/></svg>
        </summary>
        <div class="account-panel">
          <p>Signed in as <strong>${who}</strong></p>
          ${name ? '' : '<a href="/manage?account=1#my-account">Set display name</a>'}
          ${member ? '' : '<a href="/manage?home-village=1">Find My Village</a>'}
          <a href="/manage">Manage</a>
          <form method="post" action="/api/auth/logout"><button class="btn btn-green" type="submit">Sign out</button></form>
        </div>
      </details>` : '<a class="btn btn-green account-link" href="/manage?home=1">Sign in</a>';
  // Complete standalone landing document - the warm theme lives in public/styles.css (served
  // asset-first at /styles.css). Head metadata is carried over from the former static page so
  // search/social previews don't change; body structure mirrors it section-for-section, with the
  // village grid now D1-driven and the hero search wired to server-side ?q= filtering.
  const html = `<!doctype html>
<html lang="en-GB">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>Village Hub - every village deserves a hub</title>
  <meta name="description" content="Village Hub is a free, open source community page for villages including Tideswell. Find local clubs, pubs, groups and services in one place.">
  <link rel="canonical" href="${home}">
  <meta property="og:title" content="Village Hub">
  <meta property="og:description" content="A free, community-owned home page for your village. Open source (AGPL-3.0).">
  <meta property="og:type" content="website">
  <meta property="og:url" content="${home}">
  <meta property="og:image" content="https://villagehub.uk/img/og-villagehub.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:image" content="https://villagehub.uk/img/og-villagehub.png">
  <meta name="theme-color" content="#2d5a3d">
  <link rel="icon" href="/img/favicon.png" type="image/png">
  <link rel="apple-touch-icon" href="/img/apple-touch-icon.png">
  <link rel="stylesheet" href="/styles.css">
</head>
<body>
  <a class="skip-link" href="#top">Skip to content</a>
  <header class="site-header">
    <div class="wrap header-inner">
      <a class="brand" href="#top" aria-label="Village Hub home">
        <img class="brand-mark" src="/img/logo-mark.png" width="44" height="44" alt="" aria-hidden="true">
        <span>Village<b>Hub</b></span>
      </a>
      <nav aria-label="Main">
        <a href="#villages">Find your village</a>
        <a href="#how">How it works</a>
        <a href="https://github.com/Village-hub/villagehub">GitHub</a>
        <a class="btn btn-honey" href="/request-village">Add your village</a>
      </nav>
      ${accountMenu}
    </div>
  </header>

  <main id="top">
    ${personal}
    <section class="${personal ? 'resident-search' : 'hero'}">
      <div class="wrap">
        ${personal ? '' : '<h1>Every village deserves a hub</h1>'}
        <label class="search-label" for="q">Find your village by name or postcode</label>
        <form class="search" action="/#villages" method="get" role="search">
          <input id="q" name="q" type="search" value="${escapeHtml(q)}" placeholder="Village name or postcode…" autocomplete="off">
          <button class="btn btn-green" type="submit">Search</button>
        </form>
        <p class="note"><a href="#villages">${q ? 'View results' : 'Browse villages'} <span aria-hidden="true">↓</span></a></p>
        ${personal ? '' : `<p class="lede">Village Hub is a free, community-owned home page for your village - linking the groups, clubs, pubs and people that make it tick.</p>
        <p class="badge">Open source · AGPL-3.0 · Free for communities</p>`}
      </div>
      <img class="hero-art" src="/img/hero-village.webp" width="1493" height="640" alt="" aria-hidden="true">
    </section>

    <section id="villages" class="section" tabindex="-1">
      <div class="wrap">
        <h2>Find your village</h2>
        <p class="results-summary">${note}${q ? ' <a href="/#villages">Show all villages</a>' : ''}</p>
        ${hints}
        <nav class="county-links" aria-label="Browse by county"><a href="/counties">Browse by county</a>
          ${!q && new Set(found.map(v => v.county)).size <= 6 ? countiesFor(found) : ''}</nav>
        ${banner}
        <div class="card-grid">
          ${cards}
          ${ctaCard}
        </div>
      </div>
    </section>

    <section id="how" class="section alt">
      <div class="wrap">
        <h2>How Village Hub works</h2>
        <div class="card-grid">
          <article class="card step">
            <span class="step-num">1</span>
            <h3>Claim your village</h3>
            <p>Request your village and choose its county. The page goes live at <span class="slug">${escapeHtml(domain)}/yourcounty/yourvillage</span>.</p>
          </article>
          <article class="card step">
            <span class="step-num">2</span>
            <h3>Manage your listings</h3>
            <p>A self-serve management section lets village owners add clubs, pubs &amp; restaurants and community groups, run the events calendar and post to the village feed.</p>
          </article>
          <article class="card step">
            <span class="step-num">3</span>
            <h3>Free &amp; open source</h3>
            <p>Built on free-tier infrastructure so communities pay nothing, and licensed AGPL-3.0 so the platform stays community-owned forever.</p>
          </article>
        </div>
        <div class="strip">
          <h3>Running a business or group?</h3>
          <p>Find your village and choose “Claim this listing” on an unclaimed entry. If your organisation is missing, sign in and suggest a listing.</p>
        </div>
      </div>
    </section>

    <section id="open-source" class="section">
      <div class="wrap center">
        <h2>Built in the open</h2>
        <p class="lede">Village Hub is developed on GitHub. Pick a checkbox from the roadmap, fix a bug, or suggest a feature - every contribution keeps villages free.</p>
        <a class="btn btn-green" href="https://github.com/Village-hub/villagehub">Contribute on GitHub</a>
      </div>
    </section>
  </main>

  <footer class="site-footer">
    <div class="wrap footer-inner">
      <p>© 2026 Village Hub · Licensed AGPL-3.0</p>
      <nav aria-label="Footer">
        <a href="/help">Help</a>
        <a href="/help#contact">Report a problem</a>
        <a href="/privacy">Privacy</a>
        ${contactLink(env)}
        <a href="https://github.com/Village-hub/villagehub">GitHub</a>
        <a href="https://github.com/Village-hub/villagehub/blob/main/project.md">Roadmap</a>
        <a href="https://github.com/Village-hub/villagehub/blob/main/CONTRIBUTING.md">Contributing</a>
      </nav>
    </div>
  </footer>
  <script src="/app.js" defer></script>
</body>
</html>`;

  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' },
  });
}
