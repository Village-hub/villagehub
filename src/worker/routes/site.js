import { uatHost, villagePath } from '../lib/uat.js';
/**
 * Site-level public routes available on every host (PR-4 launch readiness).
 *
 * - GET /privacy     - plain-English privacy notice. Explains what is stored and why, the
 *                      self-service erasure flow (/manage → danger zone) and how to reach a
 *                      human. Deliberately host-agnostic: identical copy on apex and village
 *                      subdomains (no per-village legal text - that's a post-launch decision).
 * - GET /sitemap.xml - every public URL, built from D1 at request time so new villages appear
 *                      without a deploy. Hosts are derived from the request itself (works on
 *                      apex + village subdomains) and village URLs use VILLAGE_DOMAIN
 *                      (lib/village.js), never CF-specific APIs (EXIT_PLAN rule 2).
 * - GET /robots.txt  - allows everything, points at the sitemap.
 */
import { getAll } from '../lib/db.js';
import { contactLink, layout, escapeHtml } from '../lib/html.js';
import { villageDomain } from '../lib/village.js';

/** The request's own origin - privacy page and robots/sitemap stay host-agnostic. */
function siteOrigin(request) {
  return new URL(request.url).origin;
}

/**
 * Absolute URL for a village's subdomain, honouring the local-dev *.localhost convention
 * (same rule as routes/directory.js villageHref()): dev hosts render slug.localhost links so
 * they're clickable in a browser; production renders the real VILLAGE_DOMAIN.
 */
function villageUrl(slug, hostname, env) {
  if (hostname === uatHost) return 'https://' + uatHost + villagePath(slug);
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.localhost')) {
    return `http://${slug}.localhost`;
  }
  return `https://${slug}.${villageDomain(env)}`;
}

/* ---------- /privacy ---------- */

export async function handlePrivacy(request, env) {
  const body = `
    <h1>Privacy notice</h1>
    ${env.COVERS && env.decodeCover ? '<p>The browser crops your photo before sending it. Cloudflare R2 stores the cropped cover. Its description and image are public while the listing is published. Covers stay with the listing after ownership changes or account deletion. Replacing or removing a cover requests deletion of the old file. Contact us to report a photo.</p>' : ''}
    <p>When you join a village we count your membership publicly without listing your name. Joining does not verify your address. We use your joined villages and optional home choice to personalise your homepage. Your choices, favourites and saved events are private to your account. Leaving a village removes that membership and its home setting. Saved items stay until removed or the item is deleted. You can manage these choices in <a href="/manage?residents=1#residents">My villages and saved items</a>. Deleting your account clears all of them.</p>
    <p>Village Hub runs a community directory. For questions about your information or to make a request, email ${contactLink(env)}.</p>

    <section class="card">
      <h2>What we collect and who sees it</h2>
      <p>Choose a display name in My account. New and edited reviews use that name. Without one, you must agree to show your sign-in email publicly before publishing. Setting a name replaces any email shown on your reviews. Clearing the name does not expose your email on existing reviews.</p>
      <p>Only you can see your contribution totals. We link signed-in suggestions to your account even when you leave a page unclaimed.</p>
      <p>If you choose to connect GitHub, we ask GitHub to verify your account and count public activity in the Village Hub repository. We keep your GitHub ID, username, counts and last refresh time. We do not store the access token. Unlinking removes this data from Village Hub. You can also revoke access in your GitHub settings. Deleting your account removes your profile, reviews, suggestion credit and GitHub link.</p>
      <p>Your review byline, rating, text and date are public. Leaving a village keeps existing reviews. You can remove your own reviews, and deleting your account deletes them. Page owners can flag reviews. Village and site owners can assess reports, hide reviews or restore them on pages they do not own.</p>
      <p>Anyone can read published listings, posts, group pages and events. Contact details you include in public text may also appear in feeds and calendars. We keep the email address associated with each village post for moderation. The village feed and RSS omit it from the byline.</p>
      <p>We use your email to send sign-in links and manage your account, roles, submissions and village requests. Moderators see information needed to review requests. Other owners of a listing can see your email. We record administrative decisions, including who made them, to resolve disputes.</p>
      <p>Village and site owners can enter a private contact email for an unclaimed listing. A matching verified email can claim it. Other requests share the claimant’s email with the owners reviewing the claim. The contact is removed when ownership is assigned. Requests close on a decision, assignment or archive. Deleting your account removes your pending claims and matching contact addresses. Administrative records remain.</p>
      <p>You can choose a home village after signing in. This joins the village. Only the number of residents is public, never who they are. It gives you no extra permissions, and you can change or remove it in <a href="/manage?home-village=1">Manage</a>. Searching by postcode uses only the first half to find villages, and we do not save it. When you browse the directory we may list nearer villages first, using the rough area your internet provider reports for your connection. That area is often a nearby town. We use it for that page only and never store it.</p>
      <p>Cloudflare hosts the site and database. In production, Brevo processes your email address to deliver sign-in links, review alerts to owners and decisions on listings and ownership claims. We use a sign-in cookie and no advertising or analytics cookies.</p>
    </section>

    <section class="card">
      <h2>How long information stays</h2>
      <ul style="padding-left:1.2rem">
        <li>Single-use sign-in links expire after 15 minutes. We store a hash of the token. The signed session cookie contains your email, account ID and expiry and normally lasts 30 days. <a href="/manage">Sign out</a> to clear it.</li>
        <li>We count sign-in requests and listing submissions by IP address when available to limit abuse. Later sign-in requests clear used and expired links and prune counters from previous UTC days in batches. Records may remain longer when traffic is low.</li>
        <li>Your account remains until deleted. Published content, attribution, village requests and administrative records can still contain your email afterwards. They have no automatic deletion date. Earlier backups may also contain information removed from the live site.</li>
      </ul>
    </section>

    <section class="card">
      <h2>Your choices</h2>
      <p><strong>Erase your account yourself:</strong> open <a href="/manage">Manage</a> and use the danger zone to remove your sign-in account, home village, memberships and listing ownership. If you are the last Site Owner or the only owner of a village, appoint another owner first.</p>
      <p>Email ${contactLink(env)} to ask for a copy, correct or remove information, object to its use or request a restriction. Include the relevant page address and keep sign-in links private. You can also <a href="https://ico.org.uk/make-a-complaint/">raise a concern with the Information Commissioner’s Office</a>.</p>
    </section>

    <p><a href="/">← Village Hub home</a></p>`;

  return new Response(layout({ title: 'Privacy', body }), {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

/* ---------- /sitemap.xml ---------- */

export async function handleSitemap(request, env) {
  const origin = siteOrigin(request);
  // Village slugs come from D1 at request time - a newly approved village appears in the
  // sitemap immediately, no deploy needed. Suspension also removes a village from discovery.
  const villages = await getAll(env, `SELECT slug FROM villages WHERE status = 'active' ORDER BY slug ASC`, []);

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
