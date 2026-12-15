/**
 * Site-level public routes available on every host (PR-4 launch readiness).
 *
 * - GET /privacy     — plain-English privacy notice. Explains what is stored and why, the
 *                      self-service erasure flow (/manage → danger zone) and how to reach a
 *                      human. Deliberately host-agnostic: identical copy on apex and village
 *                      subdomains (no per-village legal text — that's a post-launch decision).
 * - GET /sitemap.xml — every public URL, built from D1 at request time so new villages appear
 *                      without a deploy. Hosts are derived from the request itself (works on
 *                      apex + village subdomains) and village URLs use VILLAGE_DOMAIN
 *                      (lib/village.js), never CF-specific APIs (EXIT_PLAN rule 2).
 * - GET /robots.txt  — allows everything, points at the sitemap.
 */
import { getAll } from '../lib/db.js';
import { layout, escapeHtml } from '../lib/html.js';
import { villageDomain } from '../lib/village.js';

/** The request's own origin — privacy page and robots/sitemap stay host-agnostic. */
function siteOrigin(request) {
  return new URL(request.url).origin;
}

/**
 * Absolute URL for a village's subdomain, honouring the local-dev *.localhost convention
 * (same rule as routes/directory.js villageHref()): dev hosts render slug.localhost links so
 * they're clickable in a browser; production renders the real VILLAGE_DOMAIN.
 */
function villageUrl(slug, hostname, env) {
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.localhost')) {
    return `http://${slug}.localhost`;
  }
  return `https://${slug}.${villageDomain(env)}`;
}

/* ---------- /privacy ---------- */

export async function handlePrivacy(request, env) {
  const body = `
    <h1>Privacy notice</h1>
    <p class="muted">Village Hub is a small, community-run directory. We keep data collection to the minimum needed for it to work.</p>

    <section class="card">
      <h2>What we store</h2>
      <ul style="padding-left:1.2rem;margin:.5rem 0">
        <li><strong>Your email address</strong> — only when you sign in (magic link) or submit content. It identifies your account and any listings, events or posts you create.</li>
        <li><strong>A session cookie</strong> — a random token that keeps you signed in. Nothing else is tracked: no analytics scripts, no advertising, no third-party cookies.</li>
        <li><strong>Content you publish</strong> — listings, events and feed posts are public by design; they may show your email as the author where the village displays it.</li>
      </ul>
    </section>

    <section class="card">
      <h2>Why we store it</h2>
      <p>Solely to run the service: sign you in, attribute content you create, and let village moderators manage their own pages. We do not sell data or share it with advertisers.</p>
    </section>

    <section class="card">
      <h2>Your controls</h2>
      <ul style="padding-left:1.2rem;margin:.5rem 0">
        <li><strong>Erase your account yourself:</strong> sign in, open <a href="/manage">Manage</a>, and use the danger zone to permanently erase your identity, memberships and listing ownership. This cannot be undone.</li>
        <li><strong>Sign out:</strong> ends your session on this device.</li>
      </ul>
    </section>

    <section class="card">
      <h2>Questions</h2>
      <p>Ask any village's moderators, or the Site Owner via the contact details on the start page. We aim to answer within a few days.</p>
    </section>

    <p><a href="/">← Village Hub home</a></p>`;

  return new Response(layout({ title: 'Privacy', body }), {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

/* ---------- /sitemap.xml ---------- */

export async function handleSitemap(request, env) {
  const origin = siteOrigin(request);
  // Village slugs come from D1 at request time — a newly approved village appears in the
  // sitemap immediately, no deploy needed. Only published villages are listed (the app has
  // no draft/published flag yet; every row in `villages` is live).
  const villages = await getAll(env, `SELECT slug FROM villages ORDER BY slug ASC`, []);

  const urls = [
    { loc: `${origin}/`, priority: '1.0' },
    ...villages.map((v) => ({ loc: villageUrl(v.slug, new URL(request.url).hostname, env), priority: '0.8' })),
  ];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${escapeHtml(u.loc)}</loc><priority>${u.priority}</priority></url>`).join('\n')}
</urlset>
`;

  return new Response(xml, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  });
}

/* ---------- /robots.txt ---------- */

export async function handleRobots(request, env) {
  const body = `User-agent: *
Allow: /

Sitemap: ${siteOrigin(request)}/sitemap.xml
`;
  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=86400' },
  });
}