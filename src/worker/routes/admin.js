/**
 * /api/manage/* — governance endpoints (Phase 5). POST-redirect-GET: every mutation redirects
 * back to /manage with ?ok= or ?err= so the dashboard can show a banner without client JS.
 *
 * Guards follow the approval matrix in project.md: village-request review and Site Owner
 * management require Site Owner; co-owner granting, listing review and the moderation-level
 * setting require an owner of that village (or a Site Owner). Unknown callers fall through to
 * the login page via /manage?err=.
 */
import { getSessionEmail } from '../lib/auth.js';
import { getFirst, getAll, run } from '../lib/db.js';
import { isSiteOwner, grantVillageOwner, isVillageOwner } from '../lib/roles.js';
import { createVillageRequest } from './village-requests.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/; // same shape as routes/auth.js
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/; // subdomain labels: lowercase, hyphen-separated

function redirect(location) {
  return new Response(null, { status: 302, headers: { Location: location } });
}

function fail(message) {
  return redirect(`/manage?err=${encodeURIComponent(message)}`);
}

export async function handleAdminAction(request, env) {
  if (request.method !== 'POST') return fail('Method not allowed.');
  const url = new URL(request.url);
  const email = await getSessionEmail(request, env);
  if (!email) return fail('Please sign in first.');

  let form;
  try {
    form = await request.formData();
  } catch {
    return fail('Could not read the submitted form.');
  }

  const segs = url.pathname.replace(/^\/api\/manage\//, '').split('/').filter(Boolean);

  // POST /api/manage/village-requests/:id/approve|reject — Site Owner approval queue.
  if (segs[0] === 'village-requests' && segs.length === 3) {
    const id = Number(segs[1]);
    const action = segs[2];
    if (!Number.isInteger(id) || !['approve', 'reject'].includes(action)) return fail('Unknown admin action.');
    if (!(await isSiteOwner(env, email))) return fail('Site Owner approval required for that action.');

    const reqRow = await getFirst(env, `SELECT * FROM village_requests WHERE id = ?`, [id]);
    if (!reqRow) return fail('That village request no longer exists.');
    if (reqRow.status !== 'pending') return fail('That village request has already been reviewed.');

    if (action === 'reject') {
      await run(
        env,
        `UPDATE village_requests SET status = 'rejected', reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?`,
        [email, id],
      );
      return redirect('/manage?ok=' + encodeURIComponent(`Rejected village request #${id}.`));
    }

    // approve: create the village, make the requester its Village Owner, stamp the audit columns.
    const slug = String(reqRow.requested_slug || '').trim().toLowerCase();
    if (!SLUG_RE.test(slug)) return fail('Requested slug is not a valid subdomain label.');
    const existing = await getFirst(env, `SELECT id FROM villages WHERE slug = ?`, [slug]);
    if (existing) return fail(`A village with the slug "${slug}" already exists.`);

    const name = String(reqRow.requested_name || '').trim() || titleCase(slug.replace(/-/g, ' '));
    await run(
      env,
      `INSERT INTO villages (slug, name, moderation_level) VALUES (?, ?, 'approve_all')`,
      [slug, name],
    );
    const village = await getFirst(env, `SELECT id FROM villages WHERE slug = ?`, [slug]);
    await grantVillageOwner(env, reqRow.contact_email, village.id);
    await run(
      env,
      `UPDATE village_requests SET status = 'approved', reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?`,
      [email, id],
    );
    return redirect('/manage?ok=' + encodeURIComponent(`Approved "${name}" — ${reqRow.contact_email} is now its Village Owner.`));
  }

  // POST /api/manage/site-owners (action=add|remove) — Site Owner management.
  if (segs[0] === 'site-owners' && segs.length === 1) {
    if (!(await isSiteOwner(env, email))) return fail('Site Owner approval required for that action.');
    const target = String(form.get('email') || '').trim().toLowerCase();
    const action = String(form.get('action') || '');
    if (!EMAIL_RE.test(target)) return fail('Please enter a valid email address.');

    if (action === 'add') {
      await run(env, `INSERT OR IGNORE INTO users (email) VALUES (?)`, [target]);
      await run(env, `UPDATE users SET is_site_owner = 1 WHERE email = ?`, [target]);
      return redirect('/manage?ok=' + encodeURIComponent(`${target} is now a Site Owner.`));
    }
    if (action === 'remove') {
      const targetRow = await getFirst(env, `SELECT id FROM users WHERE email = ? AND is_site_owner = 1`, [target]);
      if (!targetRow) return fail(`${target} is not currently a Site Owner.`);
      const remaining = await getFirst(
        env,
        `SELECT COUNT(*) AS n FROM users WHERE is_site_owner = 1 AND email <> ?`,
        [target],
      );
      if (Number(remaining?.n ?? 0) === 0) return fail('Cannot remove the last Site Owner.');
      await run(env, `UPDATE users SET is_site_owner = 0 WHERE email = ?`, [target]);
      return redirect('/manage?ok=' + encodeURIComponent(`${target} is no longer a Site Owner.`));
    }
    return fail('Unknown site-owner action.');
  }

  // POST /api/manage/villages/:slug/members/grant-owner — Village Owner co-owner granting.
  if (segs[0] === 'villages' && segs.length === 4 && segs[2] === 'members' && segs[3] === 'grant-owner') {
    const slug = String(segs[1] || '').trim().toLowerCase();
    const village = await getFirst(env, `SELECT id FROM villages WHERE slug = ?`, [slug]);
    if (!village) return fail(`No village with the slug "${slug}".`);
    const callerIsOwner = await isVillageOwner(env, email, village.id);
    if (!(callerIsOwner || (await isSiteOwner(env, email)))) {
      return fail('Only an owner of that village (or a Site Owner) can grant co-owners.');
    }
    const target = String(form.get('email') || '').trim().toLowerCase();
    if (!EMAIL_RE.test(target)) return fail('Please enter a valid email address.');
    // v1 rule: grants only to emails that already have a users row (invitee must have signed in once).
    const targetRow = await getFirst(env, `SELECT id FROM users WHERE email = ?`, [target]);
    if (!targetRow) return fail(`${target} has not signed in yet — v1 can only grant co-owners to people with an account.`);
    await grantVillageOwner(env, target, village.id);
    return redirect('/manage?ok=' + encodeURIComponent(`${target} is now a Village Owner of ${slug}.`));
  }

  // POST /api/manage/villages/:slug/listings/:id/approve|reject — Village Owner listing queue.
  if (segs[0] === 'villages' && segs.length === 5 && segs[2] === 'listings') {
    const slug = String(segs[1] || '').trim().toLowerCase();
    const village = await getFirst(env, `SELECT * FROM villages WHERE slug = ?`, [slug]);
    if (!village) return fail(`No village with the slug "${slug}".`);
    if (!(await isVillageOwner(env, email, village.id)) && !(await isSiteOwner(env, email))) {
      return fail('Only an owner of that village (or a Site Owner) can review its listings.');
    }
    const id = Number(segs[3]);
    const action = segs[4];
    if (!Number.isInteger(id) || !['approve', 'reject'].includes(action)) return fail('Unknown admin action.');

    const listing = await getFirst(env, `SELECT * FROM listings WHERE id = ? AND village_id = ?`, [id, village.id]);
    if (!listing) return fail('That listing no longer exists.');
    if (listing.status !== 'pending') return fail(`That listing has already been reviewed (${listing.status}).`);

    if (action === 'reject') {
      await run(env, `UPDATE listings SET status = 'rejected', updated_at = datetime('now') WHERE id = ?`, [id]);
      return redirect('/manage?ok=' + encodeURIComponent(`Rejected listing #${id} in ${slug}.`));
    }
    // approve: publish. In an approve_featured_only village, approval also features the listing
    // (Decision Log 2026-12-09) — featured ordering pays off once pinning lands.
    const feature = village.moderation_level === 'approve_featured_only' ? 1 : 0;
    await run(
      env,
      `UPDATE listings SET status = 'published', featured = ?, updated_at = datetime('now') WHERE id = ?`,
      [feature, id],
    );
    return redirect('/manage?ok=' + encodeURIComponent(`Approved listing #${id} in ${slug}${feature ? ' (featured)' : ''}.`));
  }

  // POST /api/manage/villages/:slug/settings — Village Owner moderation-level setting.
  if (segs[0] === 'villages' && segs.length === 3 && segs[2] === 'settings') {
    const slug = String(segs[1] || '').trim().toLowerCase();
    const village = await getFirst(env, `SELECT id FROM villages WHERE slug = ?`, [slug]);
    if (!village) return fail(`No village with the slug "${slug}".`);
    if (!(await isVillageOwner(env, email, village.id)) && !(await isSiteOwner(env, email))) {
      return fail('Only an owner of that village (or a Site Owner) can change its settings.');
    }
    const level = String(form.get('moderation_level') || '');
    if (!['auto', 'approve_featured_only', 'approve_all'].includes(level)) return fail('Unknown moderation level.');
    await run(env, `UPDATE villages SET moderation_level = ? WHERE id = ?`, [level, village.id]);
    return redirect('/manage?ok=' + encodeURIComponent(`${slug} now uses "${level}" moderation.`));
  }

  // POST /api/manage/onboarding — "What best describes you?" role-intent capture (Phase 6).
  if (segs[0] === 'onboarding' && segs.length === 1) {
    const intent = String(form.get('intent') || '');
    if (!['resident', 'start_village', 'business_group'].includes(intent)) return fail('Unknown role intent.');

    if (intent === 'start_village') {
      // Same validation + spam control as the public form — one shared code path.
      const result = await createVillageRequest(env, {
        slug: String(form.get('slug') || ''),
        name: String(form.get('name') || ''),
        contactEmail: email,
        note: String(form.get('note') || ''),
      });
      if (!result.ok) return fail(result.error);
      await run(env, `UPDATE users SET role_intent = 'start_village' WHERE email = ?`, [email]);
      return redirect('/manage?ok=' + encodeURIComponent("Thanks! Your village request is in the Site Owner's approval queue."));
    }

    await run(env, `UPDATE users SET role_intent = ? WHERE email = ?`, [intent, email]);
    if (intent === 'resident') {
      return redirect('/manage?ok=' + encodeURIComponent('Saved — you are set up as a resident. Enjoy the village pages!'));
    }
    return redirect('/manage?ok=' + encodeURIComponent("Saved — use \"Suggest a listing\" on your village page to apply; each village's owners approve independently."));
  }

  return fail('Unknown admin action.');
}

function titleCase(text) {
  return text.replace(/(^|\s|-)([a-z])/g, (_, sep, ch) => sep + ch.toUpperCase());
}
