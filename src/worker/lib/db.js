/**
 * Database access seam — EXIT_PLAN.md rule 1.
 * All D1 queries go through here so swapping to another SQLite host only
 * changes this module (and the binding config), never business logic.
 */

export function getDb(env) {
  if (!env.DB) {
    throw new Error('D1 binding "DB" is not configured — check wrangler.jsonc');
  }
  return env.DB;
}

/** First matching row, or null. */
export async function getFirst(env, sql, params = []) {
  return getDb(env).prepare(sql).bind(...params).first();
}

/** All matching rows. */
export async function getAll(env, sql, params = []) {
  const { results } = await getDb(env).prepare(sql).bind(...params).all();
  return results;
}

/** Write query — returns D1 result metadata ({ meta: { changes, last_row_id, ... } }). */
export async function run(env, sql, params = []) {
  return getDb(env).prepare(sql).bind(...params).run();
}

/** INSERT helper that also returns the new row's id (D1's run() meta.last_row_id is unreliable across bindings). */
export async function insertAndGetId(env, sql, params = []) {
  const result = await getDb(env).prepare(sql).bind(...params).run();
  return result?.meta?.last_row_id ?? null;
}

/**
 * Atomic multi-statement write — D1 runs a batch inside one implicit transaction, so either
 * every statement lands or none does. Used by account deletion (v0.2.0), which must NOT rely
 * on FK cascades: `PRAGMA foreign_keys = ON` is never issued anywhere in this codebase
 * (SQLite defaults it off per connection), so cascade behaviour would silently differ between
 * hosts. Explicit, portable deletes keep the EXIT_PLAN.md rule 1 seam honest.
 */
export async function batch(env, statements) {
  return getDb(env).batch(statements.map(({ sql, params = [] }) => getDb(env).prepare(sql).bind(...params)));
}

// A deliberate owner grant can promote an editor. Editor grants never demote owners.
export function saveVillageRole(env, villageId, userId, role) {
  return run(env, `INSERT INTO village_members (village_id, user_id, role) VALUES (?, ?, ?)
    ON CONFLICT(village_id, user_id) DO UPDATE SET role = excluded.role
    WHERE excluded.role = 'owner' AND village_members.role = 'editor'`, [villageId, userId, role]);
}

export function villagesWithoutOwners(env) {
  return getAll(env, `SELECT v.slug, v.name FROM villages v
    WHERE NOT EXISTS (SELECT 1 FROM village_members m WHERE m.village_id = v.id AND m.role = 'owner')
    ORDER BY v.name, v.slug`);
}
