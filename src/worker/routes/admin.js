/**
 * /api/manage/* - governance endpoints (Phase 5). POST-redirect-GET: every mutation redirects
 * back to /manage with ?ok= or ?err= so the dashboard can show a banner without client JS.
 *
 * Guards follow the approval matrix in project.md: village-request review and Site Owner
 * management require Site Owner; co-owner/editor granting, listing review, listing claims
 * and the moderation-level setting require an owner of that village (or a Site Owner).
 * Unknown callers fall through to the login page via /manage?err=.
 *
 * v0.2.0 adds self-service account erasure (POST /api/manage/account/delete): typed-email
 * confirmation, last-Site-Owner and sole-Village-Owner guards, then one atomic explicit batch -
 * no reliance on FK cascades (`PRAGMA foreign_keys = ON` is never issued in this codebase).
 */
import { verifySession, clearedSessionCookie, parseCookies, SESSION_COOKIE } from '../lib/auth.js';
import { registryAction } from './registry.js';
import { listingAction } from './listings.js';
import { decideListing, residentErasure, setDisplayName, changeContributorBadge, decideContributorBadge, setChallenge } from '../lib/db.js';
import { residentAction } from './residents.js';
import { notifyListingDecision, notifyClosedClaims } from '../lib/review-mail.js';
import { parseVillageContent } from '../lib/village-content.js';
import { parseChallenge } from './challenges.js';
import { getFirst, getAll, run, batch, changeListingOwners, assignFirstOwner, eraseClaimData, registryVillage, saveVillageSettings, saveVillageContent, saveVillageLocation, saveVillageCounty, setHomeVillage, clearHomeVillage, homeVillage } from '../lib/db.js';
import { parseDistricts, parseCoordinates } from '../lib/location.js';
import { countyBySlug } from '../lib/counties.js';
import { isSiteOwner, grantVillageRole, isVillageOwner, canModerateVillage, isListingOwner } from '../lib/roles.js';
import { EMAIL_RE, SLUG_RE, isVillageSlug, isFacebookUrl, isInstagramUrl } from '../lib/validate.js';
import { GOVERNANCE_ACTIONS as GA, governanceEvent, recordGovernanceEvent } from '../lib/governance.js';
import { layout, redirect } from '../lib/html.js';
import { createVillageRequest, openVillage, createdMessage } from './village-requests.js';

function settingsSection(segs, form) {
  if (['site-owners', 'village-requests'].includes(segs[0])) return 'site';
  if (segs[0] !== 'villages') return '';
  if (form.get('section') === 'site') return 'site';
  if (segs[2] === 'listings' && ['owners', 'claim'].includes(segs[3])) return 'business';
  return 'village';
}

/** Deletion-specific failure: bounce back to the typed-email interstitial with an err banner. */
function failDelete(message) {
  return redirect(`/manage?confirm-delete=1&err=${encodeURIComponent(message)}`);
}

export async function handleAdminAction(request, env) {
  let section = '';
  const back = (key, message) => redirect('/manage?' + key + '=' + encodeURIComponent(message) +
    (section ? '&section=' + section : ''));
  const fail = message => back('err', message);
  if (request.method !== 'POST') return fail('Method not allowed.');
  const url = new URL(request.url);
  const session = parseCookies(request.headers.get('cookie') || '')[SESSION_COOKIE];
  const email = await verifySession(env, session);
  if (!email) return fail('Please sign in first.');

  let form;
  try {
    form = await request.formData();
  } catch {
    return fail('Could not read the submitted form.');
  }

  const segs = url.pathname.replace(/^\/api\/manage\//, '').split('/').filter(Boolean);
  if (segs.join('/') === 'account/contributor') {
    const action = form.get('action');
    const username = String(form.get('github_username') || '').trim();
    if (!['request', 'withdraw', 'show', 'hide'].includes(action)) return fail('Unknown badge action.');
    if (action === 'request' && (username.length > 39 || !/^[a-z0-9]+(-[a-z0-9]+)*$/i.test(username))) {
      return fail('Enter your GitHub username without @ or a profile URL. Use letters, numbers and single hyphens between words.');
    }
    const result = await changeContributorBadge(env, email, action, username);
    if (!result.meta.changes) return fail('Check your current badge status before trying again.');
    return back('ok', action === 'request' ? 'GitHub username submitted for review.' : 'Badge settings updated.');
  }
  if (segs.join('/') === 'site/contributor') {
    if (!(await isSiteOwner(env, email))) return fail('Site Owner approval required for that action.');
    const feedback = (key, message) => redirect('/manage?section=site&badges=1&' + key + '=' + encodeURIComponent(message) + '#badge-review');
    const action = form.get('action');
    const id = form.get('user_id');
    const username = form.get('github_username');
    const actions = { approve: GA.contributorApproved, decline: GA.contributorDeclined, revoke: GA.contributorRevoked };
    if (!Object.hasOwn(actions, action) || !/^[1-9]\d*$/.test(id) || typeof username !== 'string') return feedback('err', 'Invalid badge decision.');
    const result = await decideContributorBadge(env, email, id, username, action);
    if (!result.meta.changes) return feedback('err', 'Check whether the request has changed or that username already has an approved badge.');
    await recordGovernanceEvent(env, email, actions[action], { targetType: 'user', targetId: id });
    return feedback('ok', action === 'approve' ? 'Badge approved. It stays hidden until the member chooses Show badge in My account.' :
      action === 'decline' ? 'Badge request declined.' : 'Badge revoked.');
  }
  if (segs.join('/') === 'account/display-name') {
    const value = form.get('display_name');
    if (typeof value !== 'string' || value.trim().length > 40 || /[@\x00-\x1f]/.test(value)) {
      return redirect('/manage?account=1&err=Use+up+to+40+characters+without+email+addresses+or+%40+signs.');
    }
    await setDisplayName(env, email, value.trim());
    return redirect('/manage?account=1&ok=Display+name+saved.');
  }
  section = settingsSection(segs, form);
  if (segs[0] === 'residents') {
    return residentAction(env, email, segs.slice(1), form, url, session);
  }

  // POST /api/manage/home-village - join a village and make it home, or clear the home choice.
  // Uses resident membership, so it grants no role and never touches village_members.
  if (segs[0] === 'home-village' && segs.length === 1) {
    const homeError = message => redirect('/manage?home-village=1&err=' + encodeURIComponent(message));
    const slug = String(form.get('village') || '').trim().toLowerCase();
    if (!slug) {
      await clearHomeVillage(env, email);
      return back('ok', 'Your home village has been removed.');
    }
    if (!isVillageSlug(slug)) return homeError('Choose a village from the list.');
    if (!(await setHomeVillage(env, email, slug))) return homeError('That village is not available. Choose another from the list.');
    const chosen = await homeVillage(env, email);
    return back('ok', `${chosen?.name || slug} is now your home village.`);
  }
  if (segs[0] === 'registry' && segs.length === 2) return registryAction(env, email, segs[1], form);
  if (segs[0] === 'villages' && segs[1]) {
    const target = await registryVillage(env, segs[1].trim().toLowerCase());
    if (target?.status === 'suspended') return fail('This village is temporarily suspended.');
  }

  // POST /api/manage/village-requests/:id/approve|reject - Site Owner approval queue.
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
      // Governance audit trail (migration 0009): who rejected which request. target_id is the
      // request's own id; village_slug stays '' - no village exists yet for a rejection.
      await recordGovernanceEvent(env, email, GA.villageRequestRejected, { targetType: 'village_request', targetId: String(id), detail: `contact ${reqRow.contact_email}` });
      return back('ok', `Rejected village request #${id}.`);
    }

    // approve: create the village, make the requester its Village Owner, stamp the audit columns.
    const made = await openVillage(env, reqRow, email);
    if (made.error) return fail(made.error);
    return back('ok', `Approved "${made.name}" - ${reqRow.contact_email} is now its Village Owner.`);
  }

  // POST /api/manage/site-owners (action=add|remove) - Site Owner management.
  if (segs[0] === 'site-owners' && segs.length === 1) {
    if (!(await isSiteOwner(env, email))) return fail('Site Owner approval required for that action.');
    const target = String(form.get('email') || '').trim().toLowerCase();
    const action = String(form.get('action') || '');
    if (!EMAIL_RE.test(target)) return fail('Please enter a valid email address.');

    if (action === 'add') {
      await run(env, `INSERT OR IGNORE INTO users (email) VALUES (?)`, [target]);
      await run(env, `UPDATE users SET is_site_owner = 1 WHERE email = ?`, [target]);
      // Governance audit trail (migration 0009): closes the accountability-trail concern flagged
      // in Decision Log 2026-12-08. target_id '' - the users row may not exist yet for a ghost add.
      await recordGovernanceEvent(env, email, GA.siteOwnerAdded, { targetType: 'user', detail: target });
      return back('ok', `${target} is now a Site Owner.`);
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
      // Governance audit trail (migration 0009).
      await recordGovernanceEvent(env, email, GA.siteOwnerRemoved, { targetType: 'user', detail: target });
      return back('ok', `${target} is no longer a Site Owner.`);
    }
    return fail('Unknown site-owner action.');
  }

  // POST /api/manage/villages/:slug/members/grant-owner|grant-editor - Village Owner member management.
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
    if (!targetRow) return fail(`${target} has not signed in yet - v1 can only grant roles to people with an account.`);
    const role = segs[3] === 'grant-editor' ? 'editor' : 'owner';
    await grantVillageRole(env, target, village.id, role);
    // Governance audit trail (migration 0009): explicit grants only. The claim endpoint's
    // editor-grant is a self-serve consequence of an owner-mediated act, not an appointment -
    // deliberately unrecorded here to keep the trail about governance decisions.
    await recordGovernanceEvent(env, email, GA.villageRoleGranted, { targetType: 'user', villageSlug: slug, detail: `${role} → ${target}` });
    return back('ok', `${target} is now a Village ${role} of ${slug}.`);
  }

  // POST /api/manage/villages/:slug/groups - Village Owner group-page CRUD (create/update/delete).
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
      return back('ok', `Created group page "${title}" in ${slug}.`);
    }

    if (!Number.isInteger(id)) return fail('Unknown admin action.');
    const existing = await getFirst(env, `SELECT * FROM group_pages WHERE id = ? AND village_id = ?`, [id, village.id]);
    if (!existing) return fail('That group page no longer exists.');

    if (String(form.get('_action') || '') === 'delete') {
      await run(env, `DELETE FROM group_pages WHERE id = ?`, [id]);
      return back('ok', `Deleted group page #${id} in ${slug}.`);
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
    return back('ok', `Updated group page "${title}" in ${slug}.`);
  }

  // POST /api/manage/villages/:slug/posts/:id/feature|unfeature|delete - Village Owner feed moderation.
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
      // Governance audit trail (migration 0009): the post row is gone, so the surviving record of
      // the deletion lives here - actor, target post id and the author's email as detail.
      await recordGovernanceEvent(env, email, GA.postDeleted, { targetType: 'post', targetId: String(id), villageSlug: slug, detail: `author ${post.author_email}` });
      return back('ok', `Deleted feed post #${id} in ${slug}.`);
    }
    // feature: pinning is exclusive - one featured post drives the village summary block.
    const featured = action === 'feature' ? 1 : 0;
    if (featured) await run(env, `UPDATE posts SET featured = 0 WHERE village_id = ?`, [village.id]);
    await run(env, `UPDATE posts SET featured = ? WHERE id = ?`, [featured, id]);
    return back('ok', featured ? `Pinned feed post #${id} in ${slug}.` : `Unpinned feed post #${id} in ${slug}.`);
  }

  if (segs[0] === 'villages' && segs[2] === 'listings') {
    if (segs.length === 4 && segs[3] === 'create') {
      return listingAction(env, email, form, segs[1], null, 'create');
    }
    if (segs.length === 5 && ['edit', 'archive', 'restore', 'request-claim', 'review-claim', 'share', 'pin', 'unpin', 'move-pin', 'confirm-details'].includes(segs[4])) {
      return listingAction(env, email, form, segs[1], Number(segs[3]), segs[4]);
    }
  }

  // POST /api/manage/villages/:slug/listings/claim - owner-mediated listing claim (Phase 5).
  if (segs[0] === 'villages' && segs.length === 4 && segs[2] === 'listings' && segs[3] === 'claim') {
    const slug = String(segs[1] || '').trim().toLowerCase();
    const village = await getFirst(env, `SELECT id FROM villages WHERE slug = ?`, [slug]);
    if (!village) return fail(`No village with the slug "${slug}".`);
    // Legacy governance override. Claiming never grants a village role.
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
    const user = await getFirst(env, 'SELECT id FROM users WHERE email = ?', [email]);
    const assignment = user && await assignFirstOwner(env, listing, { overrideId: user.id });
    if (!assignment) return fail('Listing unavailable.');
    await recordGovernanceEvent(env, email, GA.listingClaimed, { targetType: 'listing', targetId: id, villageSlug: slug });
    await notifyClosedClaims(env, id, assignment);
    return back('ok', `Claim recorded for listing #${id} in ${slug} - you are now its listed owner.`);
  }

  // POST /api/manage/villages/:slug/listings/owners (action=add|remove|transfer) - listing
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
    if (!targetRow) return fail(`${target} has not signed in yet - v1 can only grant roles to people with an account.`);

    if (!listing.owner_user_id && (action === 'add' || action === 'transfer')) {
      const assignment = await assignFirstOwner(env, listing, { overrideId: targetRow.id });
      if (!assignment) return fail('Listing unavailable.');
      await recordGovernanceEvent(env, email, GA.listingClaimed, { targetType: 'listing', targetId: id, villageSlug: slug });
      await notifyClosedClaims(env, id, assignment);
      return back('ok', 'Listing owner appointed.');
    }

    if (action === 'add') {
      if (!await changeListingOwners(env, listing, email, targetRow.id, action)) {
        return fail('Already an owner or the listing has changed.');
      }
      return back('ok', `${target} is now an owner of listing #${id} in ${slug}.`);
    }

    if (action === 'remove') {
      const membership = await getFirst(env, `SELECT 1 AS ok FROM listing_owners WHERE listing_id = ? AND user_id = ?`, [id, targetRow.id]);
      if (!membership) return fail(`${target} is not currently an owner of that listing.`);
      if (!await changeListingOwners(env, listing, email, targetRow.id, action)) {
        return fail('Cannot remove the last owner of that listing or change a stale listing. Refresh and check the owners.');
      }
      return back('ok', `${target} is no longer an owner of listing #${id} in ${slug}.`);
    }

    // action === 'transfer': primary ownership moves to the target and the old primary is demoted
    // out of the set. Self-serve transfers require being the current primary owner; governance can override.
    const callerRow = await getFirst(env, `SELECT id FROM users WHERE email = ?`, [email]);
    const selfServeTransfer = callerIsOwner && Number(listing.owner_user_id ?? -1) === Number(callerRow?.id ?? -2);
    if (!selfServeTransfer && !callerIsGovernance) {
      return fail('Only the current primary owner of that listing (or its Village Owner / a Site Owner) can transfer ownership.');
    }
    if (!await changeListingOwners(env, listing, email, targetRow.id, action)) {
      return fail('Choose a different primary owner or refresh the listing before transferring.');
    }
    return back('ok', `Primary ownership of listing #${id} in ${slug} transferred to ${target}.`);
  }

  // POST /api/manage/villages/:slug/listings/:id/approve|reject - Village Owner listing queue.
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
    if (listing.archived_at) return fail('Restore the listing before reviewing it.');
    if (listing.status !== 'pending') return fail(`That listing has already been reviewed (${listing.status}).`);

    const approved = action === 'approve';
    const feature = approved && village.moderation_level === 'approve_featured_only';
    const change = await decideListing(env, village.id, id, approved, feature);
    if (!change.meta.changes) return fail('That listing has already changed.');
    await recordGovernanceEvent(env, email, approved ? GA.listingApproved : GA.listingRejected,
      { targetType: 'listing', targetId: String(id), villageSlug: slug });
    const sent = await notifyListingDecision(env, village, id, approved);
    const message = `${approved ? 'Approved' : 'Rejected'} listing #${id} in ${slug}${feature ? ' (featured)' : ''}.`;
    return back('ok', sent ? message : message + ' Some notifications could not be confirmed.');
  }

  // POST /api/manage/villages/:slug/settings - Village Owner moderation-level setting.
  if (segs[0] === 'villages' && segs.length === 3 && ['settings', 'content', 'location', 'challenge'].includes(segs[2])) {
    const slug = String(segs[1] || '').trim().toLowerCase();
    const village = await getFirst(env, `SELECT id, slug, county, place FROM villages WHERE slug = ?`, [slug]);
    if (!village) return fail(`No village with the slug "${slug}".`);
    if (!(await isVillageOwner(env, email, village.id)) && !(await isSiteOwner(env, email))) {
      return fail('Only an owner of that village (or a Site Owner) can change its settings.');
    }
    if (segs[2] === 'challenge') {
      const { goal, error } = parseChallenge(form);
      if (error) return fail(error);
      const result = await setChallenge(env, village.id, goal);
      if (!result.meta.changes) return fail('This village is unavailable.');
      await recordGovernanceEvent(env, email, GA.registryChanged, {
        targetType: 'village', targetId: String(village.id), villageSlug: slug,
        detail: goal ? `challenge ${goal.month} ${goal.kind} ${goal.target}` : 'challenge off',
      });
      return back('ok', goal ? 'Monthly challenge saved.' : 'Monthly challenge turned off.');
    }
    if (segs[2] === 'location') {
      const { districts, error } = parseDistricts(form.get('postcode_districts'));
      if (error) return fail(error);
      const point = parseCoordinates(form.get('latitude'), form.get('longitude'));
      if (point.error) return fail(point.error);
      // The county is part of the address, so only a Site Owner sets it and the change is audited.
      const county = String(form.get('county') || '').trim();
      if (county && county !== village.county && await isSiteOwner(env, email)) {
        const where = countyBySlug(county);
        if (!where) return fail('Choose a county from the list.');
        if (!await saveVillageCounty(env, village, where.slug)) return fail(`${where.name} already has a village with that address.`);
        await recordGovernanceEvent(env, email, GA.registryChanged, {
          targetType: 'village', targetId: String(village.id), villageSlug: slug, detail: 'county ' + where.slug,
        });
      }
      await saveVillageLocation(env, village.id, districts, point.latitude, point.longitude);
      return back('ok', `Updated the postcode and location for ${slug}.`);
    }
    if (segs[2] === 'content') {
      const { content, error } = parseVillageContent(form);
      if (error) return fail(error);
      await saveVillageContent(env, village.id, content);
      return back('ok', `Updated public details for ${slug}.`);
    }
    const level = String(form.get('moderation_level') || '');
    if (!['auto', 'approve_featured_only', 'approve_all'].includes(level)) return fail('Unknown moderation level.');
    // Decision 6 (pulled forward from Phase 8, migration 0010): the village's Facebook page.
    // Loose facebook.com/fb.com host check at the write point; render points re-check stored values.
    const fbRaw = String(form.get('facebook_url') || '').trim();
    if (fbRaw && !isFacebookUrl(fbRaw)) {
      return fail('The Facebook page URL must be an http(s) link on facebook.com or fb.com.');
    }
    const instagram = form.has('instagram_url') ? String(form.get('instagram_url')).trim() : null;
    if (instagram && !isInstagramUrl(instagram)) return fail('Use an Instagram profile URL like https://www.instagram.com/yourvillage/');
    await saveVillageSettings(env, village.id, level, fbRaw, instagram);
    const okMsg = fbRaw
      ? `${slug} now uses "${level}" moderation and links its Facebook page.`
      : `${slug} now uses "${level}" moderation.`;
    return back('ok', okMsg);
  }

  // POST /api/manage/onboarding - "What best describes you?" role-intent capture (Phase 6).
  if (segs[0] === 'onboarding' && segs.length === 1) {
    const intent = String(form.get('intent') || '');
    if (!['resident', 'start_village', 'business_group'].includes(intent)) return fail('Unknown role intent.');

    if (intent === 'start_village') {
      // Same validation + spam control as the public form - one shared code path.
      const result = await createVillageRequest(env, {
        slug: String(form.get('slug') || ''),
        name: String(form.get('name') || ''),
        county: String(form.get('county') || ''),
        contactEmail: email,
        note: String(form.get('note') || ''),
        verified: true,
      });
      if (!result.ok) return fail(result.error);
      await run(env, `UPDATE users SET role_intent = 'start_village' WHERE email = ?`, [email]);
      const message = result.created ? createdMessage(result.created)
        : result.similar ? `Thanks - a village with a similar name (${result.similar}) already exists, so a Site Owner will check your request and contact you via email.`
        : 'Thanks - your request is in the queue. A Site Owner will review it and contact you via email.';
      return back('ok', message);
    }

    await run(env, `UPDATE users SET role_intent = ? WHERE email = ?`, [intent, email]);
    if (intent === 'resident') {
      return back('ok', 'Saved - you are set up as a resident. Choose Join village on a village page to follow it.');
    }
    return redirect('/manage?organisation=1');
  }

  // POST /api/manage/account/delete - self-service account erasure (v0.2.0). Typed-email
  // confirmation; guards refuse to strand governance roles; one explicit atomic batch removes
  // every user-keyed row (no FK-cascade reliance - see lib/db.js batch()). Text columns that
  // merely *mention* the email (posts.author_email, events.created_by_email, village_requests.
  // contact_email/reviewed_by) are deliberately kept as attribution/audit history per Decision ②.
  if (segs[0] === 'account' && segs.length === 2 && segs[1] === 'delete') {
    const confirmEmail = String(form.get('confirm_email') || '').trim().toLowerCase();
    if (!EMAIL_RE.test(confirmEmail)) return failDelete('Please enter a valid email address.');

    // Typed confirmation must match the signed-in identity exactly - no deleting someone else's account.
    if (confirmEmail !== String(email).toLowerCase()) {
      return failDelete('The email you typed does not match your signed-in session.');
    }

    const userRow = await getFirst(env, `SELECT id FROM users WHERE email = ?`, [String(email).toLowerCase()]);
    if (!userRow) return failDelete('No account was found for that address - nothing to delete.');

    // Guard 1: never strand the platform. A Site Owner may only self-delete while at least one
    // other Site Owner remains (mirrors the site-owners remove endpoint's last-owner guard).
    if (await isSiteOwner(env, email)) {
      const remaining = await getFirst(
        env,
        `SELECT COUNT(*) AS n FROM users WHERE is_site_owner = 1 AND email <> ?`,
        [String(email).toLowerCase()],
      );
      if (Number(remaining?.n ?? 0) === 0) return failDelete('You are the last Site Owner - promote another Site Owner before deleting your account.');
    }

    // Guard 2: never strand a village. Village Owner memberships may only be deleted while each
    // affected village keeps at least one other owner (editor rows and non-owner villages pass).
    const ownedVillages = await getAll(
      env,
      `SELECT vm.village_id FROM village_members vm WHERE vm.user_id = ? AND vm.role = 'owner'`,
      [userRow.id],
    );
    for (const row of ownedVillages) {
      const remaining = await getFirst(
        env,
        `SELECT COUNT(*) AS n FROM village_members WHERE village_id = ? AND role = 'owner' AND user_id <> ?`,
        [row.village_id, userRow.id],
      );
      if (Number(remaining?.n ?? 0) === 0) {
        const v = await getFirst(env, `SELECT slug FROM villages WHERE id = ?`, [row.village_id]);
        return failDelete(`You are the only Village Owner of "${v?.slug ?? row.village_id}" - grant another owner first.`);
      }
    }

    // Explicit, ordered deletes (D1 runs a batch in one transaction): listing_owners goes first
    // so the re-pointing subquery below only ever sees surviving co-owners as candidates. The
    // governance audit row rides in the SAME batch - if any statement fails, none lands, so the
    // trail can never claim an erasure that didn't happen (and vice versa).
    await batch(env, [
      ...eraseClaimData(userRow.id, email),
      { sql: `DELETE FROM listing_owners WHERE user_id = ?`, params: [userRow.id] },
      {
        sql: `UPDATE listings SET owner_user_id = (
                SELECT lo.user_id FROM listing_owners lo WHERE lo.listing_id = listings.id
                ORDER BY lo.added_at ASC, lo.user_id ASC LIMIT 1
              ), updated_at = datetime('now')
              WHERE owner_user_id = ?`,
        params: [userRow.id],
      },
      ...residentErasure(userRow.id),
      { sql: `DELETE FROM village_members WHERE user_id = ?`, params: [userRow.id] },
      { sql: `DELETE FROM magic_links WHERE email = ?`, params: [String(email).toLowerCase()] },
      { sql: `DELETE FROM users WHERE id = ?`, params: [userRow.id] },
      // Governance audit trail (migration 0009): self-service erasure is recorded with the erased
      // identity as actor - it's a record that an account was erased, not an admin appointment.
      governanceEvent(env, email, GA.accountErased, { targetType: 'account', targetId: String(userRow.id), detail: `erased users.id=${userRow.id}` }),
    ]);

    const url = new URL(request.url);
    const secure = url.protocol === 'https:';
    // Direct confirmation page rather than a PRG redirect: deletion destroys the session by
    // definition, so there is no authenticated dashboard to bounce back to - same pattern as
    // village.js's "Posted!"/"Thank you!" pages. The cleared-cookie header still rides along.
    const body = `
      <h1>Account deleted</h1>
      <div class="banner ok">Your account has been permanently erased - your identity, memberships and listing ownership are gone. Published content remains public. Internal attribution and moderation records can retain your email.</div>
      <p><a href="/">← Back to the start page</a></p>`;
    return new Response(layout({ title: 'Account deleted', body }), {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Set-Cookie': clearedSessionCookie(SESSION_COOKIE, secure) },
    });
  }

  return fail('Unknown admin action.');
}
