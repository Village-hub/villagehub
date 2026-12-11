/**
 * Roles & governance helpers (Phase 5).
 *
 * Two scopes, per the settled design in project.md ("Roles & permissions"):
 *   - Site Owner: global platform admin. Bootstrapped from the SITE_OWNER_EMAILS
 *     env allowlist at sign-in; afterwards existing Site Owners add/remove more via
 *     /api/manage/site-owners (routes/admin.js). Privileged actions always require an
 *     approval by the right authority, so nobody can self-elevate.
 *   - Village Owner: per village (village_members.role = 'owner'). Granted by auto-owner
 *     wiring (lib/auth.js ensureAutoOwner), Site Owner approval of a village request, or
 *     co-owner granting within the village itself.
 *
 * Plain SQL through lib/db.js only — no CF-specific APIs (EXIT_PLAN.md rules 1 & 2).
 */
import { getFirst, run } from './db.js';
import { upsertUser } from './auth.js';

/** SITE_OWNER_EMAILS → Set of lowercased emails. Comma- or whitespace-separated; unset = empty. */
export function parseSiteOwnerEmails(env) {
  const raw = String(env.SITE_OWNER_EMAILS || '');
  return new Set(
    raw
      .split(/[,\s]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

/**
 * Bootstrap hook: if this email is in the SITE_OWNER_EMAILS allowlist, flip its users row to
 * Site Owner. Idempotent and race-safe (single UPDATE; D1 serialises writes). Called from the
 * one place sessions are issued (routes/auth.js handleVerify), so every sign-in path is covered.
 */
export async function ensureSiteOwner(env, email) {
  if (!email) return false;
  if (!parseSiteOwnerEmails(env).has(String(email).toLowerCase())) return false;
  await run(env, `UPDATE users SET is_site_owner = 1 WHERE email = ? AND is_site_owner = 0`, [
    String(email).toLowerCase(),
  ]);
  return true;
}

/** Is this signed-in email a Site Owner? False for unknown/unsigned-in emails. Never throws. */
export async function isSiteOwner(env, email) {
  if (!email) return false;
  const row = await getFirst(env, `SELECT is_site_owner FROM users WHERE email = ?`, [
    String(email).toLowerCase(),
  ]);
  return Number(row?.is_site_owner ?? 0) === 1;
}

/**
 * Grant a per-village membership role ('owner' | 'editor') to an email. v1 rule
 * (project.md approval matrix): grants go only to emails that already have a users row —
 * the invitee must have signed in once. The approve path satisfies this itself via
 * upsertUser before calling here; the grant-owner/grant-editor endpoints check first.
 */
export async function grantVillageRole(env, email, villageId, role = 'owner') {
  const userId = await upsertUser(env, String(email).toLowerCase());
  if (!userId) return null;
  await run(
    env,
    `INSERT INTO village_members (village_id, user_id, role)
     SELECT ?, ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM village_members WHERE village_id = ? AND user_id = ?)`,
    [villageId, userId, role, villageId, userId],
  );
  return userId;
}

/** Backwards-compatible alias: Village Owner granting. */
export const grantVillageOwner = (env, email, villageId) => grantVillageRole(env, email, villageId, 'owner');

/** Is this email an owner of the given village? Used to guard co-owner granting. */
export async function isVillageOwner(env, email, villageId) {
  const row = await getFirst(
    env,
    `SELECT 1 AS ok FROM village_members vm JOIN users u ON u.id = vm.user_id
      WHERE vm.village_id = ? AND u.email = ? AND vm.role = 'owner'`,
    [villageId, String(email).toLowerCase()],
  );
  return Boolean(row);
}

/**
 * This email's role in one village: 'owner' | 'editor' | null. Village content endpoints
 * (feed posting/pinning, group pages) accept both owner and editor; governance endpoints
 * (listing review, settings, membership grants) stay owner-only.
 */
export async function villageRole(env, email, villageId) {
  if (!email) return null;
  const row = await getFirst(
    env,
    `SELECT vm.role FROM village_members vm JOIN users u ON u.id = vm.user_id
      WHERE vm.village_id = ? AND u.email = ?`,
    [villageId, String(email).toLowerCase()],
  );
  return row?.role ?? null;
}

/** Owner-or-editor check for village content moderation (feed posts, group pages). */
export async function canModerateVillage(env, email, villageId) {
  const role = await villageRole(env, email, villageId);
  return role === 'owner' || role === 'editor';
}

/**
 * Is this email one of the current owners of a listing (listing_owners, migration 0006)?
 * Listing ownership is the emergent business/group identity — unlike village roles it is
 * self-managed: any current owner can add/remove co-owners from /manage, so organisers can
 * pass ownership on when they change over time. Village Owner/Site Owner keep a governance
 * override (routes/admin.js), mirroring the listing approve/reject guard.
 */
export async function isListingOwner(env, email, listingId) {
  if (!email || !Number.isInteger(listingId)) return false;
  const row = await getFirst(
    env,
    `SELECT 1 AS ok FROM listing_owners lo JOIN users u ON u.id = lo.user_id
      WHERE lo.listing_id = ? AND u.email = ?`,
    [listingId, String(email).toLowerCase()],
  );
  return Boolean(row);
}