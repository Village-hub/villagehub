/**
 * /manage — gated management section.
 * Phase 4: shows the signed-in user's village memberships (auto-owner for
 * moderation_level='auto' villages). Phase 5 adds a Site Owner admin card
 * (village-request approval queue + Site Owner management) and per-owned-village
 * management cards (pending listing queue + moderation-level setting); feed
 * posting, pinning and the group editor arrive later in Phase 5.
 */
import { verifySession, parseCookies, SESSION_COOKIE, MAGIC_LINK_TTL_MINUTES } from '../lib/auth.js';
import { getAll } from '../lib/db.js';
import { isSiteOwner } from '../lib/roles.js';
import { layout, escapeHtml } from '../lib/html.js';
import { villageDomain } from '../lib/village.js';

export async function handleManage(request, env) {
  const url = new URL(request.url);
  const cookies = parseCookies(request.headers.get('cookie') || '');
  let email = null;
  try {
    email = await verifySession(env, cookies[SESSION_COOKIE]);
  } catch (err) {
    console.error('[manage] session verification failed:', err.message);
  }
  if (!email) return renderLogin(url);

  // Phase 4: list the villages this user belongs to (membership rows join via users.email).
  const memberships = await getAll(
    env,
    `SELECT v.slug, v.name, v.moderation_level, vm.role
       FROM village_members vm
       JOIN users u ON u.id = vm.user_id
       JOIN villages v ON v.id = vm.village_id
      WHERE u.email = ?
      ORDER BY v.name ASC`,
    [email],
  );
  // Phase 5: Site Owner admin data — pending village-request queue + current owners.
  let admin = null;
  if (await isSiteOwner(env, email)) {
    const pending = await getAll(
      env,
      `SELECT id, requested_slug, requested_name, contact_email, note, created_at
         FROM village_requests
        WHERE status = 'pending'
        ORDER BY created_at ASC`,
    );
    const owners = (await getAll(env, `SELECT email FROM users WHERE is_site_owner = 1 ORDER BY email`)).map(
      (r) => r.email,
    );
    admin = { pending, owners };
  }

  // Phase 5: pending listing queue for every village this user owns.
  const owned = memberships.filter((m) => m.role === 'owner');
  let pendingListings = [];
  if (owned.length) {
    pendingListings = await getAll(
      env,
      `SELECT v.slug AS village_slug, l.id, l.title, l.description, l.url, l.created_at
         FROM listings l
         JOIN villages v ON v.id = l.village_id
         JOIN village_members vm ON vm.village_id = v.id
         JOIN users u ON u.id = vm.user_id
        WHERE u.email = ? AND vm.role = 'owner' AND l.status = 'pending'
        ORDER BY l.created_at ASC`,
      [email],
    );
  }

  // POST-redirect-GET banners from routes/admin.js mutations.
  const okMsg = url.searchParams.get('ok');
  const errMsg = url.searchParams.get('err');
  const notice = okMsg ? { ok: true, msg: okMsg } : errMsg ? { ok: false, msg: errMsg } : null;

  return renderDashboard(email, memberships, env, admin, notice, owned, pendingListings);
}

function htmlPage(title, body) {
  return new Response(layout({ title, body }), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

function renderLogin(url) {
  const sent = url.searchParams.has('sent');
  const error = url.searchParams.get('error');
  const body = `
    <h1>Sign in</h1>
    ${sent ? `<div class="banner ok">Check your inbox — we've emailed you a sign-in link. It works once and expires after ${MAGIC_LINK_TTL_MINUTES} minutes.</div>` : ''}
    ${error ? `<div class="banner err">${escapeHtml(error)}</div>` : ''}
    <div class="card">
      <form method="post" action="/api/auth/request-link">
        <label for="email">Your email</label>
        <input id="email" name="email" type="email" required autocomplete="email" placeholder="you@example.org">
        <button type="submit">Email me a sign-in link</button>
      </form>
      <p class="muted">No passwords, nothing to remember — magic links only. Your email is used solely for sign-in.</p>
    </div>`;
  return htmlPage('Sign in', body);
}

function renderDashboard(email, memberships, env, admin = null, notice = null, owned = [], pendingListings = []) {
  const domain = villageDomain(env); // 'villagehub.uk' by default; overridable via VILLAGE_DOMAIN
  const villageLinks = memberships.length
    ? `<ul style="padding-left:1.2rem;margin:.5rem 0">
        ${memberships.map(m => `<li><a href="https://${escapeHtml(m.slug)}.${domain}">${escapeHtml(m.name)}</a> <span class="muted">(${escapeHtml(m.role)})</span></li>`).join('\n        ')}
      </ul>`
    : `<p class="muted">No village memberships yet. Sign in on a village subdomain (e.g. tideswell.villagehub.uk) to claim ownership of an auto-moderated village.</p>`;

  const adminCard = admin ? renderAdminCard(admin, notice) : '';
  const ownerCards = owned
    .map((v) => renderOwnerCard(v, pendingListings.filter((p) => p.village_slug === v.slug)))
    .join('');
  const body = `
    <h1>Manage</h1>
    <p class="muted">Signed in as <strong>${escapeHtml(email)}</strong></p>
    ${notice ? `<div class="banner ${notice.ok ? 'ok' : 'err'}">${escapeHtml(notice.msg)}</div>` : ''}
    <form method="post" action="/api/auth/logout"><button type="submit">Sign out</button></form>
    <div class="card">
      <h2 style="margin-top:0">Your villages</h2>
      ${villageLinks}
    </div>${ownerCards}${adminCard}`;
  return htmlPage('Manage', body);
}

/** Phase 5 Site Owner admin card — plain server-rendered forms, no client JS. */
function renderAdminCard(admin, notice) {
  const pendingList = admin.pending.length
    ? `<ul style="padding-left:1.2rem;margin:.5rem 0">
        ${admin.pending.map(r => `<li><strong>${escapeHtml(r.requested_slug)}</strong> — contact ${escapeHtml(r.contact_email)}${r.note ? ` (${escapeHtml(r.note)})` : ''} <form method="post" action="/api/manage/village-requests/${r.id}/approve" style="display:inline"><button type="submit">Approve</button></form> <form method="post" action="/api/manage/village-requests/${r.id}/reject" style="display:inline"><button type="submit">Reject</button></form></li>`).join('\n        ')}
      </ul>`
    : '<p class="muted">Nothing waiting for review.</p>';

  const ownerList = `<ul style="padding-left:1.2rem;margin:.5rem 0">
        ${admin.owners.map(o => `<li>${escapeHtml(o)} <form method="post" action="/api/manage/site-owners" style="display:inline"><input type="hidden" name="action" value="remove"><input type="hidden" name="email" value="${escapeHtml(o)}"><button type="submit">Remove</button></form></li>`).join('\n        ')}
      </ul>
      <form method="post" action="/api/manage/site-owners">
        <input type="hidden" name="action" value="add">
        <label for="new-site-owner">Add a Site Owner by email</label>
        <input id="new-site-owner" name="email" type="email" required autocomplete="email" placeholder="you@example.org">
        <button type="submit">Add Site Owner</button>
      </form>`;

  return `
    <div class="card">
      <h2 style="margin-top:0">Site Owner admin</h2>
      <h3>Pending village requests</h3>
      ${pendingList}
      <h3>Site Owners</h3>
      ${ownerList}
    </div>`;
}

/** Phase 5 per-owned-village card — pending listing queue + moderation-level setting. */
function renderOwnerCard(v, pending) {
  const queue = pending.length
    ? `<ul style="padding-left:1.2rem;margin:.5rem 0">
        ${pending.map((p) => `<li><strong>${escapeHtml(p.title)}</strong>${p.description ? ` — ${escapeHtml(p.description)}` : ''}${p.url ? ` (${escapeHtml(p.url)})` : ''} <form method="post" action="/api/manage/villages/${encodeURIComponent(v.slug)}/listings/${p.id}/approve" style="display:inline"><button type="submit">Approve</button></form> <form method="post" action="/api/manage/villages/${encodeURIComponent(v.slug)}/listings/${p.id}/reject" style="display:inline"><button type="submit">Reject</button></form></li>`).join('\n        ')}
      </ul>`
    : '<p class="muted">No listings waiting for review.</p>';

  const levels = [
    ['auto', 'auto — new listings publish instantly'],
    ['approve_featured_only', 'approve featured only — approval also features the listing'],
    ['approve_all', 'approve all — every submission needs owner approval'],
  ];
  const radios = levels
    .map(([val, label]) => `<label style="display:block;margin:.15rem 0"><input type="radio" name="moderation_level" value="${val}"${v.moderation_level === val ? ' checked' : ''}> ${label}</label>`)
    .join('\n        ');

  return `
    <div class="card">
      <h2 style="margin-top:0">Village management — ${escapeHtml(v.name)}</h2>
      <p class="muted"><code>${escapeHtml(v.slug)}</code></p>
      <h3>Pending listings</h3>
      ${queue}
      <h3>Moderation level</h3>
      <form method="post" action="/api/manage/villages/${encodeURIComponent(v.slug)}/settings">
        ${radios}
        <button type="submit">Save settings</button>
      </form>
    </div>`;
}