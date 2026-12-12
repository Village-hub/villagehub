/**
 * Apex landing page — Worker-rendered village directory (Phase 6).
 *
 * Replaces the former static public/index.html so the homepage lists live villages from D1
 * instead of hard-coded cards, and gains a working ?q= search. Same EXIT_PLAN.md rules as
 * the rest of the app: plain SQL through lib/db.js, no CF-specific APIs, HTML via the shared
 * layout() shell (lib/html.js).
 *
 * Wired in index.js for path '/' on apex hosts only — village subdomains never reach here
 * (handleVillageHost answers <slug>.villagehub.uk/ first and returns a Response).
 */
import { getAll } from '../lib/db.js';
import { layout, escapeHtml } from '../lib/html.js';
import { villageDomain } from '../lib/village.js';

/** User search term → SQLite LIKE pattern; %, _ and the escape char itself are made literal. */
function likePattern(term) {
  return `%${String(term).replace(/[%_\\]/g, (c) => '\\' + c)}%`;
}

/** Absolute URL for a village's subdomain, honouring the local-dev *.localhost convention. */
function villageHref(slug, hostname, env) {
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.localhost')) {
    return `http://${slug}.localhost`; // browsers resolve every *.localhost to loopback natively
  }
  return `https://${slug}.${villageDomain(env)}`;
}

/**
 * GET / (apex host) — hero + search form + one card per live village, ordered by name.
 * ?q=<term> filters cards on village name/slug via a literal-escaped LIKE (ESCAPE '\').
 */
export async function handleDirectory(request, env) {
  const url = new URL(request.url);
  const q = String(url.searchParams.get('q') || '').trim().slice(0, 100);

  // Directory query: every live village + its published-listing count. The WHERE fragment is a
  // fixed template — user input only ever arrives as bound parameters (no SQL injection surface).
  let where = '';
  const params = [];
  if (q) {
    where = `WHERE (v.name LIKE ? ESCAPE '\\' OR v.slug LIKE ? ESCAPE '\\')`;
    params.push(likePattern(q), likePattern(q));
  }
  const villages = await getAll(
    env,
    `SELECT v.slug, v.name, COUNT(l.id) AS listing_count
       FROM villages v
       LEFT JOIN listings l ON l.village_id = v.id AND l.status = 'published'
       ${where}
      GROUP BY v.id, v.slug, v.name
      ORDER BY v.name ASC`,
    params,
  );

  const domain = villageDomain(env); // 'villagehub.uk' by default; env-overridable for self-hosters
  const textInput = 'width:100%;padding:.6rem .75rem;border:1px solid #c9c2b0;border-radius:8px;font-size:1rem;background:#fff';

  const cards = villages.map((v) => `
      <article class="card" style="margin:.5rem 0">
        <h3 style="margin:0 0 .25rem"><a href="${villageHref(v.slug, url.hostname, env)}">${escapeHtml(v.name)}</a></h3>
        <p class="muted" style="margin:.15rem 0">${escapeHtml(v.slug)}.${escapeHtml(domain)}</p>
        <p style="margin:.35rem 0 .1rem">${v.listing_count} published ${Number(v.listing_count) === 1 ? 'listing' : 'listings'}</p>
      </article>`).join('');

  const ctaCard = `
      <article class="card" style="margin:.5rem 0;border-style:dashed">
        <h3 style="margin:0 0 .25rem">Your village here</h3>
        <p style="margin:.25rem 0">Every village that signs up gets its own subdomain — <span class="muted">yourvillage.${escapeHtml(domain)}</span> — with a self-serve management section for listings.</p>
        <a href="/request-village" style="font-weight:700">Request your village →</a>
      </article>`;
  const body = `
    <section style="margin-bottom:2rem">
      <h1>Every village deserves a hub</h1>
      <p style="max-width:38rem">Village Hub is a free, community-owned home page for your village — linking the groups, clubs, pubs and people that make it tick. Open source (AGPL-3.0), built on free-tier infrastructure so communities pay nothing.</p>
      <form method="get" action="/" role="search" style="display:flex;gap:.5rem;margin:1rem 0;max-width:30rem">
        <label class="sr-only" for="q">Find your village</label>
        <input id="q" name="q" type="search" value="${escapeHtml(q)}" placeholder="Find your village…" autocomplete="off" style="flex:1;${textInput}">
        <button type="submit" style="margin-top:0">Search</button>
      </form>
      ${q ? `<p class="muted">${villages.length === 1 ? '1 village matches' : `${villages.length} villages match`} “${escapeHtml(q)}”.</p>` : ''}
    </section>

    <section aria-label="Village directory">
      <h2 style="margin-top:0">Find your village</h2>
      ${cards || (q ? '<div class="banner err">No villages match that search — try a shorter term, or request your own.</div>' : '')}
      ${ctaCard}
    </section>

    <section aria-label="How Village Hub works" style="margin-top:2rem">
      <h2>How Village Hub works</h2>
      <div style="display:grid;gap:.75rem">
        <article class="card" style="margin:.25rem 0">
          <h3 style="margin:0 0 .25rem">1 · Claim your village</h3>
          <p style="margin:.25rem 0">New villages request a subdomain. A Site Owner approves it, and the page goes live at <span class="muted">yourvillage.${escapeHtml(domain)}</span>.</p>
        </article>
        <article class="card" style="margin:.25rem 0">
          <h3 style="margin:0 0 .25rem">2 · Manage your listings</h3>
          <p style="margin:.25rem 0">A self-serve management section lets village owners add clubs, pubs &amp; restaurants and community groups, run the events calendar and post to the village feed.</p>
        </article>
        <article class="card" style="margin:.25rem 0">
          <h3 style="margin:0 0 .25rem">3 · Free &amp; open source</h3>
          <p style="margin:.25rem 0">Built on free-tier infrastructure so communities pay nothing, and licensed AGPL-3.0 so the platform stays community-owned forever.</p>
        </article>
      </div>
    </section>

    <footer style="margin-top:3rem;padding-top:1.5rem;border-top:1px solid #e3ddcf" class="muted">
      <a href="https://github.com/Village-hub/villagehub">GitHub</a> ·
      <a href="https://github.com/Village-hub/villagehub/blob/main/project.md">Roadmap</a> ·
      <a href="https://github.com/Village-hub/villagehub/blob/main/CONTRIBUTING.md">Contributing</a> ·
      © 2026 Village Hub · Licensed AGPL-3.0
    </footer>`;

  // SEO/social metadata carried over from the former static public/index.html (same values, so
  // search/social previews don't change when the landing moves behind the Worker).
  const headMeta = [
    '<meta name="description" content="Village Hub is a free, open source community page for villages — tideswell.villagehub.uk and beyond. Find local clubs, pubs, groups and services in one place.">',
    '<link rel="canonical" href="https://villagehub.uk/">',
    '<meta property="og:title" content="Village Hub">',
    '<meta property="og:description" content="A free, community-owned home page for your village. Open source (AGPL-3.0).">',
    '<meta property="og:type" content="website">',
    '<meta property="og:url" content="https://villagehub.uk/">',
    '<meta property="og:image" content="https://villagehub.uk/img/og-villagehub.png">',
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta name="twitter:card" content="summary_large_image">',
    '<meta name="twitter:image" content="https://villagehub.uk/img/og-villagehub.png">',
  ].join('\n');

  return new Response(layout({ title: 'Every village deserves a hub', body, headMeta }), {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}