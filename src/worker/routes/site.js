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
import { hubHome, pageTrail } from '../lib/navigation.js';
import { villagePath } from '../lib/village.js';

/** The request's own origin - privacy page and robots/sitemap stay host-agnostic. */
function siteOrigin(request) {
  return new URL(request.url).origin;
}

export function handleHelp(request, env) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  const home = hubHome(new URL(request.url), env);
  const body = `${pageTrail([[home, 'Village Hub']], 'Help')}
    <h1>Help centre</h1>
    <nav class="manage-nav" aria-label="Help topics">
      <a href="#residents">Residents</a><a href="#sign-in">Sign in</a><a href="#rss">RSS feeds</a>
      <a href="#listings">Businesses and groups</a><a href="#owners">Village owners</a>
      <a href="#saved">My weekend</a><a href="#saved-searches">Saved searches</a>
      <a href="#favourite-updates">Updates from favourites</a><a href="#volunteering">Ways to help</a>
      <a href="#contact">Report a problem</a>
    </nav>
    <section class="card" id="residents"><h2>Find a village or event</h2>
      <p><a href="${escapeHtml(home)}#villages">Find a village</a> by name or postcode, or <a href="${escapeHtml(home)}counties">browse by county</a>. You can read public pages without an account.</p>
      <p>Open Businesses or Clubs &amp; groups. Access and facilities shows places that have confirmed every option you tick. A missing facility may simply be unrecorded.</p>
      <p>Choose Events for the calendar. Save event keeps a private bookmark in <a href="/manage?saved=1">Saved items</a>. If you have joined a village, your homepage shows changes to saved plans. Dismiss an update to keep the event saved and see future changes. Add to my calendar downloads a copy. Subscribe in your calendar app to get updates.</p>
      <p>To print an agenda, choose a month or date range, then print from your browser. If the list spans several pages, print each separately. Look for Cancelled beside a date before travelling.</p>
      <p>When weekly emails are available, open <a href="/manage?residents=1#residents">My villages</a> to preview an update for a joined village. Subscribe from the preview for one village or choose Stop weekly emails. Empty weeks are skipped.</p>
      <h3 id="rss">Follow news in an RSS reader</h3>
      <p>At the bottom of a village page, copy the RSS feed link. Paste it into the subscribe box in your RSS reader. It checks for new public posts and events automatically. A browser may show raw XML when you open the feed directly.</p>
      <p>Joining brings updates to your homepage. It gives no management access. In <a href="/manage?residents=1#residents">My villages</a>, choose Leave village to review what will change. Confirm by selecting Leave with the village name, or close the details to stay.</p></section>
    <section class="card" id="saved"><h2>My weekend and saved items</h2>
      <p>Removed a favourite or event by mistake? If you removed it in <a href="/manage?saved=1">Saved items</a>, choose Undo removal on the same page within five minutes. This also restores your mute choice or event update history. Deleted searches cannot be restored.</p>
      <p>Open <a href="/manage?weekend=1">My weekend</a> to see events in villages you have joined. Check for overlapping saved events. Downloading the calendar includes saved events across those villages, even when you filter the view. Cancelled events are left out.</p>
      <h3 id="saved-searches">Saved searches</h3>
      <p>Looking for somewhere dog friendly with parking? Choose both facilities in the village directory, search and select Save this search. Choose up to five villages. Reopen the search in <a href="/manage?saved=1#searches">Saved searches</a> to see new matches.</p>
      <p>Choose Delete beside a search, then Delete search to remove its filters and match history. Your favourites and saved events stay in Saved items. <a href="/privacy#saved-data">What we save about your searches</a></p>
      <h3 id="favourite-updates">Updates from favourites</h3>
      <p>Choose Add to favourites on a business or group page. In <a href="/manage?saved=1#favourites">Saved items</a>, expand Updates from favourites to see posts, closures and events. Mute updates keeps the favourite. Choose Unmute updates to see it here again.</p>
    </section>
    <section class="card" id="volunteering"><h2>Ways to help</h2>
      <p>Choose Ways to help on a village page. Check the date and time commitment, then contact the group directly. To flag a problem, choose Report this request by email. Review the draft and send it from your email app.</p>
      <p>If you manage a published group, choose Ask for volunteers in <a href="/manage?section=business">Businesses and groups</a>. Use a public contact page. You can have one request at a time, up to 90 days ahead. Choose Withdraw request to take it down early.</p>
      <p>When a monthly challenge appears above the village feed, check the directory before suggesting a missing listing. The total counts distinct names added this month while published. Only you see your thank-you.</p>
    </section>
    <section class="card" id="sign-in"><h2>Sign in without a password</h2>
      <p><a href="/manage">Sign in</a> with your email address. Open the newest link and confirm the address shown. A link works once. If it expires, request a fresh link. Check junk mail and the spelling of your address first.</p>
      <p>Use the browser where you confirmed the link. Never forward it. Sign out on shared devices.</p></section>
    <section class="card" id="listings"><h2>Businesses and groups</h2>
      <p>Search your village first. If you represent an existing organisation, open its page and choose Claim this listing if available. If someone else manages it, contact us below.</p>
      <p>For a new place, sign in and choose Suggest a listing. Only publish phone numbers and addresses meant for everyone. Leave someone else's listing unclaimed. A volunteer may review it before it appears.</p>
      <p>Choose Suggest a correction under About to email Village Hub without signing in. Include only public information.</p>
      <p>When editing your listing, open Listing checklist to find optional details. Opening times use UK time. Refresh the page to update the closing countdown.</p>
      <details><summary>Keep your public page up to date</summary>
        <p>Save your changes and check the public page. Confirm published details means an owner checked them. It does not certify the organisation. The badge lasts up to 180 days. Check My businesses and groups for a reminder in the last 30 days.</p>
        <p>Use Cover photo and logo to add a square logo you have permission to share. For a temporary closure, enter the dates under regular opening hours and leave the special times empty.</p>
        <p>For a group with weekly times, choose Add a meeting. Review four weeks of meetings before publishing. Repeat to extend the calendar. The review identifies missing dates and skips published or cancelled ones. Use Cancel this date to tell visitors if a meeting is off. Restore date reinstates it as a standalone event.</p>
      </details>
      <p>To invite neighbours, open Share this village. Choose WhatsApp or Share. If your device has no sharing menu, Share copies the link or shows it for you to copy. Search terms and filters stay private.</p></section>
    <section class="card" id="owners"><h2>Village owners</h2>
      <p>Start with the Village dashboard and owner checklist. Villages with the most waiting decisions appear first. Review the oldest suggestions first and use Recent activity to check decisions.</p>
      <p>Check the county and village before editing. To start a new community, <a href="${escapeHtml(home)}request-village">request a village</a>. Similar names may need a Site Owner to review them.</p>
      <ol><li>Open <a href="/manage?section=village">Village admin</a> and select your village. Ask a Site Owner to correct the county if needed.</li>
      <li>Open Welcome and local resources. Add a short description for the village page, a welcome message and useful public links.</li>
      <li>Check the public page while signed out. Review listing suggestions, check for duplicates and leave unclaimed businesses available to their owners.</li></ol></section>
    <section class="card" id="contact"><h2>Report a problem</h2>
      <p>Email ${contactLink(env)} with the public page address, what you expected and what happened. Do not include sign-in links or private account details.</p>
      <a class="back-link" href="/privacy">Privacy notice</a></section>`;
  return new Response(layout({ title: 'Help centre', body }), {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

/* ---------- /privacy ---------- */

export async function handlePrivacy(request, env) {
  const body = `
    <h1>Privacy notice</h1>
    ${env.COVERS && env.decodeCover ? '<p>The browser crops your photo before sending it. Cloudflare R2 stores covers and square logos. Their descriptions and images are public while the listing is published. Covers and logos stay with the listing after ownership changes or account deletion. Replacing or removing a cover requests deletion of the old file. Contact us to report a photo.</p>' : ''}
    <p>When you join a village we count your membership publicly without listing your name. Joining does not verify your address. We use your joined villages and optional home choice to personalise your homepage. Your choices, favourites and saved events are private to your account. If you opt into weekly email, we store the village and sign-up time and use your sign-in address for delivery. Stop in My villages to remove the subscription. Leaving a village removes that membership, its home setting and any weekly subscription. Saved items stay until removed or the item is deleted. You can manage these choices in <a href="/manage?residents=1#residents">My villages and saved items</a>. Deleting your account clears all of them.</p>
    <p>Village Hub runs a community directory. For questions about your information or to make a request, email ${contactLink(env)}.</p>

    <section class="card">
      <h2>What we collect and who sees it</h2>
      <p>Choose a display name in My account. New and edited reviews use that name. Without one, you must agree to show your sign-in email publicly before publishing. Setting a name replaces any email shown on your reviews. Clearing the name does not expose your email on existing reviews.</p>
      <p>Only you can see your contribution totals. We link signed-in suggestions to your account even when you leave a page unclaimed.</p>
      <p>If you choose to connect GitHub, we ask GitHub to verify your account and count public activity in the Village Hub repository. We keep your GitHub ID, username, counts and last refresh time. We do not store the access token. Unlinking removes this data from Village Hub. You can also revoke access in your GitHub settings. Deleting your account removes your profile, reviews, suggestion credit and GitHub link.</p>
      <p>A contributor badge is separate. If you request one, Site Owners see your submitted GitHub username to check your contribution. We keep the username while the request or badge is active. You can withdraw a pending request or hide an approved badge in My account. Only the badge label appears on named reviews when you choose to show it. Declining, revoking or deleting the account removes the badge record.</p>
      <p>Your review byline, rating, text and date are public. Leaving a village keeps existing reviews. You can remove your own reviews, and deleting your account deletes them. Page owners can flag reviews. Village and site owners can assess reports, hide reviews or restore them on pages they do not own.</p>
      <p>Anyone can read published listings, posts, group pages and events. Contact details you include in public text may also appear in feeds and calendars. We keep the email address associated with each village post for moderation. The village feed and RSS omit it from the byline.</p>
      <p>We use your email to send sign-in links and manage your account, roles, submissions and village requests. Moderators see information needed to review requests. Other owners of a listing can see your email. We record administrative decisions, including who made them, to resolve disputes.</p>
      <p>Village and site owners can enter a private contact email for an unclaimed listing. A matching verified email can claim it. Other requests share the claimant’s email with the owners reviewing the claim. The contact is removed when ownership is assigned. Requests close on a decision, assignment or archive. Deleting your account removes your pending claims and matching contact addresses. Administrative records remain.</p>
      <p>You can choose a home village after signing in. This joins the village. Only the number of residents is public, never who they are. It gives you no extra permissions, and you can change or remove it in <a href="/manage?home-village=1">Manage</a>. Searching by postcode uses only the first half to find villages, and we do not save it. When you browse the directory we may list nearer villages first, using the rough area your internet provider reports for your connection. That area is often a nearby town. We use it for that page only and never store it.</p>
      <p>For each saved event we keep its time, venue and cancellation status as of your save or last dismissed update. This lets us show changes privately on your homepage. Removing the save clears those details from the database. When you remove an event or favourite in Saved items, the page holds the previous event details or mute choice in a private form so you can undo the removal for five minutes in the same session.</p>
      <p id="saved-data">Saved searches are private. For each search we store your terms, filters, chosen villages and the listing numbers from its two most recent runs so we can highlight new matches. Choose Delete in <a href="/manage?saved=1#searches">Saved searches</a> to clear those details for that search. This leaves your other searches, favourites and saved events unchanged. We store mute choices with your favourites. Deleting your account clears both searches and favourites.</p>
      <p>Volunteer requests show the group, task, date, time commitment and contact link publicly. They disappear after the requested date in UK time. An expired record can remain until the group replaces it or the listing is deleted. Deleting your personal account does not remove a group request. Withdraw the request first if needed. Reporting opens an email draft with the request link and reference. Sending it shares your email address with us.</p>
      <p>Recently viewed is off by default. If you turn it on, this tab remembers up to five listing or event numbers per village. Opening the list sends those numbers to Village Hub to check which pages are still public. Clear empties the list. Turn off also stops remembering pages in that village. Signing out in this tab clears its lists for all villages.</p>
      <p>Cloudflare hosts the site and database. In production, Brevo processes your email address to deliver sign-in links, review alerts to owners and decisions on listings and ownership claims. We use a sign-in cookie and no advertising or analytics cookies. If you hide the My villages tip, a preference cookie remembers that choice on this browser for one year.</p>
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
  // Village addresses come from D1 at request time - a newly approved village appears in the
  // sitemap immediately, no deploy needed. Suspension also removes a village from discovery.
  const villages = await getAll(env, `SELECT slug, county, place FROM villages WHERE status = 'active' ORDER BY county, place, slug`, []);

  const urls = [
    { loc: `${origin}/`, priority: '1.0' },
    { loc: origin + '/counties', priority: '0.7' },
    ...Array.from(new Set(villages.map(v => v.county).filter(Boolean)), county => ({ loc: origin + '/' + county, priority: '0.7' })),
    ...villages.map((v) => ({ loc: origin + villagePath(v), priority: '0.8' })),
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
  const body = env.uatPreview ? 'User-agent: *\nDisallow: /\n' : `User-agent: *
Allow: /

Sitemap: ${siteOrigin(request)}/sitemap.xml
`;
  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=86400' },
  });
}
