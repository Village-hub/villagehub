/**
 * /manage - gated management section.
 * Phase 4: shows the signed-in user's village memberships. Phase 5 adds a Site Owner admin card
 * (village-request approval queue + Site Owner management) and per-village
 * management cards (pending listing queue, feed-post pinning/deletion, group-page
 * CRUD, member-role granting, moderation-level setting); Phase 6 adds the "What best
 * describes you?" onboarding card. Village content endpoints accept owner AND editor;
 * governance endpoints stay owner-only.
 */
import { verifySession, parseCookies, SESSION_COOKIE, MAGIC_LINK_TTL_MINUTES } from '../lib/auth.js';
import { getFirst, getAll, villagesWithoutOwners, registryRows, listingQueues, myPendingClaims, contributorRequests } from '../lib/db.js';
import { villageHref as organisationHost } from '../lib/village.js';
import { isSiteOwner, isListingOwner } from '../lib/roles.js';
import { villageContentForm } from '../lib/village-content.js';
import { challengeForm } from './challenges.js';
import { invitation } from '../lib/invitations.js';
import { layout, escapeHtml } from '../lib/html.js';
import { loginQuery, loginDestination, signInForm } from './auth.js';
import { registry } from './registry.js';
import { publicProfile } from '../lib/profile.js';
import { listingPage } from './listings.js';
import { digestAction, residentPanel, savedPage } from './residents.js';
import { weekendPage } from './weekend.js';
import { contributions, contributionPanel } from './contributions.js';
import { villageHref } from '../lib/village.js';
import { joinedVillages, onboardingVillages, findOrganisations, coverBudget, accountProfile, directoryVillages, homeVillage } from '../lib/db.js';
import { approximateLocation, nearestFirst, postcodeDistrict, reordered, villageLocationForm } from '../lib/location.js';
import { countyName, countyOptions } from '../lib/counties.js';

import { digestSubject, digestText, digestAvailable } from '../lib/digest.js';

export async function handleManage(request, env) {
  const url = new URL(request.url);
  const cookies = parseCookies(request.headers.get('cookie') || '');
  let email = null;
  try {
    email = await verifySession(env, cookies[SESSION_COOKIE]);
  } catch (err) {
    console.error('session_verification_failed:manage');
  }
  if (!email) return renderLogin(url, env, cookies.vh_inbox);
  if (url.searchParams.get('home-village') === '1') return homeVillagePage(request, env, email, url);
  const showContributions = url.searchParams.get('contributions') === '1';
  if ((showContributions && request.method === 'POST') || url.searchParams.get('github_callback') === '1') {
    return contributions(request, env, email, url, cookies[SESSION_COOKIE], htmlPage);
  }
  if (url.searchParams.get('saved') === '1') return htmlPage('Saved items', await savedPage(env, email, url));
  if (url.searchParams.get('weekend') === '1') return weekendPage(env, email, url);
  if (url.searchParams.has('digest') && digestAvailable(env)) {
    const joined = await joinedVillages(env, email);
    const target = joined.find(v => v.slug === url.searchParams.get('digest') && v.status === 'active');
    const text = target && await digestText(env, target, url.origin);
    return htmlPage('Weekly email preview', `<h1>Weekly email preview</h1>
      ${target ? `<p>For ${escapeHtml(target.name)} on Mondays. This preview uses today's news and events. The contents may change before delivery. Empty weeks are skipped.</p>
      ${env.DEPLOYMENT_ENV === 'production' ? '' : '<p><strong>Test mode. No emails are sent.</strong></p>'}
      <p>Subject: ${escapeHtml(digestSubject)}</p>` : ''}
      <div class="card" style="white-space:pre-wrap;overflow-wrap:anywhere">${escapeHtml(text || 'No updates available. Empty weeks are skipped.')}</div>
      ${target ? digestAction(target, joined) : ''}
      <a href="/manage?residents=1#residents">Back to joined villages</a>`);
  }
  if (url.searchParams.has('organisation')) return organisationFinder(env, url);
  if (url.searchParams.has('listings') || url.searchParams.has('claim')) return listingPage(env, email, url.searchParams, url);

  // Phase 4: list the villages this user belongs to (membership rows join via users.email).
  const memberships = await getAll(
    env,
    `SELECT v.slug, v.name, v.county, v.place, v.moderation_level, v.facebook_url, v.instagram_url, v.content_json,
            v.challenge_json, vm.role
       FROM village_members vm
       JOIN users u ON u.id = vm.user_id
       JOIN villages v ON v.id = vm.village_id
      WHERE v.status = 'active' AND u.email = ?
      ORDER BY v.name ASC`,
    [email],
  );
  const siteOwner = await isSiteOwner(env, email);
  const owned = memberships.filter(m => m.role === 'owner');
  const sections = new Map([
    ['account', 'My account'],
    ['residents', 'My villages and saved items'],
    ['business', 'Businesses and groups'],
  ]);
  if (siteOwner || owned.length) sections.set('village', 'Village admin');
  if (siteOwner) sections.set('site', 'Site admin');
  sections.set('contributions', 'My contributions');
  const requested = showContributions ? 'contributions' : url.searchParams.has('residents') ? 'residents' : url.searchParams.get('section');
  const section = sections.has(requested) ? requested : 'account';
  const profile = await accountProfile(env, email);
  // POST-redirect-GET banners from routes/admin.js mutations.
  const okMsg = url.searchParams.get('ok');
  const errMsg = url.searchParams.get('err');
  const notice = okMsg ? { ok: true, msg: okMsg } : errMsg ? { ok: false, msg: errMsg } : null;
  const badgeReview = section === 'site' && url.searchParams.get('badges') === '1';

  // v0.2.0: /manage?confirm-delete=1 renders the typed-email erasure interstitial instead of
  // the dashboard (a failed guard bounces back here with an err banner via failDelete()).
  if (url.searchParams.get('confirm-delete') === '1') return renderConfirmDelete(email, notice);

  let content;
  switch (section) {
    case 'contributions': content = await contributionPanel(env, email, url); break;
    case 'site': content = await siteSettings(env, email, badgeReview, notice); break;
    case 'village': content = await villageSettings(env, email, url, owned, siteOwner); break;
    case 'business': content = await businessSettings(env, email, url); break;
    case 'residents': content = await residentPanel(env, email, url, cookies.vh_hide_tip === '1'); break;
    default: content = accountSettings(env, email, memberships, profile);
  }
  const links = [...sections].map(([key, label]) =>
    `<a href="/manage?section=${key}"${section === key ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  return htmlPage(sections.get(section) + ' - Manage', `
    <div class="settings-header">
      <div><h1>Manage</h1>
        <span class="muted">Signed in as <strong>${escapeHtml(profile.display_name || 'a Village Hub member')}</strong>
          ${profile.badge_status === 'visible' && profile.display_name ? '<span class="contributor-badge">GitHub contributor</span>' : ''}</span>
      </div>
      <form method="post" action="/api/auth/logout"><button type="submit">Sign out</button></form>
    </div>
    <div class="settings-layout">
      <nav aria-label="Manage settings">${links}</nav>
      <div class="manage-sections">
        ${notice && !badgeReview ? `<div class="banner ${notice.ok ? 'ok' : 'err'}">${escapeHtml(notice.msg)}</div>` : ''}
        ${content}
      </div>
    </div>`);
}

async function siteSettings(env, email, badgeReview, notice) {
  const pending = await getAll(
    env,
    `SELECT id, requested_slug, requested_county, requested_name, contact_email, note, created_at
       FROM village_requests
      WHERE status = 'pending'
      ORDER BY created_at ASC`,
  );
  const owners = (await getAll(env, `SELECT email FROM users WHERE is_site_owner = 1 ORDER BY email`)).map(
    (r) => r.email,
  );
  const admin = { pending, owners, villages: await registryRows(env), unowned: await villagesWithoutOwners(env) };
  const budget = env.COVERS && env.decodeCover ? await coverBudget(env) : null;
  const usage = budget ? `<section class="card"><h2>Cover storage budget ${budget.enabled ? '' : '· paused'}</h2>
    <p>Reserved for this site, including failed attempts. These counters do not reset each month.</p>
    <ul><li>${budget.bytes.toLocaleString('en-GB')} / 5,000,000,000 bytes</li>
    <li>${budget.writes.toLocaleString('en-GB')} / 500,000 writes</li>
    <li>${budget.reads.toLocaleString('en-GB')} / 5,000,000 reads</li></ul></section>` : '';

  const badges = await contributorRequests(env, email);
  return renderAdminCard(admin) + `<details class="settings-row" id="badge-review"${badgeReview ? ' open' : ''}><summary>GitHub contributor badges (${badges.filter(b => b.status === 'pending').length} pending)</summary>
    ${badgeReview && notice ? `<div role="${notice.ok ? 'status' : 'alert'}" class="banner ${notice.ok ? 'ok' : 'err'}">${escapeHtml(notice.msg)}</div>` : ''}
    <p>Check a public contribution to <a href="https://github.com/Village-hub/villagehub">Village Hub</a> and confirm the member controls the GitHub account before approving. Site Owners can approve their own requests.</p>
    ${badges.map(b => `<form method="post" action="/api/manage/site/contributor" class="card">
      <input type="hidden" name="user_id" value="${b.user_id}">
      <input type="hidden" name="github_username" value="${escapeHtml(b.github_username)}">
      <h3>${escapeHtml(b.display_name || 'Member')} (#${b.user_id})</h3>
      <p><a href="https://github.com/${encodeURIComponent(b.github_username)}">@${escapeHtml(b.github_username)}</a></p>
      ${b.mine ? `<p>Your badge · ${b.status === 'pending' ? 'Pending review' : 'Approved'} · <a href="/manage?section=account#contributor">Manage in My account</a></p>
        ${b.status === 'pending' ? '<button name="action" value="approve">Approve my badge</button>' : ''}` :
        b.status === 'pending' ? '<button name="action" value="approve">Approve badge</button> <button name="action" value="decline">Decline request</button>' :
        '<button name="action" value="revoke">Revoke badge</button>'}</form>`).join('') || '<p>No requests or badges.</p>'}
    </details>` + registry(admin.villages) + usage;
}

async function villageSettings(env, email, url, owned, siteOwner) {
  const queues = await listingQueues(env, email, siteOwner);
  let pendingListings = [];
  if (owned.length) {
    pendingListings = await getAll(
      env,
      `SELECT v.slug AS village_slug, l.id, l.title, l.description, l.url, l.kind, l.profile_json, l.created_at
         FROM listings l
         JOIN villages v ON v.id = l.village_id
         JOIN village_members vm ON vm.village_id = v.id
         JOIN users u ON u.id = vm.user_id
        WHERE v.status = 'active' AND u.email = ? AND vm.role = 'owner' AND l.status = 'pending' AND l.archived_at IS NULL
        ORDER BY l.created_at ASC`,
      [email],
    );
  }

  let recentPosts = [];
  let groupPages = [];
  if (owned.length) {
    recentPosts = await getAll(
      env,
      `SELECT v.slug AS village_slug, p.id, p.body, p.author_email, p.featured, p.created_at
         FROM posts p
         JOIN villages v ON v.id = p.village_id
         JOIN village_members vm ON vm.village_id = v.id
         JOIN users u ON u.id = vm.user_id
        WHERE v.status = 'active' AND u.email = ? AND vm.role IN ('owner', 'editor')
        ORDER BY p.created_at DESC LIMIT 50`,
      [email],
    );
    groupPages = await getAll(
      env,
      `SELECT v.slug AS village_slug, g.*
         FROM group_pages g
         JOIN villages v ON v.id = g.village_id
         JOIN village_members vm ON vm.village_id = v.id
         JOIN users u ON u.id = vm.user_id
        WHERE v.status = 'active' AND u.email = ? AND vm.role IN ('owner', 'editor')
        ORDER BY v.name ASC, g.sort_order ASC, g.title ASC`,
      [email],
    );
  }

  const total = field => queues.reduce((sum, v) => sum + Number(v[field]), 0);
  const listingAdmin = queues.length ? `<section class="card"><h2>Village dashboard</h2>
    <dl class="village-stats">
      ${[['published', 'Published listings'], ['upcoming', 'Upcoming events'], ['pending', 'Awaiting review'], ['requests', 'Ownership requests']]
        .map(([key, label]) => `<div><dt>${label}</dt><dd>${total(key)}</dd></div>`).join('')}
    </dl>
    <details class="settings-row"><summary>Village owner checklist</summary>
      <ol><li>Check the county and location below. Ask a Site Owner to correct the county.</li>
      <li>Under Village management, add a welcome and local resources. Choose who reviews new listings.</li>
      <li>Check existing listings before adding a page. Invite the organisation to claim it.</li>
      <li>Check ownership requests, reviews and recent activity regularly.</li></ol>
      <a href="/help#owners">Owner help</a>
    </details>
    <h2>Village locations and listings</h2>
    <p>Select a village to update its location, edit listings, review suggestions and handle ownership requests. New listings you add here are public and unclaimed.</p>
    ${queues.sort((a,b) => (b.pending + b.requests) - (a.pending + a.requests)).map(v => `<details class="settings-row"${queues.length === 1 ? ' open' : ''}><summary>${escapeHtml(v.name)} · ${v.pending} pending listing${v.pending === 1 ? '' : 's'} · ${v.requests} ownership request${v.requests === 1 ? '' : 's'} · ${escapeHtml(countyName(v.county) || 'County not set')}</summary>
      ${v.last_activity ? '<p>Last management activity: ' + escapeHtml(v.last_activity) + ' UTC</p>' : ''}
      ${v.pending ? `<p><a class="back-link" href="/manage?listings=${encodeURIComponent(v.slug)}&amp;status=pending">Review pending listings</a></p>` : ''}
      ${v.requests ? `<p><a class="back-link" href="/manage?listings=${encodeURIComponent(v.slug)}">Review ownership requests</a></p>` : ''}
      <nav class="manage-nav" aria-label="Quick actions for ${escapeHtml(v.name)}">
        ${owned.some(row => row.slug === v.slug) ? `<a href="${escapeHtml(villageHref(v, url, env))}/events/manage#add-event">Add event</a>
        <a href="${escapeHtml(villageHref(v, url, env))}/post">Post an update</a>` : ''}
        <a href="/manage?listings=${encodeURIComponent(v.slug)}">Manage listings in ${escapeHtml(v.name)}</a>
      </nav>
      ${villageLocationForm(v, 'village', siteOwner)}
      <p>${v.published} published · ${v.upcoming} upcoming events · <a href="/manage?listings=${encodeURIComponent(v.slug)}&amp;history=1">Recent activity</a></p>
      <p><a href="${escapeHtml(villageHref(v, url, env))}/reviews">Moderate reviews<span class="sr-only"> in ${escapeHtml(v.name)}</span></a></p>
      <p><a class="quick-add" href="/manage?listings=${encodeURIComponent(v.slug)}&amp;edit=new">Add an unclaimed business or group<span class="sr-only"> in ${escapeHtml(v.name)}</span></a></p>
    </details>`).join('')}
  </section>` : '';

  const ownerCards = owned
    .map((v) => renderOwnerCard(v, pendingListings.filter((p) => p.village_slug === v.slug), recentPosts.filter((p) => p.village_slug === v.slug), groupPages.filter((g) => g.village_slug === v.slug)))
    .join('');

  return listingAdmin + ownerCards || '<p>No active villages to manage.</p>';
}

async function businessSettings(env, email, url) {
  const claims = await myPendingClaims(env, email);
// Phase 5 addendum (migration 0006): listings this user OWNS as a business/group identity -
// the owner set is self-managed, so these cards appear regardless of village role. Each row
// carries its current co-owners and whether the caller is the primary pointer.
  const rows = await getAll(
    env,
    `SELECT v.slug AS village_slug, v.name AS village_name, l.id, l.kind, l.title, l.status, l.archived_at, l.confirmed_at, l.owner_user_id, pu.email AS primary_email
       FROM listing_owners lo
       JOIN listings l ON l.id = lo.listing_id
       JOIN villages v ON v.id = l.village_id
       LEFT JOIN users pu ON pu.id = l.owner_user_id
       JOIN users me ON me.id = lo.user_id
      WHERE v.status = 'active' AND me.email = ?
      ORDER BY v.name ASC, l.title ASC`,
    [email],
  );
  // PR-3a hygiene (fleet review 2026-12-11): fetch every co-owner email for these listings
  // in ONE grouped query instead of the old 1+N loop. Grouped into a Map keyed by listing_id,
  // preserving the added_at ASC ordering the cards render. The subquery rides
  // idx_listing_owners_user; portable plain SQL per EXIT_PLAN rule 1.
  const ownerRows = rows.length
    ? await getAll(
        env,
        `SELECT lo.listing_id, u.email
           FROM listing_owners lo
           JOIN users u ON u.id = lo.user_id
          WHERE lo.listing_id IN (
                  SELECT listing_id FROM listing_owners
                   WHERE user_id = (SELECT id FROM users WHERE email = ?)
                )
          ORDER BY lo.listing_id ASC, lo.added_at ASC`,
        [email],
      )
    : [];
  const ownersByListing = new Map();
  for (const r of ownerRows) {
    if (!ownersByListing.has(r.listing_id)) ownersByListing.set(r.listing_id, []);
    ownersByListing.get(r.listing_id).push(r.email);
  }
  const myListings = rows.map((row) => ({
    ...row,
    home: organisationHost(row.village_slug, url, env),
    owner_emails: ownersByListing.get(row.id) ?? [],
    is_primary: row.primary_email === email,
  }));

  const pendingClaims = claims.length ? `<section class="card"><h2>Claims awaiting review</h2>
    <ul>${claims.map(l => `<li><a href="/manage?claim=${l.id}">${escapeHtml(l.title)}</a> · ${escapeHtml(l.name)}</li>`).join('')}</ul>
    <p class="muted">Approved claims appear under My businesses and groups. Closed requests disappear from this list.</p>
  </section>` : '';

  return `<a class="page-action" href="/manage?organisation=1">Find, claim or add your organisation</a>
    ${pendingClaims}
    ${myListings.length ? renderMyListingsCard(myListings, env) : '<p>You do not own any business or group pages yet.</p>'}`;
}

function contributorForm(profile) {
  const status = profile.badge_status;
  const visible = status === 'visible';
  return `<form class="card" id="contributor" method="post" action="/api/manage/account/contributor">
    <h2>GitHub contributor badge</h2>
    ${!status ? `<p>Contributed to Village Hub on GitHub? Submit your username for a Site Owner to check. Your username stays private. You choose whether to show the badge after approval.</p>
      <label for="github-username">GitHub username</label>
      <input id="github-username" name="github_username" required maxlength="39" pattern="[A-Za-z0-9]+(-[A-Za-z0-9]+)*" autocapitalize="none" spellcheck="false" aria-describedby="github-help">
      <p id="github-help">Enter up to 39 letters or numbers, with single hyphens between words. Leave out the @ and profile URL.</p>
      <button name="action" value="request">Request badge</button>` :
      `<p>@${escapeHtml(profile.github_username)}</p>${status === 'pending' ?
        `<p>${profile.is_site_owner ? '<a href="/manage?section=site&amp;badges=1#badge-review">Review your request in Site admin</a>' : 'Awaiting Site Owner review.'}</p><button name="action" value="withdraw">Withdraw request</button>` :
        `<p>Approved. Your badge is ${visible ? 'visible' : 'hidden'}. When visible it appears beside your display name on existing and future public reviews. It grants no management access.</p>
        <button name="action" value="${visible ? 'hide' : 'show'}">${visible ? 'Hide badge' : 'Show badge'}</button>`}`}
  </form>`;
}

function accountSettings(env, email, memberships, profile) {
  const villageLinks = memberships.length
    ? `<ul style="padding-left:1.2rem;margin:.5rem 0">
        ${memberships.map(m => `<li><a href="${escapeHtml(villageHref(m, null, env))}">${escapeHtml(m.name)}</a> <span class="muted">(Village ${escapeHtml(m.role)})</span></li>`).join('\n        ')}
      </ul>`
    : `<p class="muted">No village management roles. Joining as a resident is separate.</p>`;

  return `<div id="my-account">
    <form class="card" action="/api/manage/account/display-name" method="post">
      <label for="display-name">Display name</label>
      <input id="display-name" name="display_name" autocomplete="nickname" maxlength="40" value="${escapeHtml(profile.display_name || '')}" aria-describedby="name-help">
      <p id="name-help">New and edited reviews show this name. Setting a name also replaces your email on any reviews showing it. Reviews already signed with a name keep it until you edit them. If you clear this field, you’ll need to agree to show your email before publishing a review.</p>
      <button>Save display name</button>
    </form>
    ${contributorForm(profile)}
    <div class="card"><h2>Village management roles</h2>${villageLinks}</div>
    ${renderOnboardingCard(profile.role_intent || '')}${renderDangerZone(email)}
  </div>`;
}

async function organisationFinder(env, url) {
  const villages = await onboardingVillages(env);
  const village = villages.find(v => v.slug === url.searchParams.get('village'));
  const title = (url.searchParams.get('name') || '').trim().slice(0, 200);
  const kind = url.searchParams.get('kind') === 'group' ? 'group' : 'business';
  let results = '';
  if (village && title) {
    const base = escapeHtml(villageHref(village, url, env));
    const matches = await findOrganisations(env, village.id, title);
    results = `<section class="card"><h2>Matches in ${escapeHtml(village.name)}</h2>
      ${matches.map(l => `<p><a href="${base}/listings/${l.id}">${escapeHtml(l.title)}</a> · ${l.kind === 'group' ? 'Group' : 'Business'} ·
        ${l.available ? `<a href="/manage?claim=${l.id}">Claim this listing</a>` : 'Already claimed'}</p>`).join('') || '<p>No matches found.</p>'}
      <p>Missing from the list? <a href="${base}/submit?kind=${kind}&amp;title=${encodeURIComponent(title)}">Add your ${kind === 'group' ? 'club or group' : 'business'}</a></p>
    </section>`;
  }
  return htmlPage('Find your organisation', `<p><a href="/manage">Back to Manage</a></p>
    <h1>Find your organisation</h1><p>Is your business or group already here? Search for its name before adding a page. Claim a match only if you manage it. Your sign-in email stays private from visitors.</p>
    <form method="get" action="/manage" class="card">
      <input type="hidden" name="organisation" value="1">
      <label>Village<select name="village" required><option value="">Choose a village</option>
      ${villages.map(v => `<option value="${escapeHtml(v.slug)}"${v === village ? ' selected' : ''}>${escapeHtml(v.name)}</option>`).join('')}</select></label>
      <label>Type<select name="kind"><option value="business">Business</option><option value="group"${kind === 'group' ? ' selected' : ''}>Club or group</option></select></label>
      <label>Organisation name<input name="name" required maxlength="200" value="${escapeHtml(title)}"></label>
      <button>Search listings</button>
    </form>${results}`);
}

/**
 * /manage?home-village=1 - Find My Village: join a village and make it home, change it or
 * remove the home choice. Search by name or postcode. Without a search, nearer villages come
 * first when the host offers a rough location. Uses resident membership (routes/residents.js).
 */
async function homeVillagePage(request, env, email, url) {
  const q = String(url.searchParams.get('q') || '').trim().slice(0, 100);
  const current = await homeVillage(env, email);
  const found = await directoryVillages(env, q, postcodeDistrict(q));
  const villages = q ? found : nearestFirst(found, approximateLocation(request));
  const err = url.searchParams.get('err');
  const choices = villages.map(v => `<li class="listing-row">
      <form method="post" action="/api/manage/home-village">
        <input type="hidden" name="village" value="${escapeHtml(v.slug)}">
        <strong>${escapeHtml(v.name)}</strong>
        ${current?.slug === v.slug ? '<span class="muted">· your home village</span>'
          : `<button type="submit">Choose ${escapeHtml(v.name)}</button>`}
      </form></li>`).join('');
  const none = q
    ? `<p>No villages match “${escapeHtml(q)}”. Try the village name or the first half of your postcode.</p>`
    : '<p>No villages have joined yet.</p>';
  return htmlPage('Choose your village', `
    <h1>Choose your village</h1>
    <p>Pick the village you live in to join it and make it your home village. Only the number of residents is public. It gives you no extra permissions, and you can change or remove it at any time.</p>
    ${err ? `<div class="banner err">${escapeHtml(err)}</div>` : ''}
    ${current ? `<div class="banner ok">Your home village is <strong>${escapeHtml(current.name)}</strong>.</div>` : ''}
    <form method="get" action="/manage" class="card" role="search">
      <input type="hidden" name="home-village" value="1">
      <label for="village-search">Village name or postcode</label>
      <input id="village-search" name="q" type="search" maxlength="100" autocomplete="off" value="${escapeHtml(q)}" placeholder="Tideswell or SK17" style="width:100%;padding:.6rem .75rem;border:1px solid #c9c2b0;border-radius:8px;font-size:1rem">
      <button type="submit">Search</button>
      ${q ? '<a href="/manage?home-village=1">Show all villages</a>' : ''}
    </form>
    <section class="card">
      <h2 style="margin-top:0">${q ? 'Matching villages' : 'Villages'}</h2>
      ${!q && reordered(found, villages) ? '<p class="muted">Nearer villages are listed first, based on the rough area of your internet connection. We do not store it.</p>' : ''}
      ${choices ? `<ul style="list-style:none;padding:0;margin:0">${choices}</ul>` : none}
    </section>
    <section class="card">
      <h2 style="margin-top:0">Village not listed?</h2>
      <p><a href="/request-village">Add your village</a>. It is created straight away unless one with a similar name already exists.</p>
      ${current ? `<form method="post" action="/api/manage/home-village"><input type="hidden" name="village" value=""><button type="submit" class="reject">Remove my home village</button></form>` : ''}
    </section>
    <p><a href="/manage">${current ? 'Back to Manage' : 'Skip for now'}</a></p>`);
}

function htmlPage(title, body) {
  // PR-2: session-dependent HTML must never be cached (PREPROD_PLAN - /manage renders the signed-in dashboard).
  return new Response(layout({ title, body }), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

function renderLogin(url, env = {}, inbox = '') {
  const query = loginQuery(url);
  const claiming = query.startsWith('?claim=');
  const destination = loginDestination(url);
  const back = destination === '/request-village' ? 'Back to village request' :
    destination.startsWith('/listings/') ? 'Back to listing' :
    destination.startsWith('/events/') && destination !== '/events/manage' ? 'Back to event' : '';
  const sent = url.searchParams.has('sent');
  const error = url.searchParams.get('error');
  // UAT display mode (DISPLAY_MAGIC_LINKS): no verifiable email sender exists on workers.dev yet -
  // the sign-in link is rendered on the page after submitting instead of being emailed.
  const displayMode = Boolean(env.DISPLAY_MAGIC_LINKS);
  const body = `
    <h1>Sign in</h1>
    ${sent ? `<div class="banner ok" role="status"><strong>Check your inbox${inbox ? ' for ' + escapeHtml(inbox) : ''}</strong>
      <p>Open the link in our email and confirm your address. The link works once and expires after ${MAGIC_LINK_TTL_MINUTES} minutes.</p>
      <p>Nothing there? Check your junk folder. After one minute you can request another link below.</p>
      <a href="#email">Use a different email address</a></div>` : ''}
    ${error ? `<div class="banner err">${escapeHtml(error)}</div>` : ''}
    <div class="card">
      ${query === '?task=request' ? '<p>After you sign in, you will return to the village request form.</p>' : ''}
      ${claiming ? '<p>Sign in with your organisation email to continue your claim.</p>' : ''}
      <p>${displayMode ? 'This test site shows your sign-in link on the next page.' : 'We’ll email you a link to sign in.'} You don’t need a password.</p>
      ${signInForm(url, displayMode)}
      <p class="muted">On a shared computer, sign out when you finish. <a href="/privacy">Privacy notice</a></p>
    </div>
    <a class="back-link" href="${back ? destination : '/'}">← ${back || 'Back to home'}</a>`;
  return htmlPage('Sign in', body);
}

/**
 * v0.2.0 danger zone - self-service account erasure. The card itself only offers a link to the
 * typed-email interstitial (renderConfirmDelete); the destructive POST lives behind that extra
 * step so an errant click can never erase an account. Guards (last Site Owner / sole Village
 * Owner) are enforced server-side in routes/admin.js - this is just the door.
 */
function renderDangerZone(email) {
  return `
    <div class="card" style="border:1px solid #8f3a2e">
      <h2 style="margin-top:0;color:#8f3a2e">Danger zone</h2>
      <p class="muted">Deleting your account permanently removes your sign-in identity, display name, reviews, contribution statistics, GitHub link, village memberships and listing ownership. Published listings, posts and events remain public. Internal attribution and moderation records can retain your email.</p>
      <form method="get" action="/manage"><input type="hidden" name="confirm-delete" value="1"><button type="submit" class="reject">Delete my account…</button></form>
    </div>`;
}

/** Typed-email confirmation interstitial for account erasure (v0.2.0). No client JS: the form posts straight to the guarded endpoint. */
function renderConfirmDelete(email, notice) {
  const body = `
    <h1>Delete your account</h1>
    ${notice && !notice.ok ? `<div class="banner err">${escapeHtml(notice.msg)}</div>` : ''}
    <div class="card">
      <p>This will permanently erase your account: your sign-in identity, village memberships and listing ownership. It cannot be undone.</p>
      <p class="muted">Reviews, contribution statistics, your display name and GitHub link will be removed. Published listings, posts and events remain public, including contact details in the text. Internal attribution and moderation records can retain your email.</p>
      <form method="post" action="/api/manage/account/delete">
        <label for="confirm-email">Type your email address to confirm</label>
        <input id="confirm-email" name="confirm_email" type="email" required autocomplete="off" placeholder="${escapeHtml(email)}">
        <button type="submit" class="reject">Permanently delete my account</button>
      </form>
      <p><a href="/manage">← Back to Manage</a></p>
    </div>`;
  return htmlPage('Delete your account', body);
}

/**
 * Phase 5 addendum (migration 0006): "Your listings" card - the emergent business/group-owner
 * identity. Any current owner of a listing manages its owner set self-serve: add co-owners,
 * remove them, or transfer primary ownership when organisers change over time. v1 rule: targets
 * must already have signed in once (same as village role grants).
 */
function confirmationReminder(l) {
  if (!l.confirmed_at || l.archived_at || l.status !== 'published') return '';
  const expiry = Date.parse(l.confirmed_at.replace(' ', 'T') + 'Z') + 180 * 86400000;
  const days = Math.ceil((expiry - Date.now()) / 86400000);
  if (days > 30) return '';
  const message = days <= 0 ? 'Details confirmation expired.' :
    'Details confirmation expires in ' + days + (days === 1 ? ' day.' : ' days.');
  return `<p><strong>${message}</strong> <a href="/manage?listings=${encodeURIComponent(l.village_slug)}&amp;edit=${l.id}#confirm-details">Review details</a></p>`;
}

function renderMyListingsCard(listings, env) {
  const hidden = listings.filter(l => l.archived_at || l.status === 'rejected');
  const items = rows => rows
    .map((l) => {
      const home = escapeHtml(l.home);
      const owners = l.owner_emails.join(', ');
      return `<li><h3>${escapeHtml(l.title)}</h3>
        <a href="${home}/">${escapeHtml(l.village_name)}</a> · ${l.archived_at ? 'Archived' : escapeHtml(l.status)}
        ${confirmationReminder(l)}
        <div class="manage-nav">
          <a class="page-action" href="${home}/manage?listings=${encodeURIComponent(l.village_slug)}&amp;edit=${l.id}">${l.archived_at ? 'Restore listing' : 'Manage page'}</a>
          ${l.status === 'published' && !l.archived_at ? `<a href="${home}/events/manage?listing_id=${l.id}#add-event">Add event</a>
          <a href="${home}/post?listing_id=${l.id}">Post an update</a>
          ${l.kind === 'group' ? `<a href="${home}/volunteer?listing_id=${l.id}">Ask for volunteers</a>` : ''}` : ''}
          ${l.status === 'published' && !l.archived_at ? `<a href="${home}/listings/${l.id}">View public page</a>` : ''}
        </div>
        ${l.status === 'published' && !l.archived_at ? `<nav class="manage-nav" aria-label="Manage ${escapeHtml(l.title)}">
          <a href="/manage?listings=${encodeURIComponent(l.village_slug)}&amp;share=${l.id}">Manage other villages</a>
          <a href="${home}/listings/${l.id}#reviews">View and flag reviews</a>
          <a href="${home}/post?manage=1&amp;listing_id=${l.id}">My posts</a>
          <a href="${home}/events/manage?listing_id=${l.id}">Manage events</a>
        </nav>` : ''}
        <details><summary>Manage ownership</summary>
        <p>Co-owners must have signed in at least once. Transferring ownership hands the page to another organiser and removes your access.</p>
        <p class="muted" style="margin:.25rem 0">Owners: ${escapeHtml(owners)}${l.is_primary ? ' - you are the primary owner' : ''}</p>
        ${invitation(env, l, false)}
        <form method="post" action="/api/manage/villages/${encodeURIComponent(l.village_slug)}/listings/owners" style="display:flex;gap:.5rem;flex-wrap:wrap;margin:.25rem 0">
          <input type="hidden" name="listing_id" value="${l.id}">
          <input type="email" name="email" required autocomplete="off" placeholder="person@example.org" aria-label="Email of the person to manage" style="flex:1;min-width:12rem;padding:.4rem .6rem;border:1px solid #c9c2b0;border-radius:8px">
          <button type="submit" name="action" value="add">Add owner</button>
          <button type="submit" name="action" value="remove" class="reject">Remove owner</button>
          ${l.is_primary ? '<button type="submit" name="action" value="transfer">Transfer ownership to them</button>' : ''}
        </form></details></li>`;
    })
    .join('\n        ');
  return `
    <section class="card" id="owned-pages">
      <h2 id="my-listings" tabindex="-1" style="margin-top:0">My businesses and groups</h2>
      <ul class="owner-pages">
        ${items(listings.filter(l => !l.archived_at && l.status !== 'rejected'))}
      </ul>
      ${hidden.length ? `<details><summary>Rejected and archived (${hidden.length})</summary><ul>${items(hidden)}</ul></details>` : ''}
    </section>`;
}

/** Phase 6 "What best describes you?" onboarding card - three plain server-rendered forms, no client JS. */
function renderOnboardingCard(roleIntent) {
  // Labels complete the sentence frame "You told us you …" - keep them grammatical in that frame.
  const labels = { resident: 'are a resident', start_village: 'would like to start a village', business_group: 'run a business or group' };
  const current = roleIntent && labels[roleIntent]
    ? `<p class="muted">You told us you <strong>${escapeHtml(labels[roleIntent])}</strong> - change your answer below any time.</p>`
    : '<p class="muted">Pick whichever sounds like you - it only personalises this page, and you can change it later.</p>';
  const textInput = 'width:100%;padding:.6rem .75rem;border:1px solid #c9c2b0;border-radius:8px;font-size:1rem;background:#fff';
  return `
    <div class="card">
      <h2 style="margin-top:0">What best describes you?</h2>
      ${current}
      ${roleIntent === 'business_group' ? '<p><a href="/manage?organisation=1">Find, claim or add your organisation</a></p>' : ''}
      <form method="post" action="/api/manage/onboarding" style="display:inline-block;margin-right:.5rem">
        <input type="hidden" name="intent" value="resident">
        <button type="submit">I'm a resident</button>
      </form>
      <form method="post" action="/api/manage/onboarding" style="display:inline-block;margin-right:.5rem">
        <input type="hidden" name="intent" value="business_group">
        <button type="submit">I run a business or group</button>
      </form>
      <form method="post" action="/api/manage/onboarding" style="margin-top:.75rem;border-top:1px solid #e3ddcf;padding-top:.25rem">
        <input type="hidden" name="intent" value="start_village">
        <p class="muted" style="margin:.5rem 0"><strong>I'd like to start a village</strong> - it is created straight away unless one with a similar name already exists:</p>
        <label for="ob-name">Village name *</label>
        <input id="ob-name" name="name" type="text" required maxlength="200" autocomplete="off" placeholder="e.g. Smoky Vale" style="${textInput}">
        <label for="ob-county">County *</label>
        <select id="ob-county" name="county" required style="${textInput}">${countyOptions()}</select>
        <label for="ob-slug">Village web address (optional)</label>
        <input id="ob-slug" name="slug" type="text" maxlength="63" autocomplete="off" placeholder="leave blank to use the village name" style="${textInput}">
        <button type="submit">Create my village</button>
      </form>
    </div>`;
}

/** Phase 5 Site Owner admin card - plain server-rendered forms, no client JS. */
function renderAdminCard(admin) {
  const pendingList = admin.pending.length
    ? `<ul style="padding-left:1.2rem;margin:.5rem 0">
        ${admin.pending.map(r => `<li><strong>${escapeHtml(r.requested_slug)}</strong>${r.requested_county ? ', ' + escapeHtml(countyName(r.requested_county)) : ''} - contact ${escapeHtml(r.contact_email)}${r.note ? ` (${escapeHtml(r.note)})` : ''} <form method="post" action="/api/manage/village-requests/${r.id}/approve" style="display:inline"><button type="submit">Approve</button></form> <form method="post" action="/api/manage/village-requests/${r.id}/reject" style="display:inline"><button type="submit" class="reject">Reject</button></form></li>`).join('\n        ')}
      </ul>`
    : '<p class="muted">Nothing waiting for review.</p>';

  const ownerList = `<ul style="padding-left:1.2rem;margin:.5rem 0">
        ${admin.owners.map(o => `<li>${escapeHtml(o)} <form method="post" action="/api/manage/site-owners" style="display:inline"><input type="hidden" name="action" value="remove"><input type="hidden" name="email" value="${escapeHtml(o)}"><button type="submit">Remove</button></form></li>`).join('\n        ')}
      </ul>
      <form method="post" action="/api/manage/site-owners">
        <input type="hidden" name="action" value="add">
        <label for="new-site-owner">Add a Site Owner by email</label>
        <input id="new-site-owner" name="email" type="email" required autocomplete="off" placeholder="you@example.org">
        <button type="submit">Add Site Owner</button>
      </form>`;

  return `
    <div class="card">
      <h2 style="margin-top:0">Site Owner admin</h2>
      ${admin.unowned.length ? `<details class="settings-row"><summary>Villages without an owner (${admin.unowned.length})</summary>
      <p>Choose someone who has already signed in. Owners can appoint other owners and manage village content.</p>
      ${admin.unowned.map(v => `<form method="post" action="/api/manage/villages/${encodeURIComponent(v.slug)}/members/grant-owner">
        <input type="hidden" name="section" value="site">
        <label>First owner email for ${escapeHtml(v.name)} (${escapeHtml(v.slug)})
          <input type="email" name="email" required autocomplete="off">
        </label>
        <button type="submit">Grant Village Owner</button>
      </form>`).join("")}</details>` : ""}
      <details class="settings-row"><summary>Pending village requests (${admin.pending.length})</summary>
      ${pendingList}
      </details>
      <details class="settings-row"><summary>Site Owners</summary>
      ${ownerList}</details>
    </div>`;
}

/** Phase 5 per-village card - pending listing queue, feed-post pinning/deletion, group-page CRUD, member-role granting, moderation-level setting. */
function renderOwnerCard(v, pending, posts = [], groups = []) {
  const queue = pending.length
    ? `<ul style="padding-left:1.2rem;margin:.5rem 0">
        ${pending.map((p) => `<li><strong>${escapeHtml(p.title)}</strong>${p.description ? ` - ${escapeHtml(p.description)}` : ''}${p.url ? ` (${escapeHtml(p.url)})` : ''}${publicProfile(p)} <form method="post" action="/api/manage/villages/${encodeURIComponent(v.slug)}/listings/${p.id}/approve" style="display:inline"><button type="submit">Approve</button></form> <form method="post" action="/api/manage/villages/${encodeURIComponent(v.slug)}/listings/${p.id}/reject" style="display:inline"><button type="submit" class="reject">Reject</button></form></li>`).join('\n        ')}
      </ul>`
    : '<p class="muted">No listings waiting for review.</p>';

  const levels = [
    ['auto', 'auto - new listings publish instantly'],
    ['approve_featured_only', 'approve featured only - approval also features the listing'],
    ['approve_all', 'approve all - every submission needs owner approval'],
  ];
  const radios = levels
    .map(([val, label]) => `<label style="display:block;margin:.15rem 0"><input type="radio" name="moderation_level" value="${val}"${v.moderation_level === val ? ' checked' : ''}> ${label}</label>`)
    .join('\n        ');

  // Phase 5: recent feed posts - pin (exclusive) or delete.
  const postList = posts.length
    ? `<ul style="padding-left:1.2rem;margin:.5rem 0">
        ${posts.map((p) => `<li>${p.featured ? '⭐ ' : ''}<span class="muted">${escapeHtml(p.author_email || 'Anonymous')} · ${escapeHtml(p.created_at)}</span> - <span style="white-space:pre-wrap">${escapeHtml(p.body.slice(0, 120))}${p.body.length > 120 ? '…' : ''}</span>
          <form method="post" action="/api/manage/villages/${encodeURIComponent(v.slug)}/posts/${p.id}/${p.featured ? 'unfeature' : 'feature'}" style="display:inline"><button type="submit">${p.featured ? 'Unpin' : 'Pin'}</button></form>
          <form method="post" action="/api/manage/villages/${encodeURIComponent(v.slug)}/posts/${p.id}/delete" style="display:inline"><button type="submit" class="reject">Delete</button></form></li>`).join('\n        ')}
      </ul>`
    : '<p class="muted">No feed posts yet.</p>';

  // Phase 5: group pages - edit (inline fields) or delete.
  const groupList = groups.length
    ? `<ul style="padding-left:1.2rem;margin:.5rem 0">
        ${groups.map((g) => `<li><strong>${escapeHtml(g.title)}</strong> <code class="muted">${escapeHtml(g.slug)}</code>
          <form method="post" action="/api/manage/villages/${encodeURIComponent(v.slug)}/groups/${g.id}" style="margin:.25rem 0">
            <input type="text" name="title" value="${escapeHtml(g.title)}" required maxlength="200" aria-label="Group page title" style="width:100%;padding:.4rem .6rem;border:1px solid #c9c2b0;border-radius:8px">
            <textarea name="about" rows="2" placeholder="About" aria-label="About" style="width:100%;padding:.4rem .6rem;border:1px solid #c9c2b0;border-radius:8px;font-family:inherit">${escapeHtml(g.about)}</textarea>
            <input type="text" name="meets" value="${escapeHtml(g.meets)}" placeholder="Meets (e.g. 2nd Tuesday, Village Hall, 7:30pm)" aria-label="Meets" style="width:100%;padding:.4rem .6rem;border:1px solid #c9c2b0;border-radius:8px">
            <input type="text" name="activities" value="${escapeHtml(g.activities)}" placeholder="Activities" aria-label="Activities" style="width:100%;padding:.4rem .6rem;border:1px solid #c9c2b0;border-radius:8px">
            <input type="text" name="contacts" value="${escapeHtml(g.contacts)}" placeholder="Contacts" aria-label="Contacts" style="width:100%;padding:.4rem .6rem;border:1px solid #c9c2b0;border-radius:8px">
            <input type="text" name="how_to_join" value="${escapeHtml(g.how_to_join)}" placeholder="How to join" aria-label="How to join" style="width:100%;padding:.4rem .6rem;border:1px solid #c9c2b0;border-radius:8px">
            <button type="submit">Save</button>
          </form>
          <form method="post" action="/api/manage/villages/${encodeURIComponent(v.slug)}/groups/${g.id}" style="display:inline"><input type="hidden" name="_action" value="delete"><button type="submit" class="reject">Delete page</button></form></li>`).join('\n        ')}
      </ul>`
    : '<p class="muted">No group pages yet.</p>';

  // Phase 5: member-role granting (owner-only endpoint - hide the forms from editors).
  const grantForm = v.role === 'owner' ? `
      <h3>Village members</h3>
      <p class="muted">Grant Village Owner or Editor by email. The person must have signed in at least once (v1 rule).</p>
      <form method="post" action="/api/manage/villages/${encodeURIComponent(v.slug)}/members/grant-owner">
        <label for="grant-owner-${escapeHtml(v.slug)}">Grant Village Owner</label>
        <div style="display:flex;gap:.5rem"><input id="grant-owner-${escapeHtml(v.slug)}" name="email" type="email" required autocomplete="off" placeholder="person@example.org" style="flex:1;padding:.4rem .6rem;border:1px solid #c9c2b0;border-radius:8px"><button type="submit">Grant Owner</button></div>
      </form>
      <form method="post" action="/api/manage/villages/${encodeURIComponent(v.slug)}/members/grant-editor" style="margin-top:.5rem">
        <label for="grant-editor-${escapeHtml(v.slug)}">Grant Editor (feed + group pages)</label>
        <div style="display:flex;gap:.5rem"><input id="grant-editor-${escapeHtml(v.slug)}" name="email" type="email" required autocomplete="off" placeholder="person@example.org" style="flex:1;padding:.4rem .6rem;border:1px solid #c9c2b0;border-radius:8px"><button type="submit">Grant Editor</button></div>
      </form>` : '';

  return `
    <details id="manage-${escapeHtml(v.slug)}" open>
      <summary>Village management - ${escapeHtml(v.name)}${pending.length ? ' · ' + pending.length + ' pending' : ''}</summary>
      <div class="card">
      <h3>Businesses, clubs and groups</h3>
      <p><a href="/manage?listings=${encodeURIComponent(v.slug)}&amp;edit=new">Create a business or club/group page</a></p>
      <p><a href="/manage?listings=${encodeURIComponent(v.slug)}">Manage pages and pin them above the village feed</a></p>
      <p class="muted"><code>${escapeHtml(v.slug)}</code></p>
      <h3>Pending listings</h3><p>Oldest first. Approval makes the details public. Rejection keeps them hidden.</p>
      ${queue}
      <h3>Village feed (recent)</h3>
      ${postList}
      ${groups.length ? `<h3>Existing standalone group pages</h3>${groupList}` : ''}
      ${grantForm}
      ${v.role === 'owner' ? challengeForm(v) : ''}
      ${villageContentForm(v)}
      <h3>Moderation level</h3>
      <form method="post" action="/api/manage/villages/${encodeURIComponent(v.slug)}/settings">
        <fieldset>
          <legend class="sr-only">Moderation level for ${escapeHtml(v.name)}</legend>
          ${radios}
        </fieldset>
        <p style="margin-top:.75rem">
          <label for="facebook-url-${escapeHtml(v.slug)}">Facebook group or page URL</label><br>
          <input id="facebook-url-${escapeHtml(v.slug)}" name="facebook_url" type="url" value="${escapeHtml(String(v.facebook_url || ''))}" placeholder="https://www.facebook.com/yourvillagepage" pattern="https?://(www\.)?(facebook\.com|fb\.com)/.*" style="width:100%;padding:.4rem .6rem;border:1px solid #c9c2b0;border-radius:8px;margin-top:.35rem">
          <span class="muted">Optional - shown on the village page and directory card when set.</span>
        </p>
        <label>Instagram profile URL (optional)
          <input type="url" name="instagram_url" maxlength="500" value="${escapeHtml(v.instagram_url || '')}" placeholder="https://www.instagram.com/yourvillage/">
        </label>
        <button type="submit" style="margin-top:.75rem">Save settings</button>
      </form>
      </div>
    </details>`;
}
