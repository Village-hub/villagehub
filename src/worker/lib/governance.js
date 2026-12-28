/**
 * Governance audit trail seam (PREPROD_PLAN PR-3, migration 0009).
 *
 * Append-only record of governed actions: who did what, to which target, in which village.
 * Written at every governance write point in routes/admin.js - deliberately insert-only from
 * the app's perspective (no UPDATE/DELETE path), so it answers "who did what" without becoming
 * a mutable target itself. Plain SQL through lib/db.js only (EXIT_PLAN.md rules 1 & 2).
 *
 * Actions are plain strings by convention, not an enum - same philosophy as rate_limits.bucket:
 * a new governance point needs no schema change, just a constant here. The vocabulary lives in
 * GOVERNANCE_ACTIONS so call sites can't drift into typos; add to both together.
 */
import { run } from './db.js';

/** Stable action vocabulary (migration 0009 header documents each one). */
export const GOVERNANCE_ACTIONS = Object.freeze({
  villageRequestApproved: 'village_request_approved',
  villageRequestRejected: 'village_request_rejected',
  villageAutoCreated: 'village_auto_created',
  siteOwnerAdded: 'site_owner_added',
  siteOwnerRemoved: 'site_owner_removed',
  contributorApproved: 'contributor_approved',
  contributorDeclined: 'contributor_declined',
  contributorRevoked: 'contributor_revoked',
  villageRoleGranted: 'village_role_granted',
  registryChanged: 'village_registry_changed',
  listingCreated: 'listing_created',
  listingPinned: 'listing_pinned',
  pinMoved: 'listing_pin_moved',
  listingUnpinned: 'listing_unpinned',
  listingEdited: 'listing_edited',
  listingConfirmed: 'listing_confirmed',
  coverRemoved: 'listing_cover_removed',
  logoRemoved: 'listing_logo_removed',
  listingArchived: 'listing_archived',
  listingRestored: 'listing_restored',
  listingClaimed: 'listing_claimed',
  claimApproved: 'listing_claim_approved',
  claimDeclined: 'listing_claim_declined',
  listingApproved: 'listing_approved',
  listingRejected: 'listing_rejected',
  postDeleted: 'post_deleted',
  reviewModerated: 'review_moderated',
  accountErased: 'account_erased',
});

/**
 * Build the INSERT statement for one governance event. Returns a { sql, params } pair ready to
 * hand to run() - or, crucially, to append to an existing batch() (account erasure records its
 * own audit row inside the same atomic transaction as the deletes).
 */
export function governanceEvent(env, actorEmail, action, { targetType = '', targetId = '', villageSlug = '', detail = '' } = {}) {
  return {
    sql: `INSERT INTO governance_events (actor_email, action, target_type, target_id, village_slug, detail)
          VALUES (?, ?, ?, ?, ?, ?)`,
    params: [String(actorEmail || '').toLowerCase(), action, targetType, String(targetId), villageSlug, detail],
  };
}

/** Record one governance event immediately (standalone write). */
export async function recordGovernanceEvent(env, actorEmail, action, fields = {}) {
  const stmt = governanceEvent(env, actorEmail, action, fields);
  return run(env, stmt.sql, stmt.params);
}
