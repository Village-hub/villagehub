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
import { getFirst, getAll, run, insertAndGetId } from '../lib/db.js';
import { verifySession, parseCookies, SESSION_COOKIE, ensureAutoOwner, upsertUser } from '../lib/auth.js';
import { canModerateVillage } from '../lib/roles.js';
import { layout, escapeHtml } from '../lib/html.js';
import { formatUkDate, formatUkTime, parseUtc, ukParts, monthGrid, shiftMonthKey, currentUkMonthKey, parseMonthKey, monthKeyLabel } from '../lib/dates.js';
import { buildEventIcs } from '../lib/ics.js';
import { slugFromHostname } from '../lib/village.js';

/**
 * Main entry: returns a Response for village subdomains, or null to fall through
 * to static assets / other routes. Called from index.js before the ASSETS fallback.
 */
export async function handleVillageHost(request, env) {
  const url = new URL(request.url);
  const slug = slugFromHostname(url.hostname, env); // pure hostname → slug logic lives in lib/village.js
  if (!slug) return null; // not a village subdomain → let other routes/assets handle it

  const village = await getFirst(env, `SELECT * FROM villages WHERE slug = ?`, [slug]);
  if (!village) {
    return renderVillageNotFound(url, slug);
  }

  // Phase 4 identity wiring: first signer of an 'auto' village becomes its owner.
  const email = await getSessionEmail(request, env);
  if (email && village.moderation_level === 'auto') {
    await ensureAutoOwner(env, email, village);
  }

  const path = url.pathname.replace(/\/+$/, '') || '/'; // normalise trailing slashes
  if (path === '/' || path === '') return renderVillagePage(village, env, url, email);
  if (path === '/events') return handleEventsRoute(request, env, village, url);
  const icsMatch = path.match(/^\/events\/(\d+)\/ics\.ics$/);
  if (icsMatch) return handleEventIcs(env, village, +icsMatch[1]);
  if (path.startsWith('/events/')) return handleEventDetailRoute(request, env, village, url, path);
  if (path === '/submit' || path === '/api/listings/create') return handleListingSubmission(request, env, village, url);
  // Phase 5: public group pages rendered from structured fields (/groups/<slug>).
  const groupMatch = path.match(/^\/groups\/([a-z0-9]+(-[a-z0-9]+)*)$/);
  if (groupMatch) return handleGroupPage(env, village, url, groupMatch[1]);
  // Phase 5: feed posting — owner/editor only; everyone else gets the login nudge.
  if (path === '/post' || path === '/api/posts/create') return handleFeedPost(request, env, village, url);

  // Unknown paths on a village subdomain → village-specific 404.
  return renderVillageNotFound(url, slug);
}

/* ---------- session helper (local to this module) ---------- */

async function getSessionEmail(request, env) {
  const cookies = parseCookies(request.headers.get('cookie') || '');
  try {
    return await verifySession(env, cookies[SESSION_COOKIE]);
  } catch (err) {
    console.error('[village] session verification failed:', err?.message ?? err);
    return null;
  }
}

/* ---------- village home page ---------- */

async function renderVillagePage(village, env, url, email) {
  const categories = await getAll(
    env,
    `SELECT * FROM categories WHERE village_id = ? ORDER BY sort_order ASC, name ASC`,
    [village.id],
  );
  const listings = await getAll(
    env,
    `SELECT l.*, c.name AS category_name, c.slug AS category_slug
       FROM listings l
       LEFT JOIN categories c ON c.id = l.category_id
      WHERE l.village_id = ? AND l.status = 'published'
      ORDER BY c.sort_order ASC, c.name ASC, l.featured DESC, l.title ASC`,
    [village.id],
  );
  const upcomingEvents = await getAll(
    env,
    `SELECT * FROM events WHERE village_id = ? AND starts_at >= datetime('now')
      ORDER BY starts_at ASC LIMIT 10`,
    [village.id],
  );
  const recentPosts = await getAll(
    env,
    `SELECT * FROM posts WHERE village_id = ? ORDER BY featured DESC, created_at DESC LIMIT 20`,
    [village.id],
  );
  // Phase 5: group pages for this village (public /groups/<slug> routes) + viewer's moderation rights.
  const groups = await getAll(
    env,
    `SELECT slug, title FROM group_pages WHERE village_id = ? ORDER BY sort_order ASC, title ASC`,
    [village.id],
  );
  const canPost = email ? await canModerateVillage(env, email, village.id) : false;

  // Group listings by category for the page layout.
  const byCategory = new Map();
  for (const l of listings) {
    const key = l.category_name || 'Other';
    if (!byCategory.has(key)) byCategory.set(key, []);
    byCategory.get(key).push(l);
  }

  const body = `
    <h1>${escapeHtml(village.name)}</h1>
    ${email ? `<p class="muted">Signed in as <strong>${escapeHtml(email)}</strong></p>` : ''}
    <div style="margin:1rem 0">
      <a href="/events" class="btn btn-green">Events calendar</a>
      <a href="/submit" class="btn btn-honey" style="margin-left:.5rem">Suggest a listing</a>
      ${canPost ? `<a href="/post" class="btn btn-green" style="margin-left:.5rem">Post to feed</a>` : ''}
      ${email ? `<a href="/manage" class="btn" style="margin-left:.5rem;background:#6b7261;color:#fff">Manage</a>` : ''}
    </div>

    ${groups.length ? `
    <section class="card">
      <h2>Groups &amp; organisations</h2>
      <ul style="padding-left:1.2rem;margin:.5rem 0">
        ${groups.map(g => `<li><a href="/groups/${escapeHtml(g.slug)}">${escapeHtml(g.title)}</a></li>`).join('\n        ')}
      </ul>
    </section>` : ''}

    ${upcomingEvents.length ? `
    <section class="card">
      <h2>Upcoming events</h2>
      <ul style="padding-left:1.2rem;margin:.5rem 0">
        ${upcomingEvents.map(e => `<li><strong>${escapeHtml(e.title)}</strong> — ${formatEventWhen(e.starts_at)}${e.location ? ` · ${escapeHtml(e.location)}` : ''} <a href="/events/${e.id}">details</a></li>`).join('\n        ')}
      </ul>
    </section>` : ''}

    ${recentPosts.length ? `
    <section class="card">
      <h2>Village feed</h2>
      ${recentPosts.map(p => `
      <article style="border-bottom:1px solid #e3ddcf;padding:.75rem 0">
        <div class="muted">${p.featured ? '📌 ' : ''}${escapeHtml(p.author_email || 'Anonymous')} · ${formatEventWhen(p.created_at)}</div>
        <p style="margin:.25rem 0;white-space:pre-wrap">${escapeHtml(p.body)}</p>
      </article>`).join('\n      ')}
    </section>` : ''}

    ${[...byCategory.entries()].map(([catName, items]) => `
    <section class="card">
      <h2>${escapeHtml(catName)}</h2>
      <div style="display:grid;gap:.75rem;margin-top:.5rem">
        ${items.map(l => `
        <article style="border:1px solid #e3ddcf;border-radius:8px;padding:.75rem 1rem;background:#fff">
          <h3 style="margin:0 0 .25rem;font-size:1.05rem">${escapeHtml(l.title)}${l.featured ? ' <span aria-hidden="true">⭐</span><span class="sr-only">(featured)</span>' : ''}</h3>
          ${l.description ? `<p style="margin:.25rem 0;color:#6b7261">${escapeHtml(l.description)}</p>` : ''}
          ${l.url ? `<a href="${escapeHtml(l.url)}" target="_blank" rel="noopener">Visit website</a>` : ''}
        </article>`).join('\n        ')}
      </div>
    </section>`).join('\n    ') || '<p class="muted">No published listings yet — be the first to <a href="/submit">suggest one</a>.</p>'}

    <footer style="margin-top:3rem;padding-top:1.5rem;border-top:1px solid #e3ddcf" class="muted">
      <a href="/">← Village Hub home</a> · <a href="/events">Events</a> · <a href="/submit">Suggest a listing</a>${email ? ` · <a href="/manage">Manage</a>` : ''}
    </footer>`;

  return htmlPage(village.name, body);
}

/* ---------- events routes ---------- */

async function handleEventsRoute(request, env, village, url) {
  const monthKey = url.searchParams.get('month') || currentUkMonthKey();
  const parsed = parseMonthKey(monthKey);
  if (!parsed) return redirect('/events'); // bad param → default month

  const events = await getAll(
    env,
    `SELECT * FROM events WHERE village_id = ? AND starts_at >= datetime('now', 'start of month')
      ORDER BY starts_at ASC`,
    [village.id],
  );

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
            ${dayEvents.map(e => `<div style="margin-top:.25rem"><a href="/events/${e.id}" style="display:block;background:#eef6e8;border-radius:4px;padding:.15rem .3rem;font-size:.8rem;text-decoration:none;color:#2d4a22">${escapeHtml(e.title)}</a></div>`).join('')}
          </td>`;
        }).join('')}</tr>`).join('\n        ')}
      </tbody>
    </table>`;

  const body = `
    <h1>${escapeHtml(village.name)} events</h1>
    <p class="muted">All times shown in UK local time.</p>
    <div style="display:flex;align-items:center;gap:.75rem;margin:1rem 0">
      <a href="/events?month=${prevMonth}" class="btn" aria-label="Previous month, ${escapeHtml(monthKeyLabel(prevMonth))}" style="background:#6b7261;color:#fff;padding:.4rem .9rem;font-size:.9rem"><span aria-hidden="true">←</span> ${escapeHtml(monthKeyLabel(prevMonth))}</a>
      <strong style="font-size:1.1rem">${escapeHtml(monthLabel)}</strong>
      <a href="/events?month=${nextMonth}" class="btn" aria-label="Next month, ${escapeHtml(monthKeyLabel(nextMonth))}" style="background:#6b7261;color:#fff;padding:.4rem .9rem;font-size:.9rem">${escapeHtml(monthKeyLabel(nextMonth))} <span aria-hidden="true">→</span></a>
    </div>
    ${calendarHtml}
    <p style="margin-top:1.5rem"><a href="/">← Village home</a></p>`;

  return htmlPage(`${village.name} events`, body);
}

async function handleEventDetailRoute(request, env, village, url, path) {
  const id = path.split('/').pop();
  if (!/^\d+$/.test(id)) return renderVillageNotFound(url, village.slug);

  const event = await getFirst(
    env,
    `SELECT * FROM events WHERE id = ? AND village_id = ?`,
    [+id, village.id],
  );
  if (!event) return renderVillageNotFound(url, village.slug);

  const body = `
    <h1>${escapeHtml(event.title)}</h1>
    <p class="muted">${formatEventWhen(event.starts_at)}${event.ends_at ? ` – ${formatUkTime(event.ends_at)}` : ''}${event.location ? ` · ${escapeHtml(event.location)}` : ''}</p>
    ${event.description ? `<div class="card" style="white-space:pre-wrap">${escapeHtml(event.description)}</div>` : ''}
    <p><a href="/events/${event.id}/ics.ics" download>Download .ics</a></p>
    <p><a href="/events">← Back to calendar</a></p>`;

  return htmlPage(event.title, body);
}

/** GET /events/<id>/ics.ics — downloadable calendar file for one event (RFC 5545). */
async function handleEventIcs(env, village, id) {
  const event = await getFirst(
    env,
    `SELECT * FROM events WHERE id = ? AND village_id = ?`,
    [id, village.id],
  );
  if (!event) return renderVillageNotFound(null, village.slug);

  let ics;
  try {
    ics = buildEventIcs({
      uid: `event-${event.id}@villagehub.uk`,
      startsAtUtc: event.starts_at,
      endsAtUtc: event.ends_at || null,
      title: event.title,
      description: event.description,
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

/* ---------- listing submission (public suggest-a-listing form) ---------- */

async function handleListingSubmission(request, env, village, url) {
  if (request.method === 'GET') return renderSubmitForm(village, url);

  // POST: create a listing. No auth required — the village's moderation_level decides whether it
  // publishes instantly ('auto') or waits in the owner's queue (Phase 5). Signed-in submitters are
  // stamped as owner_user_id: the emergent business/group-owner identity (migration 0004) that lets
  // one organisation apply to appear in several villages.
  const formData = await request.formData();
  const title = String(formData.get('title') || '').trim().slice(0, 200);
  const description = String(formData.get('description') || '').trim().slice(0, 2000);
  const urlField = String(formData.get('url') || '').trim().slice(0, 500);

  if (!title) return renderSubmitForm(village, url, 'Please enter a title.');

  const instant = village.moderation_level === 'auto';
  const email = await getSessionEmail(request, env);
  const ownerId = email ? await upsertUser(env, email) : null;
  const listingId = await insertAndGetId(
    env,
    `INSERT INTO listings (village_id, category_id, title, description, url, status, featured, kind, owner_user_id)
     VALUES (?, NULL, ?, ?, ?, ?, 0, 'business', ?)`,
    [village.id, title, description, urlField, instant ? 'published' : 'pending', ownerId],
  );
  // Migration 0006 invariant: the primary pointer always has a matching listing_owners row.
  if (ownerId && Number.isInteger(listingId)) {
    await run(env, `INSERT OR IGNORE INTO listing_owners (listing_id, user_id) VALUES (?, ?)`, [listingId, ownerId]);
  }

  const body = `
    <h1>Thank you!</h1>
    ${instant
      ? `<div class="banner ok">Your listing for <strong>${escapeHtml(village.name)}</strong> is live on the village page.</div>`
      : `<div class="banner ok">Your suggestion for <strong>${escapeHtml(village.name)}</strong> has been submitted and is awaiting review.</div>`}
    <p><a href="/">← Back to ${escapeHtml(village.name)}</a></p>`;
  return htmlPage('Suggestion received', body);
}

function renderSubmitForm(village, url, error) {
  const body = `
    <h1>Suggest a listing for ${escapeHtml(village.name)}</h1>
    ${error ? `<div class="banner err">${escapeHtml(error)}</div>` : ''}
    <div class="card">
      <form method="post" action="/submit">
        <label for="title">Title *</label>
        <input id="title" name="title" type="text" required maxlength="200" autocomplete="off" placeholder="e.g. Village Walkers Group">
        <label for="description">Description</label>
        <textarea id="description" name="description" rows="4" maxlength="2000" style="width:100%;padding:.6rem .75rem;border:1px solid #c9c2b0;border-radius:8px;font-size:1rem;font-family:inherit"></textarea>
        <label for="url">Website or social link</label>
        <input id="url" name="url" type="url" maxlength="500" autocomplete="off" placeholder="https://…">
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
  if (!group) return renderVillageNotFound(url, village.slug);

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

/** POST /post — feed posting for Village Owners and Editors only (text-first v1). */
async function handleFeedPost(request, env, village, url) {
  if (request.method === 'GET') return renderPostForm(village, url);
  const email = await getSessionEmail(request, env);
  if (!email || !(await canModerateVillage(env, email, village.id))) {
    return htmlPage('Sign in required', `
      <h1>Posting to the ${escapeHtml(village.name)} feed</h1>
      <div class="banner err">Only Village Owners and Editors can post here. Sign in with an account that has one of those roles for this village.</div>
      <p><a href="/">← Back to ${escapeHtml(village.name)}</a></p>`);
  }

  const formData = await request.formData();
  const body = String(formData.get('body') || '').trim().slice(0, 2000);
  if (!body) return renderPostForm(village, url, 'Please write something first.');

  await run(env, `INSERT INTO posts (village_id, author_email, body, featured) VALUES (?, ?, ?, 0)`, [village.id, email, body]);
  const bodyHtml = `
    <h1>Posted!</h1>
    <div class="banner ok">Your post is live on the ${escapeHtml(village.name)} feed.</div>
    <p><a href="/">← Back to ${escapeHtml(village.name)}</a></p>`;
  return htmlPage('Posted', bodyHtml);
}

function renderPostForm(village, url, error) {
  const body = `
    <h1>Post to the ${escapeHtml(village.name)} feed</h1>
    ${error ? `<div class="banner err">${escapeHtml(error)}</div>` : ''}
    <div class="card">
      <form method="post" action="/post">
        <label for="body">Your post *</label>
        <textarea id="body" name="body" rows="6" required maxlength="2000" style="width:100%;padding:.6rem .75rem;border:1px solid #c9c2b0;border-radius:8px;font-size:1rem;font-family:inherit"></textarea>
        <button type="submit">Publish to feed</button>
      </form>
      <p class="muted">Text-first, chronological — no comments or likes by design.</p>
    </div>
    <p><a href="/">← Back to ${escapeHtml(village.name)}</a></p>`;
  return htmlPage('Post to the feed', body);
}

/* ---------- shared render helpers ---------- */

function formatEventWhen(utc) {
  const d = formatUkDate(utc);
  const t = formatUkTime(utc);
  return d && t ? `${d}, ${t}` : d || t;
}

function htmlPage(title, body) {
  return new Response(layout({ title, body }), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

function renderVillageNotFound(url, slug) {
  const body = `
    <h1>Village not found</h1>
    <div class="banner err">No village with the slug <span class="slug">${escapeHtml(slug)}</span> exists yet.</div>
    <p><a href="/request-village">Request a page for ${escapeHtml(slug)} →</a> — new villages are approved by a Site Owner.</p>
    <p><a href="/">← Village Hub home</a></p>`;
  return htmlPage('Village not found', body);
}

function redirect(path) {
  return new Response(null, { status: 302, headers: { Location: path } });
}