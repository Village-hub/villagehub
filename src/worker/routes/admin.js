/**
 * /api/manage/* — governance endpoints (Phase 5). POST-redirect-GET: every mutation redirects
 * back to /manage with ?ok= or ?err= so the dashboard can show a banner without client JS.
 *
 * Guards follow the approval matrix in project.md: village-request review and Site Owner
 * management require Site Owner; co-owner/editor granting, listing review, listing claims
 * and the moderation-level setting require an owner of that village (or a Site Owner).
 * Unknown callers fall through to the login page via /manage?err=.
 */
import { getSessionEmail } from '../lib/auth.js';
import { getFirst, getAll, run } from '../lib/db.js';
import { isSiteOwner, grantVillageRole, isVillageOwner, canModerateVillage, isListingOwner } from '../lib/roles.js';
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
    await grantVillageRole(env, reqRow.contact_email, village.id, 'owner');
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

  // POST /api/manage/villages/:slug/members/grant-owner|grant-editor — Village Owner member management.
  if (segs[0] === 'villages' && segs.length === 4 && segs[2] === 'members' && ['grant-owner', 'grant-editor'].includes(segs[3])) {
    const slug = String(segs[1] || '').trim().toLowerCase();
    const village = await getFirst(env, `SELECT id FROM villages WHERE slug = ?`, [slug]);
    if (!village) return fail(`No village with the slug "${slug}".`);
    const callerIsOwner = await isVillageOwner(env, email, village.id);
    if (!(callerIsOwner || (await isSiteOwner(env, email)))) {
      return fail('Only an owner of that village (or a Site Owner) can grant village roles.');
    }
    const target = String(form.get('email') || '').trim().toLowerCase();
    if (!EMAIL_RE.test(target)) return fail('Please enter a valid email address.');
    // v1 rule: grants only to emails that already have a users row (invitee must have signed in once).
    const targetRow = await getFirst(env, `SELECT id FROM users WHERE email = ?`, [target]);
    if (!targetRow) return fail(`${target} has not signed in yet — v1 can only grant roles to people with an account.`);
    const role = segs[3] === 'grant-editor' ? 'editor' : 'owner';
    await grantVillageRole(env, target, village.id, role);
    return redirect('/manage?ok=' + encodeURIComponent(`${target} is now a Village ${role} of ${slug}.`));
  }

  // POST /api/manage/villages/:slug/groups — Village Owner group-page CRUD (create/update/delete).
  if (segs[0] === 'villages' && segs.length >= 3 && segs[2] === 'groups') {
    const slug = String(segs[1] || '').trim().toLowerCase();
    const village = await getFirst(env, `SELECT id FROM villages WHERE slug = ?`, [slug]);
    if (!village) return fail(`No village with the slug "${slug}".`);
    if (!(await canModerateVillage(env, email, village.id)) && !(await isSiteOwner(env, email))) {
      return fail('Only an owner or editor of that village (or a Site Owner) can manage its group pages.');
    }

    const id = segs.length === 4 ? Number(segs[3]) : null; // /groups/:id → update|delete
    if (segs.length === 3) {
      // create
      const gSlug = String(form.get('slug') || '').trim().toLowerCase();
      const title = String(form.get('title') || '').trim();
      if (!SLUG_RE.test(gSlug)) return fail('Group page slug must be lowercase letters, numbers and hyphens.');
      if (!title) return fail('Group page needs a title.');
      const dupe = await getFirst(env, `SELECT id FROM group_pages WHERE village_id = ? AND slug = ?`, [village.id, gSlug]);
      if (dupe) return fail(`A group page with the slug "${gSlug}" already exists in ${slug}.`);
      await run(
        env,
        `INSERT INTO group_pages (village_id, slug, title, about, meets, activities, contacts, how_to_join, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`,
        [village.id, gSlug, title, String(form.get('about') || ''), String(form.get('meets') || ''),
         String(form.get('activities') || ''), String(form.get('contacts') || ''), String(form.get('how_to_join') || '')],
      );
      return redirect('/manage?ok=' + encodeURIComponent(`Created group page "${title}" in ${slug}.`));
    }

    if (!Number.isInteger(id)) return fail('Unknown admin action.');
    const existing = await getFirst(env, `SELECT * FROM group_pages WHERE id = ? AND village_id = ?`, [id, village.id]);
    if (!existing) return fail('That group page no longer exists.');

    if (String(form.get('_action') || '') === 'delete') {
      await run(env, `DELETE FROM group_pages WHERE id = ?`, [id]);
      return redirect('/manage?ok=' + encodeURIComponent(`Deleted group page #${id} in ${slug}.`));
    }

    // update (POST /api/manage/villages/:slug/groups/:id)
    const title = String(form.get('title') || '').trim();
    if (!title) return fail('Group page needs a title.');
    await run(
      env,
      `UPDATE group_pages SET title = ?, about = ?, meets = ?, activities = ?, contacts = ?, how_to_join = ? WHERE id = ?`,
      [title, String(form.get('about') || ''), String(form.get('meets') || ''), String(form.get('activities') || ''),
       String(form.get('contacts') || ''), String(form.get('how_to_join') || ''), id],
    );
    return redirect('/manage?ok=' + encodeURIComponent(`Updated group page "${title}" in ${slug}.`));
  }

  // POST /api/manage/villages/:slug/posts/:id/feature|unfeature|delete — Village Owner feed moderation.
  if (segs[0] === 'villages' && segs.length === 5 && segs[2] === 'posts') {
    const slug = String(segs[1] || '').trim().toLowerCase();
    const village = await getFirst(env, `SELECT id FROM villages WHERE slug = ?`, [slug]);
    if (!village) return fail(`No village with the slug "${slug}".`);
    if (!(await canModerateVillage(env, email, village.id)) && !(await isSiteOwner(env, email))) {
      return fail('Only an owner or editor of that village (or a Site Owner) can moderate its feed.');
    }
    const id = Number(segs[3]);
    const action = segs[4];
    if (!Number.isInteger(id) || !['feature', 'unfeature', 'delete'].includes(action)) return fail('Unknown admin action.');

    const post = await getFirst(env, `SELECT * FROM posts WHERE id = ? AND village_id = ?`, [id, village.id]);
    if (!post) return fail('That feed post no longer exists.');

    if (action === 'delete') {
      await run(env, `DELETE FROM posts WHERE id = ?`, [id]);
      return redirect('/manage?ok=' + encodeURIComponent(`Deleted feed post #${id} in ${slug}.`));
    }
    // feature: pinning is exclusive — one featured post drives the village summary block.
    const featured = action === 'feature' ? 1 : 0;
    if (featured) await run(env, `UPDATE posts SET featured = 0 WHERE village_id = ?`, [village.id]);
    await run(env, `UPDATE posts SET featured = ? WHERE id = ?`, [featured, id]);
    return redirect('/manage?ok=' + encodeURIComponent(featured ? `Pinned feed post #${id} in ${slug}.` : `Unpinned feed post #${id} in ${slug}.`));
  }

  // POST /api/manage/villages/:slug/listings/claim — owner-mediated listing claim (Phase 5).
  if (segs[0] === 'villages' && segs.length === 4 && segs[2] === 'listings' && segs[3] === 'claim') {
    const slug = String(segs[1] || '').trim().toLowerCase();
    const village = await getFirst(env, `SELECT id FROM villages WHERE slug = ?`, [slug]);
    if (!village) return fail(`No village with the slug "${slug}".`);
    // Owner-only (Decision Log 2026-12-10): same guard as listing approve/reject below. An
    // unguarded claim let any signed-in user self-elevate to Village Editor in any village;
    // businesses/groups establish identity through /submit + an owner granting them editor.
    if (!(await isVillageOwner(env, email, village.id)) && !(await isSiteOwner(env, email))) {
      return fail('Only an owner of that village (or a Site Owner) can record claims.');
    }
    const id = Number(form.get('listing_id') || '');
    if (!Number.isInteger(id)) return fail('Unknown listing.');
    const listing = await getFirst(env, `SELECT * FROM listings WHERE id = ? AND village_id = ?`, [id, village.id]);
    if (!listing) return fail('That listing no longer exists.');
    if (listing.owner_user_id) {
      const ownerRow = await getFirst(env, `SELECT email FROM users WHERE id = ?`, [listing.owner_user_id]);
      return fail(`That listing already has an owner (${ownerRow?.email ?? 'unknown'}).`);
    }
    // The caller is already an owner or Site Owner, so this is a no-op for owners (NOT EXISTS
    // guard) and merely gives a non-member Site Owner an editor membership row.
    const userId = await grantVillageRole(env, email, village.id, 'editor');
    if (!userId) return fail('Could not record your claim — please sign in again.');
    await run(env, `UPDATE listings SET owner_user_id = ?, updated_at = datetime('now') WHERE id = ?`, [userId, id]);
    // Migration 0006 invariant: the primary pointer always has a matching listing_owners row.
    await run(env, `INSERT OR IGNORE INTO listing_owners (listing_id, user_id) VALUES (?, ?)`, [id, userId]);
    return redirect('/manage?ok=' + encodeURIComponent(`Claim recorded for listing #${id} in ${slug} — you are now its listed owner.`));
  }

  // POST /api/manage/villages/:slug/listings/owners (action=add|remove|transfer) — listing
  // ownership succession (migration 0006). Groups/clubs/businesses pass ownership on when
  // organisers change over time: any current owner of the listing manages its owner set
  // self-serve; Village Owner/Site Owner keep a governance override (same guard as approve/reject).
  // Scope is per listing row (= per village): a club spanning three villages manages each
  // village's owner set independently, consistent with "each village's owners approve independently".
  if (segs[0] === 'villages' && segs.length === 4 && segs[2] === 'listings' && segs[3] === 'owners') {
    const slug = String(segs[1] || '').trim().toLowerCase();
    const village = await getFirst(env, `SELECT id FROM villages WHERE slug = ?`, [slug]);
    if (!village) return fail(`No village with the slug "${slug}".`);
    const action = String(form.get('action') || '');
    if (!['add', 'remove', 'transfer'].includes(action)) return fail('Unknown listing-owner action.');
    const target = String(form.get('email') || '').trim().toLowerCase();
    if (!EMAIL_RE.test(target)) return fail('Please enter a valid email address.');
    const id = Number(form.get('listing_id') || '');
    if (!Number.isInteger(id)) return fail('Unknown listing.');
    const listing = await getFirst(env, `SELECT * FROM listings WHERE id = ? AND village_id = ?`, [id, village.id]);
    if (!listing) return fail('That listing no longer exists.');

    // Guard: current owner of THIS listing (self-serve succession), or governance override.
    const callerIsOwner = await isListingOwner(env, email, id);
    const callerIsGovernance = (await isVillageOwner(env, email, village.id)) || (await isSiteOwner(env, email));
    if (!callerIsOwner && !callerIsGovernance) {
      return fail('Only an owner of that listing (or its Village Owner / a Site Owner) can manage ownership.');
    }

    // v1 rule: ownership changes only involve emails that already have a users row.
    const targetRow = await getFirst(env, `SELECT id FROM users WHERE email = ?`, [target]);
    if (!targetRow) return fail(`${target} has not signed in yet — v1 can only grant roles to people with an account.`);

    if (action === 'add') {
      await run(env, `INSERT OR IGNORE INTO listing_owners (listing_id, user_id) VALUES (?, ?)`, [id, targetRow.id]);
      // Invariant: a listing with no primary pointer adopts its first owner.
      await run(env, `UPDATE listings SET owner_user_id = ?, updated_at = datetime('now') WHERE id = ? AND owner_user_id IS NULL`, [targetRow.id, id]);
      return redirect('/manage?ok=' + encodeURIComponent(`${target} is now an owner of listing #${id} in ${slug}.`));
    }

    if (action === 'remove') {
      const membership = await getFirst(env, `SELECT 1 AS ok FROM listing_owners WHERE listing_id = ? AND user_id = ?`, [id, targetRow.id]);
      if (!membership) return fail(`${target} is not currently an owner of that listing.`);
      // Last-owner guard (mirrors "Cannot remove the last Site Owner"): succession happens by
      // adding a replacement first, then removing the old owner — ownership never empties.
      const remaining = await getFirst(env, `SELECT COUNT(*) AS n FROM listing_owners WHERE listing_id = ?`, [id]);
      if (Number(remaining?.n ?? 0) <= 1) return fail('Cannot remove the last owner of that listing — add a replacement first.');
      await run(env, `DELETE FROM listing_owners WHERE listing_id = ? AND user_id = ?`, [id, targetRow.id]);
      // Invariant: if the removed user was the primary pointer, re-point it at the earliest-added remaining owner.
      const after = await getFirst(env, `SELECT owner_user_id FROM listings WHERE id = ?`, [id]);
      if (Number(after?.owner_user_id ?? -1) === Number(targetRow.id)) {
        const next = await getFirst(env, `SELECT user_id FROM listing_owners WHERE listing_id = ? ORDER BY added_at ASC, user_id ASC LIMIT 1`, [id]);
        await run(env, `UPDATE listings SET owner_user_id = ?, updated_at = datetime('now') WHERE id = ?`, [next?.user_id ?? null, id]);
      }
      return redirect('/manage?ok=' + encodeURIComponent(`${target} is no longer an owner of listing #${id} in ${slug}.`));
    }

    // action === 'transfer': primary ownership moves to the target and the old primary is demoted
    // out of the set. Self-serve transfers require being the current primary owner; governance can override.
    const callerRow = await getFirst(env, `SELECT id FROM users WHERE email = ?`, [email]);
    const selfServeTransfer = callerIsOwner && Number(listing.owner_user_id ?? -1) === Number(callerRow?.id ?? -2);
    if (!selfServeTransfer && !callerIsGovernance) {
      return fail('Only the current primary owner of that listing (or its Village Owner / a Site Owner) can transfer ownership.');
    }
    await run(env, `INSERT OR IGNORE INTO listing_owners (listing_id, user_id) VALUES (?, ?)`, [id, targetRow.id]);
    const oldPrimary = Number(listing.owner_user_id ?? -1);
    await run(env, `UPDATE listings SET owner_user_id = ?, updated_at = datetime('now') WHERE id = ?`, [targetRow.id, id]);
    if (oldPrimary > 0 && oldPrimary !== Number(targetRow.id)) {
      await run(env, `DELETE FROM listing_owners WHERE listing_id = ? AND user_id = ?`, [id, oldPrimary]);
    }
    return redirect('/manage?ok=' + encodeURIComponent(`Primary ownership of listing #${id} in ${slug} transferred to ${target}.`));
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
