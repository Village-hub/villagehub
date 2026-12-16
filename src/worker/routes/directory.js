/**
 * Apex landing page — Worker-rendered village directory (Phase 6; warm theme restored).
 *
 * Renders the complete landing document itself — head + the warm & rural /styles.css theme
 * (public/styles.css, served asset-first) — so the homepage keeps its graphics-rich look:
 * sticky brand header, hero frieze, badge pill, card grid, steps and footer. Village cards
 * stay D1-driven with published-listing counts and server-side ?q= LIKE search. Same
 * EXIT_PLAN.md rules as the rest of the app: plain SQL through lib/db.js, no CF-specific
 * APIs. layout() (lib/html.js) still shells every other page; the landing intentionally
 * opts out so it can keep its own theme.
 *
 * Wired in index.js for path '/' on apex hosts only — village subdomains never reach here
 * (handleVillageHost answers <slug>.villagehub.uk/ first and returns a Response).
 */
import { getSessionEmail } from '../lib/auth.js';
import { getAll } from '../lib/db.js';
import { contactLink, escapeHtml } from '../lib/html.js';
import { villageDomain } from '../lib/village.js';
import { isFacebookUrl } from '../lib/validate.js';

/** User search term → SQLite LIKE pattern; %, _ and the escape char itself are made literal. */
function likePattern(term) {
  return `%${String(term).replace(/[%_\\]/g, (c) => '\\' + c)}%`;
}

/** Absolute URL for a village's subdomain, honouring the local-dev *.localhost convention. */
function villageHref(slug, { hostname, port, protocol }, env) {
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.localhost')) {
    return `${protocol}//${slug}.localhost${port ? ':' + port : ''}`;
  }
  return `https://${slug}.${villageDomain(env)}`;
}

/**
 * GET / (apex host) — hero + search form + one card per live village, ordered by name.
 * ?q=<term> filters cards on village name/slug via a literal-escaped LIKE (ESCAPE '\').
 */
export async function handleDirectory(request, env) {
  const email = await getSessionEmail(request, env);
  const url = new URL(request.url);
  const q = String(url.searchParams.get('q') || '').trim().slice(0, 100);

  // Directory query: every live village + its published-listing count. The WHERE fragment is a
  // fixed template — user input only ever arrives as bound parameters (no SQL injection surface).
  let where = "WHERE v.status = 'active'";
  const params = [];
  if (q) {
    where += ` AND (v.name LIKE ? ESCAPE '\\' OR v.slug LIKE ? ESCAPE '\\')`;
    params.push(likePattern(q), likePattern(q));
  }
  const villages = await getAll(
    env,
    `SELECT v.slug, v.name, COUNT(l.id) AS listing_count, MAX(v.facebook_url) AS facebook_url
       FROM villages v
       LEFT JOIN listings l ON l.village_id = v.id AND l.status = 'published' AND l.archived_at IS NULL
       ${where}
      GROUP BY v.id, v.slug, v.name
      ORDER BY v.name ASC`,
    params,
  );

  const domain = villageDomain(env); // 'villagehub.uk' by default; env-overridable for self-hosters

  // One warm-themed card per live village. The name links to the village subdomain and the
  // count line stays close after each href (smoke-directory scans a 300-char window).
  const cards = villages.map((v) => `
          <article class="card village-card">
            <h3><a href="${villageHref(v.slug, url, env)}">${escapeHtml(v.name)}</a></h3>
            <p class="slug">${escapeHtml(v.slug)}.${escapeHtml(domain)}</p>
            <p>${Number(v.listing_count)} published ${Number(v.listing_count) === 1 ? 'listing' : 'listings'}${v.facebook_url && isFacebookUrl(v.facebook_url) ? ` · <a href="${escapeHtml(v.facebook_url)}" rel="noopener">Find us on Facebook</a>` : ''}</p>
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
    : 'Tideswell is our first village. More are joining soon.';
  const banner = q && !cards
    ? '<div class="banner err">No villages match that search — try a shorter term, or request your own.</div>'
    : '';
  // Complete standalone landing document — the warm theme lives in public/styles.css (served
  // asset-first at /styles.css). Head metadata is carried over from the former static page so
  // search/social previews don't change; body structure mirrors it section-for-section, with the
  // village grid now D1-driven and the hero search wired to server-side ?q= filtering.
  const html = `<!doctype html>
<html lang="en-GB">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>Village Hub — every village deserves a hub</title>
  <meta name="description" content="Village Hub is a free, open source community page for villages — tideswell.villagehub.uk and beyond. Find local clubs, pubs, groups and services in one place.">
  <link rel="canonical" href="https://villagehub.uk/">
  <meta property="og:title" content="Village Hub">
  <meta property="og:description" content="A free, community-owned home page for your village. Open source (AGPL-3.0).">
  <meta property="og:type" content="website">
  <meta property="og:url" content="https://villagehub.uk/">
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
        <img class="brand-mark" src="/img/logo-mark.png" width="28" height="28" alt="" aria-hidden="true">
        <span>Village<b>Hub</b></span>
      </a>
      <nav aria-label="Main">
        <a href="#villages">Find your village</a>
        <a href="#how">How it works</a>
        <a href="https://github.com/Village-hub/villagehub">GitHub</a>
        <a class="btn btn-honey" href="/request-village">Add your village</a>
      </nav>
      <a class="btn btn-green account-link" href="${email ? '/manage' : '/manage?home=1'}">${email ? 'Manage' : 'Sign in'}</a>
    </div>
  </header>

  <main id="top">
    <section class="hero">
      <div class="wrap">
        <p class="badge">Open source · AGPL-3.0 · Free for communities</p>
        <h1>Every village deserves a hub</h1>
        <p class="lede">Village Hub is a free, community-owned home page for your village — linking the groups, clubs, pubs and people that make it tick.</p>
        <form class="search" action="/#villages" method="get" role="search">
          <label class="sr-only" for="q">Find your village</label>
          <input id="q" name="q" type="search" value="${escapeHtml(q)}" placeholder="Find your village…" autocomplete="off">
          <button class="btn btn-green" type="submit">Search</button>
        </form>
        <p class="note"><a href="#villages">${q ? 'View results' : 'Browse villages'} <span aria-hidden="true">↓</span></a></p>
      </div>
      <img class="hero-art" src="/img/hero-village.webp" width="1493" height="640" alt="" aria-hidden="true">
    </section>

    <section id="villages" class="section" tabindex="-1">
      <div class="wrap">
        <h2>Find your village</h2>
        <p class="results-summary">${note}${q ? ' <a href="/#villages">Show all villages</a>' : ''}</p>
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
            <p>New villages request a subdomain. A Site Owner approves it, and the page goes live at <span class="slug">yourvillage.${escapeHtml(domain)}</span>.</p>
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
        <p class="lede">Village Hub is developed on GitHub. Pick a checkbox from the roadmap, fix a bug, or suggest a feature — every contribution keeps villages free.</p>
        <a class="btn btn-green" href="https://github.com/Village-hub/villagehub">Contribute on GitHub</a>
      </div>
    </section>
  </main>

  <footer class="site-footer">
    <div class="wrap footer-inner">
      <p>© 2026 Village Hub · Licensed AGPL-3.0</p>
      <nav aria-label="Footer">
        <a href="/privacy">Privacy</a>
        ${contactLink(env)}
        <a href="https://github.com/Village-hub/villagehub">GitHub</a>
        <a href="https://github.com/Village-hub/villagehub/blob/main/project.md">Roadmap</a>
        <a href="https://github.com/Village-hub/villagehub/blob/main/CONTRIBUTING.md">Contributing</a>
      </nav>
    </div>
  </footer>
</body>
</html>`;

  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' },
  });
}
