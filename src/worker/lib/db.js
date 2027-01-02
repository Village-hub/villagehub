/**
 * Database access seam - EXIT_PLAN.md rule 1.
 * All D1 queries go through here so swapping to another SQLite host only
 * changes this module (and the binding config), never business logic.
 */

// Keep SQL mistakes and constraint failures on the ordinary error path.
export function databaseUnavailable(error) {
  return /^D1_ERROR:/i.test(error?.message) &&
    /daily row (read|write) limit|database is overloaded|temporarily unavailable/i.test(error.message);
}

// Deployment preflight reads Wrangler's migration ledger through the D1 API.
export const migrationHistorySql = 'SELECT name FROM d1_migrations ORDER BY id';

// Single conditional updates serialize competing reservations. No automatic reset or refund.
export function coverBudget(env) {
  return getFirst(env, 'SELECT bytes, writes, reads, enabled FROM cover_budget WHERE id = 1');
}

const reserveWrite = `UPDATE cover_budget SET writes = writes + 1, bytes = bytes + ?
  WHERE id = 1 AND enabled = 1 AND writes < 500000 AND bytes <= 5000000000 - ?`;

export async function reserveCover(env, bytes = 0) {
  if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > 250000) return false;
  const result = bytes
    ? await run(env, reserveWrite, [bytes, bytes])
    : await run(env, `UPDATE cover_budget SET reads = reads + 1
        WHERE id = 1 AND enabled = 1 AND reads < 5000000`);
  return result.meta.changes === 1;
}

const liveCover = `id = ? AND status = 'published' AND archived_at IS NULL
  AND village_id = (SELECT id FROM villages WHERE slug = ? AND status = 'active')`;
const coverOwner = `EXISTS (SELECT 1 FROM listing_owners o JOIN users u ON o.user_id = u.id
  WHERE o.listing_id = listings.id AND u.email = ?)`;

export function coverRecord(env, id, slug, email = null, logo = false) {
  const fields = logo ? 'logo_key AS cover_key, logo_alt AS cover_alt' : 'cover_key, cover_alt';
  return getFirst(env, `SELECT village_id, ${fields}, ${coverOwner} AS owns
    FROM listings WHERE ${liveCover}`, [email, id, slug]);
}

// Check version, ownership and cooldown in the same D1 transaction as both
// counters. Reuse a single timestamp so all three guards see the same window.
const liveOwner = `EXISTS (SELECT 1 FROM listing_owners o JOIN users u ON o.user_id = u.id
  WHERE o.listing_id = listings.id AND u.id = ? AND u.email = ?)`;

export async function beginCover(env, id, slug, { uid, email }, previous, bytes, now = Date.now(), logo = false) {
  if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > 250000) return 'storage';
  const iso = new Date(now).toISOString();
  const second = Math.floor(now / 1000);
  const hourly = ['cover:' + slug, iso.slice(0, 13)];
  const allowed = `${liveCover} AND ${liveOwner} AND ${logo ? 'logo_key' : 'cover_key'} IS ?
    AND (cover_attempt IS NULL OR cover_attempt <= ?)`;
  const params = [id, slug, uid, email, previous, second-10];
  const upsert = ' ON CONFLICT(bucket,window_key) DO UPDATE SET count=count+1 RETURNING count';
  const [local, daily, budget, attempt] = await batch(env, [
    { sql: `INSERT INTO rate_limits(bucket,window_key,count)
        SELECT ?,?,1 FROM listings WHERE ${allowed}` + upsert, params: [...hourly, ...params] },
    { sql: `INSERT INTO rate_limits(bucket,window_key,count)
        SELECT 'cover-global',?,1 FROM listings WHERE ${allowed}
        AND (SELECT count FROM rate_limits WHERE bucket=? AND window_key=?) <= 60` + upsert,
      params: [iso.slice(0, 10), ...params, ...hourly] },
    // Check the same owner/version/cooldown and both post-increment limits
    // before spending a reservation. Invalid frame headers pass zero bytes.
    { sql: reserveWrite + `
        AND ? > 0 AND EXISTS (SELECT 1 FROM listings WHERE ${allowed})
        AND (SELECT count FROM rate_limits WHERE bucket=? AND window_key=?) <= 60
        AND (SELECT count FROM rate_limits WHERE bucket='cover-global' AND window_key=?) <= 150
        RETURNING id`, params: [bytes, bytes, bytes, ...params, ...hourly, iso.slice(0, 10)] },
    { sql: `UPDATE listings SET cover_attempt=? WHERE ${allowed} RETURNING id`, params: [second, ...params] },
  ]);
  if (!attempt.results.length) return 'blocked';
  if (!(local.results[0]?.count <= 60 && daily.results[0]?.count <= 150)) return 'limited';
  return bytes && !budget.results.length ? 'storage' : 'allowed';
}


export async function publishCover(env, id, slug, { uid, email }, previous, key, alt, logo = false) {
  const slot = logo ? 'logo' : 'cover';
  const saved = await run(env, `UPDATE listings SET ${slot}_key=?, ${slot}_alt=?
    WHERE ${liveCover} AND ${slot}_key IS ? AND ${liveOwner}`,
    [key, alt, id, slug, previous, uid, email]);
  return saved.meta.changes === 1;
}

// Authorise and log the exact version being removed in a single transaction.
// No audit entry for stale keys, missing accounts or unauthorised requests.
export async function removeCover(env, id, slug, { uid, email }, previous, action, logo = false) {
  if (!previous) return false;
  const slot = logo ? 'logo' : 'cover';
  const allowed = `${liveCover} AND ${slot}_key=? AND EXISTS (
    SELECT 1 FROM users u WHERE u.id=? AND u.email=? AND (u.is_site_owner=1
      OR EXISTS (SELECT 1 FROM village_members vm WHERE vm.user_id=u.id
        AND vm.village_id=listings.village_id AND vm.role='owner')
      OR EXISTS (SELECT 1 FROM listing_owners o WHERE o.user_id=u.id AND o.listing_id=listings.id)))`;
  const params = [id, slug, previous, uid, email];
  const [, removed] = await batch(env, [
    { sql: `INSERT INTO governance_events(actor_email,action,target_type,target_id,village_slug,detail)
        SELECT ?,?,'listing',?,?,''
        FROM listings WHERE ${allowed}`, params: [email, action, String(id), slug, ...params] },
    { sql: `UPDATE listings SET ${slot}_key=NULL,${slot}_alt=NULL WHERE ${allowed} RETURNING id`, params },
  ]);
  return removed.results.length === 1;
}

export function residentErasure(userId) {
  return [
    { sql: 'UPDATE listings SET suggested_by=NULL, suggested_kind=NULL, suggestion_key=NULL WHERE suggested_by=?', params: [userId] },
    ...['contributor_badges', 'contribution_github', 'listing_reviews', 'digest_choices', 'village_residents', 'favourite_listings', 'saved_events', 'saved_searches'].map(table =>
      ({ sql: `DELETE FROM ${table} WHERE user_id = ?`, params: [userId] })),
  ];
}

export function accountProfile(env, email) {
  return getFirst(env, `SELECT u.is_site_owner, role_intent, display_name, b.github_username, b.status AS badge_status
    FROM users u LEFT JOIN contributor_badges b ON b.user_id=u.id WHERE u.email=?`, [email]);
}

export function contributorRequests(env, email) {
  return getAll(env, `SELECT b.user_id, b.github_username, b.status, u.display_name, u.email=? AS mine
    FROM contributor_badges b JOIN users u ON u.id=b.user_id
    ORDER BY b.status='pending' DESC, b.github_username`, [email]);
}

export function changeContributorBadge(env, email, action, username) {
  if (action === 'request') return run(env, `INSERT INTO contributor_badges(user_id,github_username)
    SELECT id,? FROM users WHERE email=? ON CONFLICT(user_id) DO NOTHING`, [username, email]);
  if (action === 'withdraw') return run(env, `DELETE FROM contributor_badges
    WHERE user_id=(SELECT id FROM users WHERE email=?) AND status='pending'`, [email]);
  return run(env, `UPDATE contributor_badges SET status=? WHERE user_id=(SELECT id FROM users WHERE email=?)
    AND status IN ('hidden','visible')`, [action === 'show' ? 'visible' : 'hidden', email]);
}

export function decideContributorBadge(env, actor, id, username, action) {
  const condition = `user_id=? AND github_username=?
    AND EXISTS (SELECT 1 FROM users WHERE email=? AND is_site_owner=1
      AND (?='approve' OR id<>contributor_badges.user_id))`;
  const sql = action === 'approve'
    ? `UPDATE OR IGNORE contributor_badges SET status='hidden' WHERE ${condition} AND status='pending'`
    : `DELETE FROM contributor_badges WHERE ${condition} AND status ${action === 'decline' ? '=' : '<>'} 'pending'`;
  return run(env, sql, [id, username, actor, action]);
}

export function setDisplayName(env, email, name) {
  return run(env, 'UPDATE users SET display_name=? WHERE email=?', [name || null, email]);
}

// Navigation only. Moderation endpoints independently check roles before granting access.
const reviewNavigation = `EXISTS(SELECT 1 FROM users u WHERE u.email=? AND (u.is_site_owner=1
  OR EXISTS(SELECT 1 FROM village_members m WHERE m.user_id=u.id AND m.village_id=? AND m.role='owner')))`;

function residentStatusQuery(villageId, email) {
  if (!email) return {
    sql: 'SELECT COUNT(*) AS total FROM village_residents WHERE village_id=?', params: [villageId],
  };
  return { sql: `SELECT COUNT(*) AS total,
    EXISTS(SELECT 1 FROM users u WHERE u.email=? AND (
      EXISTS(SELECT 1 FROM village_members m WHERE m.user_id=u.id AND m.village_id=? AND m.role='owner')
      OR EXISTS(SELECT 1 FROM listing_owners o JOIN listings l ON l.id=o.listing_id
        WHERE o.user_id=u.id AND l.village_id=? AND l.status='published' AND l.archived_at IS NULL)
    )) AS can_post,
    (SELECT display_name FROM users WHERE email=?) AS display_name,
    COUNT(CASE WHEN user_id = (SELECT id FROM users WHERE email = ?) THEN 1 END) AS joined
    FROM village_residents WHERE village_id = ?`,
    params: [email, villageId, villageId, email, email, villageId] };
}

export function digestChoice(env, email, slug, on) {
  if (!on) return run(env, `DELETE FROM digest_choices WHERE user_id=(SELECT id FROM users WHERE email=?)
    AND village_id=(SELECT id FROM villages WHERE slug=?)`, [email, slug]);
  return run(env, `WITH slots(slot) AS (VALUES (0),(1),(2),(3),(4),(5),(6),(7),(8),(9))
    INSERT OR IGNORE INTO digest_choices(user_id,village_id,slot)
    SELECT u.id,v.id,s.slot FROM users u JOIN village_residents r ON u.id=r.user_id
    JOIN villages v ON v.id=r.village_id CROSS JOIN slots s
    WHERE u.email=? AND v.slug=? AND v.status='active'
      AND NOT EXISTS (SELECT 1 FROM digest_choices WHERE slot=s.slot)
    ORDER BY s.slot LIMIT 1`, [email,slug]);
}

export function digestTarget(env, slot) {
  return getFirst(env, `SELECT d.user_id,d.village_id,d.slot,d.opted_at,u.email,v.name,v.slug,v.county,v.place
    FROM digest_choices d JOIN village_residents r USING(user_id,village_id)
    JOIN users u ON u.id=d.user_id JOIN villages v ON v.id=d.village_id
    WHERE d.slot=? AND v.status='active'`, [slot]);
}

export function reserveDigest(env, target, day) {
  return run(env, `INSERT INTO digest_slots(slot,last_day)
    SELECT d.slot,? FROM digest_choices d JOIN villages v ON v.id=d.village_id
    JOIN users u ON u.id=d.user_id
    WHERE d.slot=? AND u.id=? AND v.id=? AND u.email=? AND d.opted_at=? AND v.status='active'
    ON CONFLICT(slot) DO UPDATE SET last_day=excluded.last_day WHERE last_day<excluded.last_day`,
    [day,target.slot,target.user_id,target.village_id,target.email,target.opted_at]);
}

export async function digestContent(env, villageId) {
  const rows = await batch(env, [
    { sql: `SELECT p.id,substr(p.body,1,120) AS body FROM posts p
      LEFT JOIN listings l ON l.id=p.listing_id AND l.village_id=p.village_id
      WHERE p.village_id=? AND p.created_at>=datetime('now','-7 days')
      AND (p.listing_id IS NULL OR (l.status='published' AND l.archived_at IS NULL))
      ORDER BY p.created_at DESC,p.id DESC LIMIT 4`, params: [villageId] },
    { sql: `SELECT e.id,e.title,e.starts_at` + eventSource +
      " AND (e.listing_id IS NULL OR l.id IS NOT NULL) AND e.starts_at>=datetime('now') AND e.starts_at<datetime('now','+7 days') ORDER BY e.starts_at,e.id LIMIT 6",
      params: [villageId] },
  ]);
  return rows.map(r => r.results);
}

export function joinedVillages(env, email) {
  return getAll(env, `SELECT v.slug, v.name, v.county, v.place, v.status, r.is_home, v.id AS village_id,
    EXISTS (SELECT 1 FROM digest_choices d WHERE d.user_id=r.user_id AND d.village_id=r.village_id) AS digest
    FROM village_residents r
    JOIN villages v ON v.id = r.village_id JOIN users u ON u.id = r.user_id
    WHERE u.email = ? ORDER BY r.is_home DESC, v.name COLLATE NOCASE`, [email]);
}

export async function changeResidence(env, email, slug, action) {
  const ids = [email, slug];
  if (action === 'leave') {
    return run(env, `DELETE FROM village_residents WHERE user_id = (SELECT id FROM users WHERE email = ?)
      AND village_id = (SELECT id FROM villages WHERE slug = ?)`, ids);
  }
  const target = `SELECT u.id, v.id FROM users u CROSS JOIN villages v
    WHERE u.email = ? AND v.slug = ? AND v.status = 'active'`;
  if (action === 'join') {
    return run(env, `INSERT INTO village_residents (user_id, village_id) ${target}
      ON CONFLICT(user_id, village_id) DO NOTHING`, ids);
  }
  if (action !== 'home') throw Error('Invalid membership action');
  // Clear only when the requested active membership exists. Both writes are atomic.
  const member = `(user_id, village_id) IN (${target})`;
  const [, result] = await batch(env, [
    { sql: `UPDATE village_residents SET is_home = 0 WHERE is_home = 1
      AND user_id IN (SELECT user_id FROM village_residents WHERE ${member})`, params: ids },
    { sql: `UPDATE village_residents SET is_home = 1 WHERE ${member}`, params: ids },
  ]);
  return result;
}

const saves = {
  listing: ['favourite_listings', 'listing_id', 'listings'],
  event: ['saved_events', 'event_id', 'events'],
};

export function isSaved(env, email, type, id) {
  const [table, key] = saves[type];
  return getFirst(env, `SELECT 1 FROM ${table} WHERE user_id = (SELECT id FROM users WHERE email = ?)
    AND ${key} = ?`, [email, id]);
}

const eventPlan = 'json_array(s.starts_at,s.ends_at,s.location,s.cancelled,s.calendar_sequence)';
const visibleSavedEvent = `(s.listing_id IS NULL OR EXISTS (SELECT 1 FROM listings l WHERE l.id = s.listing_id
      AND l.village_id = v.id AND l.archived_at IS NULL AND l.status = 'published'))`;

export function savedPlanChanges(env, email) {
  return getAll(env, `SELECT s.id,s.title,v.name,v.slug,v.county,v.place,b.seen_plan,${eventPlan} AS current_plan
    FROM saved_events b JOIN users u ON u.id=b.user_id JOIN events s ON s.id=b.event_id
    JOIN villages v ON v.id=s.village_id
    WHERE u.email=? AND v.status='active' AND ${visibleSavedEvent}
      AND b.seen_plan <> ${eventPlan}
      AND max(s.starts_at,json_extract(b.seen_plan,'$[0]')) >= datetime('now')
    ORDER BY s.starts_at,s.id LIMIT 5`, [email]);
}

export function acknowledgePlan(env, email, id, plan) {
  // A stale form must not dismiss a newer change.
  return run(env, `UPDATE saved_events SET seen_plan=?
    WHERE event_id=? AND user_id=(SELECT id FROM users WHERE email=?)
      AND EXISTS (SELECT 1 FROM events s JOIN villages v ON v.id=s.village_id
        WHERE s.id=saved_events.event_id AND v.status='active' AND ${visibleSavedEvent} AND ${eventPlan}=?)`,
    [plan, id, email, plan]);
}

export function changeSave(env, email, type, id, save, previous = null) {
  const [table, key, source] = saves[type];
  const state = type === 'event' ? 'seen_plan' : 'muted';
  if (!save) return getFirst(env, `DELETE FROM ${table}
    WHERE user_id = (SELECT id FROM users WHERE email = ?) AND ${key} = ?
    RETURNING ${state} AS previous`, [email, id]);
  const visible = type === 'listing' ? "s.archived_at IS NULL AND s.status = 'published'" : visibleSavedEvent;
  return run(env, `INSERT INTO ${table} (user_id, ${key}, ${state})
    SELECT u.id, s.id, coalesce(?, ${type === 'event' ? eventPlan : '0'})
    FROM users u CROSS JOIN ${source} s JOIN villages v ON v.id = s.village_id
    WHERE u.email = ? AND s.id = ? AND v.status = 'active' AND ${visible}
    ON CONFLICT DO NOTHING`, [previous, email, id]);
}

export function muteFavourite(env, email, id, muted) {
  return run(env, `UPDATE favourite_listings SET muted=?
    WHERE user_id=(SELECT id FROM users WHERE email=?) AND listing_id=?
      AND EXISTS (SELECT 1 FROM listings l JOIN villages v ON v.id=l.village_id
        WHERE l.id=favourite_listings.listing_id AND v.status='active'
          AND l.status='published' AND l.archived_at IS NULL)`, [Number(muted), email, id]);
}

export function favouriteUpdates(env, email, from, until, today, endDate) {
  return getAll(env, `WITH sources AS (
    SELECT l.id,l.village_id,l.title AS source,l.kind,l.profile_json,v.name,v.slug,v.county,v.place
    FROM favourite_listings f JOIN users u ON u.id=f.user_id
    JOIN listings l ON l.id=f.listing_id JOIN villages v ON v.id=l.village_id
    WHERE u.email=? AND f.muted=0 AND v.status='active' AND l.status='published' AND l.archived_at IS NULL
  ), recent AS (
    SELECT s.id AS listing_id,'posts' AS category,p.id AS target,substr(p.body,1,180) AS label,p.created_at AS stamp
    FROM sources s JOIN posts p ON p.listing_id=s.id AND p.village_id=s.village_id
    WHERE p.created_at>=datetime(?,'-30 days') AND p.created_at<=?
    ORDER BY p.created_at DESC,p.id DESC LIMIT 5
  ), upcoming AS (
    SELECT s.id,'events',e.id,e.title,e.starts_at
    FROM sources s JOIN events e ON e.listing_id=s.id AND e.village_id=s.village_id
    WHERE e.cancelled=0 AND e.starts_at>=? AND e.starts_at<?
    ORDER BY e.starts_at,e.id DESC LIMIT 5
  ), closures AS (
    SELECT s.id,'listings',s.id,json_extract(x.value,'$.until'),json_extract(x.value,'$.from')
    FROM sources s JOIN json_each(s.profile_json,'$.exceptions') x
    WHERE coalesce(json_extract(x.value,'$.start'),'')='' AND json_extract(x.value,'$.until')>=?
      AND json_extract(x.value,'$.from')<?
    ORDER BY json_extract(x.value,'$.from'),s.id DESC LIMIT 5
  ), updates AS (
    SELECT * FROM recent UNION ALL SELECT * FROM upcoming UNION ALL SELECT * FROM closures
  )
  SELECT r.*,s.source,s.kind,s.name,s.slug,s.county,s.place FROM updates r JOIN sources s ON s.id=r.listing_id
    ORDER BY r.category DESC, CASE WHEN r.category='posts' THEN r.stamp END DESC,
      r.stamp,r.target DESC`, [email, from, from, from, until, today, endDate]);
}

export function savedItems(env, email) {
  return getAll(env, `SELECT 'listing' AS type, f.listing_id AS id, l.title, v.name, v.slug, v.county, v.place, NULL AS starts_at, f.muted
    FROM favourite_listings f JOIN users u ON u.id = f.user_id
    JOIN listings l ON l.id = f.listing_id JOIN villages v ON v.id = l.village_id
    WHERE u.email = ? AND v.status = 'active' AND l.status = 'published' AND l.archived_at IS NULL
    UNION ALL SELECT 'event', e.id, e.title, v.name, v.slug, v.county, v.place, e.starts_at, 0
    FROM saved_events s JOIN users u ON u.id = s.user_id
    JOIN ${visibleEvents} e ON e.id = s.event_id JOIN villages v ON v.id = e.village_id
    WHERE u.email = ? AND v.status = 'active' AND (e.listing_id IS NULL OR EXISTS
      (SELECT 1 FROM listings l WHERE l.id = e.listing_id AND l.village_id = v.id
        AND l.archived_at IS NULL AND l.status = 'published'))
    ORDER BY starts_at, title`, [email, email]);
}

export function weekendEvents(env, email, from, until) {
  return getAll(env, `SELECT s.id,s.title,s.starts_at,s.ends_at,s.location,s.cancelled,s.calendar_sequence,
      v.slug,v.county,v.place,v.name,b.event_id IS NOT NULL AS saved
    FROM users u JOIN village_residents r ON r.user_id=u.id
    JOIN villages v ON v.id=r.village_id JOIN events s ON s.village_id=v.id
    LEFT JOIN saved_events b ON b.user_id=u.id AND b.event_id=s.id
    WHERE u.email=? AND v.status='active' AND s.starts_at>=? AND s.starts_at<? AND ${visibleSavedEvent}
    ORDER BY s.starts_at,s.id`, [email, from, until]);
}

export function residentUpdates(env, email, events) {
  const source = events ? visibleEvents : 'posts';
  const fields = events ? 'a.title, a.starts_at' : 'substr(a.body,1,180) AS title, a.created_at';
  const order = events ? "AND a.starts_at >= datetime('now') ORDER BY a.starts_at" : 'ORDER BY a.created_at DESC';
  return getAll(env, `SELECT a.id, v.name, v.slug, v.county, v.place, ${fields}
    FROM village_residents r JOIN users u ON u.id = r.user_id
    JOIN villages v ON v.id = r.village_id JOIN ${source} a ON a.village_id = v.id
    LEFT JOIN listings l ON l.id = a.listing_id AND l.village_id = v.id
    WHERE u.email = ? AND v.status = 'active'
      AND (a.listing_id IS NULL OR (l.status = 'published' AND l.archived_at IS NULL))
    ${order}, a.id DESC LIMIT 5`, [email]);
}

export function getDb(env) {
  if (!env.DB) {
    throw new Error('D1 binding "DB" is not configured - check wrangler.jsonc');
  }
  return env.DB;
}

export function saveVillageContent(env, villageId, content) {
  return run(env, 'UPDATE villages SET content_json = ? WHERE id = ?', [JSON.stringify(content), villageId]);
}

export function saveVillageSettings(env, id, level, facebook, instagram) {
  return run(env, `UPDATE villages SET moderation_level = ?, facebook_url = ?,
    instagram_url = COALESCE(?, instagram_url) WHERE id = ?`, [level, facebook, instagram, id]);
}

export function saveVillageLocation(env, id, districts, latitude, longitude) {
  return run(env, 'UPDATE villages SET postcode_districts = ?, latitude = ?, longitude = ? WHERE id = ?',
    [districts, latitude, longitude, id]);
}

/** The village row at a county address, or by its site-wide slug, or null. */
export function villageAt(env, { county, place, slug }) {
  return county
    ? getFirst(env, 'SELECT * FROM villages WHERE county = ? AND place = ?', [county, place])
    : getFirst(env, 'SELECT * FROM villages WHERE slug = ?', [slug]);
}

/** Every village's name, slug and county, suspended ones included, for the similar-name check. */
export function villageNames(env) {
  return getAll(env, 'SELECT slug, name, county, place FROM villages');
}

/** Set a village's county, keeping its place label. False when that county already has the place. */
export async function saveVillageCounty(env, village, county) {
  try {
    await run(env, 'UPDATE villages SET county = ?, place = ? WHERE id = ?',
      [county, village.place || village.slug, village.id]);
    return true;
  } catch {
    return false; // idx_villages_county_place
  }
}

/** True when this account already had a village created automatically in the last day. */
export async function autoVillageToday(env, email) {
  const row = await getFirst(env, `SELECT COUNT(*) AS n FROM village_requests
    WHERE contact_email = ? AND status = 'approved' AND reviewed_by = 'automatic'
      AND reviewed_at > datetime('now', '-1 day')`, [email]);
  return (row?.n ?? 0) > 0;
}

/** The pending request a person has just made, if it is still waiting. */
export function pendingVillageRequest(env, email, slug, county) {
  return getFirst(env, `SELECT * FROM village_requests
    WHERE status = 'pending' AND contact_email = ? AND requested_slug = ? AND requested_county = ?`,
    [email, slug, county]);
}

/**
 * Turn a pending request into a live village with its starter categories. Returns the new
 * village, or null when its county already has that place (the unique indexes also stop a
 * double submit). The slug is the site-wide key, so a place name another county already
 * uses gets its county added: 'newton' in Cheshire becomes 'newton-cheshire'.
 */
export async function openRequestedVillage(env, request, name, reviewer) {
  const place = request.requested_slug;
  const county = request.requested_county || '';
  if (county && await getFirst(env, 'SELECT id FROM villages WHERE county = ? AND place = ?', [county, place])) return null;
  let slug = place;
  if (await getFirst(env, 'SELECT id FROM villages WHERE slug = ?', [slug])) {
    if (!county) return null;
    slug = place.slice(0, 62 - county.length).replace(/-+$/, '') + '-' + county;
    if (await getFirst(env, 'SELECT id FROM villages WHERE slug = ?', [slug])) return null;
  }
  try {
    await createApprovedVillage(env, slug, name, county, place);
  } catch {
    return null;
  }
  await run(env, `UPDATE village_requests SET status = 'approved', reviewed_by = ?, reviewed_at = datetime('now')
    WHERE id = ? AND status = 'pending'`, [reviewer, request.id]);
  return getFirst(env, 'SELECT id, slug, name FROM villages WHERE slug = ?', [slug]);
}

/**
 * Active villages with published-listing counts, ordered by name. A search term matches the
 * name or slug (literal LIKE). A postcode district also matches villages that cover it.
 */
export function directoryVillages(env, term = '', district = '', county = '') {
  const like = `%${String(term).replace(/[%_\\]/g, c => '\\' + c)}%`;
  return getAll(env, `SELECT v.slug, v.name, v.county, v.place, v.latitude, v.longitude,
      COUNT(l.id) AS listing_count
    FROM villages v
    LEFT JOIN listings l ON l.village_id = v.id AND l.status = 'published' AND l.archived_at IS NULL
    WHERE v.status = 'active' AND (? = '' OR v.county = ?) AND (? = '' OR v.name LIKE ? ESCAPE '\\' OR v.slug LIKE ? ESCAPE '\\'
      OR (? <> '' AND instr(',' || v.postcode_districts || ',', ',' || ? || ',') > 0))
    GROUP BY v.id, v.slug, v.name
    ORDER BY v.name ASC`, [county, county, term, like, like, district, district]);
}

/** The account's home village (a joined village marked as home), or null. Active villages only. */
export function homeVillage(env, email) {
  return getFirst(env, `SELECT v.slug, v.name FROM village_residents r
    JOIN users u ON u.id = r.user_id JOIN villages v ON v.id = r.village_id
    WHERE u.email = ? AND r.is_home = 1 AND v.status = 'active'`, [email]);
}

/** True when the account has joined, or holds an owner or editor role in, any active village. */
export async function hasVillage(env, email) {
  const row = await getFirst(env, `SELECT 1 AS member FROM users u WHERE u.email = ? AND (
      EXISTS (SELECT 1 FROM village_residents r JOIN villages v ON v.id = r.village_id
        WHERE r.user_id = u.id AND v.status = 'active')
      OR EXISTS (SELECT 1 FROM village_members m JOIN villages v ON v.id = m.village_id
        WHERE m.user_id = u.id AND v.status = 'active'))`, [email]);
  return Boolean(row);
}

/** Join an active village and make it the account's home. Returns true when it is now home. */
export async function setHomeVillage(env, email, slug) {
  await changeResidence(env, email, slug, 'join');
  const result = await changeResidence(env, email, slug, 'home');
  return Boolean(result?.meta?.changes);
}

/** Clear the home choice. The account stays joined to the village. */
export function clearHomeVillage(env, email) {
  return run(env, `UPDATE village_residents SET is_home = 0
    WHERE is_home = 1 AND user_id = (SELECT id FROM users WHERE email = ?)`, [email]);
}

const directorySource = `FROM listings l
  LEFT JOIN categories c ON c.id=l.category_id AND c.village_id=l.village_id
  WHERE l.village_id=? AND l.status='published' AND l.archived_at IS NULL`;

export function directoryQueries(villageId, { query, kind, category, clock, page, size, facilities = [] }, unicodeIds, matchesOnly = false) {
  const where = [];
  const params = [villageId];
  if (kind) {
    where.push('l.kind=?');
    params.push(kind);
  }
  if (category && matchesOnly) {
    // A saved category must never broaden to all listings when its last match disappears.
    where.push("coalesce(c.name,'Other')=?");
    params.push(category);
  } else if (category) {
    where.push(`(coalesce(c.name,'Other')=? OR NOT EXISTS (
      SELECT 1 ${directorySource} AND coalesce(c.name,'Other')=?))`);
    params.push(category, villageId, category);
  }
  for (const key of facilities) {
    where.push("EXISTS (SELECT 1 FROM json_each(l.profile_json,'$.features') WHERE value=?)");
    params.push(key);
  }
  if (unicodeIds) {
    where.push('l.id IN (SELECT value FROM json_each(?))');
    params.push(JSON.stringify(unicodeIds));
  } else if (query) {
    where.push(`(instr(lower(l.title),?) OR instr(lower(l.description),?)
      OR instr(lower(coalesce(c.name,'Other')),?))`);
    params.push(query, query, query);
  }
  // Exceptions cannot overlap. A closed exception is still a JSON object and
  // must take precedence over the weekly hours. Use the request's London clock.
  let slot = '';
  let active = '';
  if (clock) {
    slot = `, coalesce((SELECT value FROM json_each(l.profile_json,'$.exceptions')
      WHERE ? BETWEEN value->>'from' AND value->>'until' LIMIT 1),
      json_extract(l.profile_json, ?)) AS hours`;
    params.unshift(clock.date, `$.hours."${clock.weekday}"`);
    where.push("l.kind='business' AND coalesce(json_extract(l.profile_json,'$.availability'),'regular')='regular'");
    active = `WHERE ((hours->>'start') <= ? AND ? < (hours->>'end'))
      OR ((hours->>'second') <= ? AND ? < (hours->>'finish'))`;
    params.push(clock.local, clock.local, clock.local, clock.local);
  }
  // Compute opening hours once per candidate only when requested. Saved
  // searches have a single consumer and do not need a separate paging table.
  const candidates = `WITH candidates AS ${clock ? 'MATERIALIZED' : 'NOT MATERIALIZED'} (
        SELECT l.id,l.title,l.featured,c.sort_order,c.name${slot}
        ${directorySource} ${where.map(test => ' AND ' + test).join('')}
      ), matches AS ${matchesOnly ? 'NOT MATERIALIZED' : 'MATERIALIZED'} (
        SELECT id,title,featured,sort_order,name FROM candidates ${active})`;
  if (matchesOnly) return { sql: candidates + ' SELECT id,title FROM matches ORDER BY title,id', params };
  const order = 'sort_order, name, featured DESC, title, id';
  return [
    { sql: `${candidates},
      totals AS (SELECT count(*) AS total FROM matches),
      page AS (SELECT * FROM matches ORDER BY ${order} LIMIT ?
        OFFSET min(?, (SELECT max(0,(total-1)/?) * ? FROM totals)))
      SELECT p.id,p.title,p.featured,p.name AS category_name,l.kind,l.owner_user_id,l.profile_json,l.logo_key,
        l.created_at > datetime('now','-30 days') AND l.created_at <= datetime('now') AS is_new,
        CASE WHEN l.confirmed_at >= datetime('now','-180 days') THEN l.confirmed_at END AS checked,
        substr(l.description,1,111) AS description, totals.total,
        (SELECT count(*) FROM listing_reviews WHERE listing_id=p.id AND hidden=0) AS review_count,
        (SELECT avg(rating) FROM listing_reviews WHERE listing_id=p.id AND hidden=0) AS average
      FROM page p JOIN listings l ON l.id=p.id CROSS JOIN totals
      ORDER BY p.sort_order,p.name,p.featured DESC,p.title,p.id`,
      params: [...params, size, (page-1)*size, size, size] },
    { sql: `SELECT coalesce(c.name,'Other') AS category ${directorySource}
        GROUP BY category ORDER BY min(c.sort_order),c.name`, params: [villageId] },
    { sql: `SELECT id,title FROM listings WHERE village_id=? AND status='published'
        AND archived_at IS NULL AND pinned=1 ORDER BY pin_order,id`, params: [villageId] },
  ];
}

export function searchVillages(env, ids = null) {
  return getAll(env, `SELECT id,slug,name,county,place FROM villages WHERE status='active'
    ${ids ? 'AND id IN (SELECT value FROM json_each(?))' : ''} ORDER BY name,id`, ids ? [JSON.stringify(ids)] : []);
}

export async function searchMatches(env, villages, filters) {
  const queries = await Promise.all(villages.map(async v => {
    const ids = await unicodeMatches(env, v.id, filters.query);
    const { sql, params } = directoryQueries(v.id, filters, ids, true);
    return getDb(env).prepare(sql).bind(...params);
  }));
  if (!queries.length) return [];
  const results = await getDb(env).batch(queries);
  return results.flatMap(({ results }, i) => results.map(row => ({ ...row, village: villages[i] })));
}

export function savedSearches(env, email) {
  return getAll(env, `SELECT id,filters FROM saved_searches WHERE user_id=(SELECT id FROM users WHERE email=?) ORDER BY id DESC`, [email]);
}

export function savedSearch(env, email, id) {
  return getFirst(env, `SELECT filters,previous_seen FROM saved_searches WHERE user_id=(SELECT id FROM users WHERE email=?) AND id=?`, [email,id]);
}

export function saveSearch(env, email, filters, seen) {
  return getFirst(env, `INSERT INTO saved_searches(user_id,filters,seen)
    SELECT id,?,? FROM users WHERE email=? AND (SELECT count(*) FROM saved_searches WHERE user_id=users.id)<10
    ON CONFLICT(user_id,filters) DO NOTHING RETURNING id`, [filters,seen,email]);
}

export function reviewSearch(env, email, id, seen) {
  return run(env, `UPDATE saved_searches SET previous_seen=seen,seen=? WHERE user_id=(SELECT id FROM users WHERE email=?) AND id=?`, [seen,email,id]);
}

export function deleteSearch(env, email, id) {
  return run(env, `DELETE FROM saved_searches WHERE user_id=(SELECT id FROM users WHERE email=?) AND id=?`, [email,id]);
}

// SQLite lower() only folds ASCII. Preserve literal Unicode substring matching
// on the less common accented searches, without sending any profiles or reviews.
async function unicodeMatches(env, villageId, query) {
  if (!/[^\x00-\x7f]/.test(query)) return null;
  const rows = await getAll(env, `SELECT l.id,l.title,l.description,c.name ${directorySource}
    AND (length(CAST(l.title AS BLOB))!=length(l.title)
      OR length(CAST(l.description AS BLOB))!=length(l.description)
      OR length(CAST(c.name AS BLOB))!=length(c.name))`, [villageId]);
  return rows.filter(l => [l.title,l.description,l.name].some(s => s?.toLowerCase().includes(query))).map(l => l.id);
}


// Public surfaces share the same projection. Private attribution stays in moderation queries.
export function publicPosts(env, villageId, limit, listingId = null, browse = null) {
  const { sql, params } = publicPostsQuery(villageId, limit, listingId, browse);
  return getAll(env, sql, params);
}

function publicPostsQuery(villageId, limit, listingId = null, browse = null) {
  const filter = browse?.filter || 'all';
  // Group upcoming and recent items in threes so a long series cannot bury
  // updates. A sparse side leaves room for the other to fill the page.
  // Posts alone have no future partition. Skip window ranking in that view.
  const timeline = filter === 'posts' ? 'SELECT * FROM visible ORDER BY featured DESC,' :
    browse ? `, ranked AS (
    SELECT *, CASE WHEN starts_at >= datetime('now') THEN 1 ELSE 0 END AS future
    FROM visible
  ), timeline AS (
    SELECT *, (row_number() OVER (PARTITION BY future ORDER BY featured DESC,
      CASE WHEN future THEN starts_at END ASC, coalesce(starts_at, created_at) DESC,
      id DESC, starts_at IS NULL DESC) - 1) / 3 AS block FROM ranked
  ) SELECT * FROM timeline ORDER BY featured DESC, block, future DESC,` :
  `, next_events AS (
    SELECT * FROM visible WHERE starts_at >= datetime('now') ORDER BY starts_at, id LIMIT 5
  ), timeline AS (
    SELECT * FROM next_events UNION ALL
    SELECT * FROM visible WHERE starts_at IS NULL OR starts_at < datetime('now')
  ) SELECT * FROM timeline ORDER BY CASE WHEN ? IS NULL THEN featured ELSE 0 END DESC,`;
  return { sql: `WITH activity AS (
    SELECT id, body, featured, created_at, listing_id, NULL AS starts_at, NULL AS location FROM posts WHERE village_id = ? AND ? != 'events'
    UNION ALL
    SELECT id, title, 0, created_at, listing_id, starts_at, location FROM ${visibleEvents} WHERE village_id = ? AND ? != 'posts'
  ), visible AS (
  SELECT a.*, l.title AS publisher FROM activity a
    LEFT JOIN listings l ON l.id = a.listing_id AND l.village_id = ?
    WHERE (a.listing_id IS NULL OR (l.status = 'published' AND l.archived_at IS NULL))
      AND (? IS NULL OR a.listing_id = ?)
  ) ${timeline}
    CASE WHEN starts_at >= datetime('now') THEN starts_at END ASC NULLS LAST,
    coalesce(starts_at, created_at) DESC, id DESC, starts_at IS NULL DESC LIMIT ? OFFSET ?`, params: [villageId, filter, villageId, filter, villageId, listingId, listingId,
    ...(browse ? [] : [listingId]), limit, browse?.offset || 0] };
}

export function ownedOrganisers(env, villageId, email) {
  return getAll(env, `SELECT l.id, l.title FROM listings l
    JOIN listing_owners o ON o.listing_id = l.id JOIN users u ON u.id = o.user_id
    WHERE u.email = ? AND l.village_id = ? AND l.status = 'published'
      AND l.archived_at IS NULL ORDER BY l.title COLLATE NOCASE`, [email, villageId]);
}

const publishedGroup = `FROM listings l JOIN villages v ON v.id=l.village_id
  WHERE v.id=? AND v.status='active' AND l.kind='group' AND l.status='published' AND l.archived_at IS NULL`;
const groupOwner = `EXISTS (SELECT 1 FROM listing_owners o JOIN users u ON u.id=o.user_id
  WHERE o.listing_id=l.id AND u.email=?)`;

export function volunteerGroups(env, villageId, email) {
  return getAll(env, `SELECT l.id,l.title ${publishedGroup} AND ${groupOwner} ORDER BY l.title`, [villageId,email]);
}

export function volunteerRequests(env, villageId, today) {
  return getAll(env, `SELECT r.*,g.title FROM volunteer_requests r
    JOIN (SELECT l.id,l.title ${publishedGroup}) g ON g.id=r.listing_id
    WHERE r.help_date>=? ORDER BY r.help_date,g.title`, [villageId,today]);
}

export function publishVolunteerRequest(env, villageId, email, listingId, data, today) {
  return run(env, `INSERT INTO volunteer_requests(listing_id,reference,task,commitment,help_date,contact_url)
    SELECT l.id,?,?,?,?,? ${publishedGroup} AND l.id=? AND ${groupOwner}
    ON CONFLICT(listing_id) DO UPDATE SET reference=excluded.reference,task=excluded.task,
      commitment=excluded.commitment,help_date=excluded.help_date,contact_url=excluded.contact_url
    WHERE volunteer_requests.help_date<?`,
    [crypto.randomUUID(),data.task,data.commitment,data.date,data.contact,villageId,listingId,email,today]);
}

export function withdrawVolunteerRequest(env, villageId, email, reference, moderator) {
  return run(env, `DELETE FROM volunteer_requests WHERE reference=? AND listing_id IN
    (SELECT l.id ${publishedGroup} AND (? OR ${groupOwner}))`, [reference,villageId,Number(moderator),email]);
}

export function publishPost(env, villageId, email, body, listingId) {
  return run(env, `INSERT INTO posts (village_id, author_email, body, listing_id)
    VALUES (?, ?, ?, ?)`, [villageId, email, body, listingId]);
}

// Restrict both the original event and its replacement organiser for listing owners.
const eventScope = ` AND (? OR listing_id IN (
  SELECT o.listing_id FROM listing_owners o JOIN users u ON u.id = o.user_id
  JOIN listings l ON l.id = o.listing_id WHERE u.email = ? AND l.village_id = events.village_id
  AND l.status = 'published' AND l.archived_at IS NULL))`;

export function meetingCoverage(env, villageId, listingId, dates) {
  return getAll(env, `SELECT starts_at, max(cancelled=0) AS active FROM events
    WHERE village_id=? AND listing_id=? AND starts_at IN
    (SELECT value FROM json_each(?)) GROUP BY starts_at ORDER BY starts_at`,
    [villageId, listingId, JSON.stringify(dates.map(d => d.start))]);
}

export function setCancellation(env, villageId, selected, access, cancelled) {
  // Detach this date so a later series edit cannot silently undo the notice.
  return run(env, `UPDATE events SET cancelled=?, calendar_sequence=calendar_sequence+1, series_id=NULL
    WHERE village_id=? AND id=? AND title=? AND starts_at=? AND listing_id IS ?
    AND cancelled!=?` + eventScope,
    [+cancelled, villageId, selected.id, selected.title, selected.starts_at, selected.listing_id, +cancelled, +access.owner, access.email]);
}

export function addMeetings(env, villageId, listing, dates, access) {
  return run(env, `INSERT INTO events (title,location,description,starts_at,ends_at,listing_id,village_id,created_by_email,series_id)
    SELECT substr(l.title,1,185) || ' meeting', coalesce(json_extract(l.profile_json,'$.address'),''), '',
      d.value ->> '$.start', d.value ->> '$.end', l.id, l.village_id, ?, ?
    FROM listings l, json_each(?) d WHERE l.id=? AND l.village_id=? AND l.kind='group'
    AND l.status='published' AND l.archived_at IS NULL AND l.profile_json IS ? AND l.title=?
    AND (? OR EXISTS (SELECT 1 FROM listing_owners o JOIN users u ON o.user_id=u.id
      WHERE o.listing_id=l.id AND u.email=?))
    AND NOT EXISTS (SELECT 1 FROM events e WHERE e.village_id=l.village_id
      AND e.listing_id=l.id AND e.starts_at=(d.value ->> '$.start'))`,
    [access.email, crypto.randomUUID(), JSON.stringify(dates), listing.id, villageId,
      listing.profile_json, listing.title, +access.owner, access.email]);
}

export function managedEvents(env, villageId, access, id = null) {
  return getAll(env, `SELECT * FROM events WHERE village_id = ? AND (? IS NULL OR id = ?)
    ${eventScope} ORDER BY starts_at ASC`, [villageId, id, id, +access.owner, access.email]);
}

export function seriesDates(env, villageId, selected, scope, access) {
  return getAll(env, `SELECT id, title, starts_at FROM events WHERE village_id = ? AND series_id = ?
    AND listing_id IS ? AND starts_at >= ?` + eventScope,
    [villageId, selected.series_id, selected.listing_id, scope === 'following' ? selected.starts_at : '',
      +access.owner, access.email]);
}

export function deleteEvent(env, villageId, selected, scope, access) {
  const filter = scope === 'one' ? 'id = ?' : 'series_id = ? AND listing_id IS ? AND starts_at >= ?';
  const values = scope === 'one' ? [selected.id] :
    [selected.series_id, selected.listing_id, scope === 'following' ? selected.starts_at : ''];
  return run(env, 'DELETE FROM events WHERE village_id = ? AND ' + filter + eventScope,
    [villageId, ...values, +access.owner, access.email]);
}

export function publicListing(env, villageId, id) {
  const { sql, params } = publicListingQuery(villageId, id);
  return getFirst(env, sql, params);
}

function publicListingQuery(villageId, id) {
  return { sql: `SELECT id, title, description, url, kind, profile_json, owner_user_id, logo_key, logo_alt, village_id, cover_key, cover_alt,
      CASE WHEN confirmed_at >= datetime('now','-180 days') THEN confirmed_at END AS checked
    FROM listings WHERE village_id = ? AND id = ?
      AND status = 'published' AND archived_at IS NULL`, params: [villageId, id] };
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

/** Write query - returns D1 result metadata ({ meta: { changes, last_row_id, ... } }). */
export async function run(env, sql, params = []) {
  return getDb(env).prepare(sql).bind(...params).run();
}

/** INSERT helper that also returns the new row's id (D1's run() meta.last_row_id is unreliable across bindings). */
export async function insertAndGetId(env, sql, params = []) {
  const result = await getDb(env).prepare(sql).bind(...params).run();
  return result?.meta?.last_row_id ?? null;
}

/**
 * Atomic multi-statement write - D1 runs a batch inside one implicit transaction, so either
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
    WHERE v.status = 'active' AND NOT EXISTS (SELECT 1 FROM village_members m WHERE m.village_id = v.id AND m.role = 'owner')
    ORDER BY v.name, v.slug`);
}

/* Listing management. Keep private contact data out of public queries. */
export function listingVillage(env, slug) {
  return getFirst(env, "SELECT id, name, slug, county, place, moderation_level FROM villages WHERE slug = ? AND status = 'active'", [slug]);
}

export function confirmDetails(env, villageId, listing, email) {
  return run(env, `UPDATE listings SET confirmed_at=datetime('now') WHERE village_id=? AND id=?
    AND status='published' AND archived_at IS NULL AND updated_at=? AND confirmed_at IS ?
    AND EXISTS (SELECT 1 FROM listing_owners o JOIN users u ON u.id=o.user_id
      WHERE o.listing_id=listings.id AND u.email=?)`,
    [villageId, listing.id, listing.updated_at, listing.confirmed_at, email]);
}

export function managedListing(env, villageId, id) {
  return getFirst(env, 'SELECT * FROM listings WHERE village_id = ? AND id = ?', [villageId, id]);
}

export function createApprovedVillage(env, slug, name, county = '', place = slug) {
  return batch(env, [
    { sql: "INSERT INTO villages (slug, name, moderation_level, county, place) VALUES (?, ?, 'approve_all', ?, ?)", params: [slug, name, county, place] },
    { sql: `INSERT INTO categories (village_id, name, slug, sort_order)
      SELECT id, 'Shops', 'shops', 4 FROM villages WHERE slug = ?
      UNION ALL SELECT id, 'Services', 'services', 5 FROM villages WHERE slug = ?`, params: [slug, slug] }
  ]);
}

export function listingCategories(env, villageId) {
  return getAll(env, 'SELECT id, name FROM categories WHERE village_id = ? ORDER BY sort_order, name', [villageId]);
}

// Only fixed SQL expressions are passed here. User input stays bound.
const comparableName = field => [' ', '-', '.', "'", ','].reduce(
  (sql, char) => "replace(" + sql + ", '" + char.replace("'", "''") + "', '')",
  "lower(replace(" + field + ", '&', 'and'))");

export function publishedNamesakes(env, villageId, title) {
  return getAll(env, `SELECT id, title, owner_user_id IS NULL AS available FROM listings WHERE village_id = ?
    AND status = 'published' AND archived_at IS NULL
    AND ${comparableName('title')} = ${comparableName('?')} ORDER BY id`, [villageId, title]);
}

export function onboardingVillages(env) {
  return getAll(env, "SELECT id, slug, name, county, place FROM villages WHERE status = 'active' ORDER BY name");
}

export function organisationDestinations(env, source, email) {
  return getAll(env, `SELECT v.slug, v.name, v.moderation_level, l.id, l.status, l.archived_at,
    EXISTS (SELECT 1 FROM listing_owners o JOIN users u ON u.id=o.user_id
      WHERE o.listing_id=l.id AND u.email=?) AS owned
    FROM villages v LEFT JOIN listings l ON l.village_id=v.id AND l.organisation_key=?
    WHERE v.status='active' AND v.id<>? ORDER BY v.name`, [email, source.organisation_key, source.village_id]);
}

// D1 batch is transactional. Recheck the live source, destination and actor on write.
// Only public profile fields travel. Local roles, contacts, claims and content stay put.
export async function shareOrganisation(env, source, destination, email, refresh) {
  const key = source.organisation_key || crypto.randomUUID();
  const origin = `SELECT l.*, u.id AS actor FROM listings l
    JOIN listing_owners o ON o.listing_id=l.id JOIN users u ON u.id=o.user_id
    JOIN villages v ON v.id=l.village_id
    WHERE l.id=? AND v.id=? AND v.status='active' AND l.archived_at IS NULL
    AND l.status='published' AND u.email=? AND l.organisation_key=?`;
  const params = [source.id, source.village_id, email, key, destination.id];
  const status = "CASE WHEN v.moderation_level='auto' THEN 'published' ELSE 'pending' END";
  const target = `FROM (${origin}) s JOIN villages v ON v.id=? AND v.status='active' AND v.id<>s.village_id`;
  if (refresh) {
    return run(env, `UPDATE listings SET title=s.title, description=s.description, url=s.url,
      kind=s.kind, profile_json=s.profile_json, updated_at=datetime('now'), status=${status}
      ${target} WHERE listings.village_id=v.id AND listings.organisation_key=s.organisation_key
      AND listings.archived_at IS NULL AND listings.id=? AND EXISTS (
        SELECT 1 FROM listing_owners o WHERE o.listing_id=listings.id AND o.user_id=s.actor)`,
    [...params, refresh]);
  }
  const results = await batch(env, [
    { sql: `UPDATE listings SET organisation_key=? WHERE id=? AND organisation_key IS NULL
      AND village_id=? AND archived_at IS NULL AND status='published' AND EXISTS (
        SELECT 1 FROM listing_owners o JOIN users u ON u.id=o.user_id WHERE o.listing_id=listings.id AND u.email=?)`,
      params: [key, source.id, source.village_id, email] },
    { sql: `INSERT INTO listings (village_id, title, description, url, kind, profile_json, owner_user_id, status, organisation_key, suggested_by, suggested_kind)
      SELECT v.id, s.title, s.description, s.url, s.kind, s.profile_json, s.actor, ${status}, s.organisation_key, s.actor, s.kind
      ${target} WHERE NOT EXISTS (SELECT 1 FROM listings x WHERE x.village_id=v.id AND
        (x.organisation_key=s.organisation_key OR (x.status IN ('published','pending') AND x.archived_at IS NULL
        AND replace(trim(x.title),' ','')=replace(trim(s.title),' ','') COLLATE NOCASE)))`, params },
  ]);
  return results[1];
}

export function findOrganisations(env, villageId, title) {
  return getAll(env, `SELECT id,title,kind,owner_user_id IS NULL AS available FROM listings
    WHERE village_id = ? AND status = 'published' AND archived_at IS NULL
    AND (instr(lower(title),lower(?)) > 0 OR
      (${comparableName('?')} <> '' AND instr(${comparableName('title')},${comparableName('?')}) > 0))
    ORDER BY title COLLATE NOCASE LIMIT 20`, [villageId, title, title, title]);
}

export function setListingPin(env, villageId, id, pinned) {
  return run(env, `UPDATE listings SET pinned = ?, pin_order = (
    SELECT coalesce(max(pin_order), 0) + 1 FROM listings WHERE village_id = ? AND pinned = 1)
    WHERE village_id = ? AND id = ? AND status = 'published' AND archived_at IS NULL`,
    [Number(pinned), villageId, villageId, id]);
}

export function movePin(env, villageId, id, direction) {
  // Materialise the original positions so both rows swap in one statement.
  return run(env, `WITH pins AS MATERIALIZED (
    SELECT id, pin_order, row_number() OVER (ORDER BY pin_order, id) AS pos
    FROM listings WHERE village_id = ? AND pinned = 1 AND status = 'published' AND archived_at IS NULL
  ), pair AS MATERIALIZED (
    SELECT a.id AS first_id, b.id AS second_id, a.pin_order AS first_rank, b.pin_order AS second_rank
    FROM pins a JOIN pins b ON b.pos = a.pos + ? WHERE a.id = ?
  )
  UPDATE listings SET pin_order = CASE WHEN id = (SELECT first_id FROM pair)
    THEN (SELECT second_rank FROM pair) ELSE (SELECT first_rank FROM pair) END
    WHERE village_id = ? AND id IN ((SELECT first_id FROM pair), (SELECT second_id FROM pair))`,
    [villageId, direction, id, villageId]);
}

export function villageActivity(env, slug) {
  return getAll(env, `SELECT action, target_type, created_at,
    CASE WHEN target_type = 'listing' THEN target_id END AS listing_id
    FROM governance_events WHERE village_slug = ? ORDER BY id DESC LIMIT 30`, [slug]);
}

export function villageListings(env, villageId) {
  return getAll(env, `SELECT id, title, kind, status, created_at, pinned, pin_order, category_id, archived_at, owner_user_id, description, url, profile_json
    FROM listings WHERE village_id = ? ORDER BY archived_at IS NOT NULL, title COLLATE NOCASE`, [villageId]);
}

export function listingClaims(env, villageId) {
  return getAll(env, `SELECT c.id, c.listing_id, u.email, l.title
    FROM listing_claims c JOIN listings l ON l.id = c.listing_id JOIN users u ON u.id = c.user_id
    WHERE l.village_id = ? AND l.archived_at IS NULL AND l.owner_user_id IS NULL AND l.status = 'published'
    ORDER BY c.id`, [villageId]);
}

export function claimableListing(env, id, email) {
  return getFirst(env, `SELECT l.id, l.title, v.slug, v.name,
      EXISTS (SELECT 1 FROM listing_claims c JOIN users u ON u.id = c.user_id
              WHERE c.listing_id = l.id AND u.email = ?) AS requested
    FROM listings l JOIN villages v ON v.id = l.village_id
    WHERE v.status = 'active' AND l.id = ? AND l.owner_user_id IS NULL AND l.archived_at IS NULL AND l.status = 'published'`,
    [email, id]);
}

export function createUnownedListing(env, villageId, data) {
  return insertAndGetId(env, `INSERT INTO listings
    (village_id, title, description, url, kind, category_id, contact_email, profile_json, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'published')`,
    [villageId, data.title, data.description, data.url, data.kind, data.categoryId, data.contact, data.profile]);
}

export function updateListing(env, listing, data, moderator) {
  // Recheck ownership at write time. A concurrent successful claim must leave contact_email empty.
  return run(env, `UPDATE listings SET title = ?, description = ?, url = ?, kind = ?, category_id = ?, profile_json = ?,
    contact_email = CASE WHEN owner_user_id IS NULL THEN ? ELSE '' END,
    status = CASE WHEN ? THEN status WHEN status = 'published' AND
      (SELECT moderation_level FROM villages WHERE id = village_id) = 'auto' THEN 'published' ELSE 'pending' END,
    updated_at = datetime('now')
    WHERE village_id = ? AND id = ? AND archived_at IS NULL AND (? OR EXISTS (
      SELECT 1 FROM listing_owners o JOIN users u ON u.id = o.user_id WHERE o.listing_id = listings.id AND u.email = ?
    ))`, [data.title, data.description, data.url, data.kind, data.categoryId, data.profile, data.contact,
    Number(moderator), listing.village_id, listing.id, Number(moderator), data.actor]);
}

export function setListingArchive(env, listing, archive, actor, moderator) {
  return batch(env, [
    { sql: `UPDATE listings SET pinned = 0, archived_at = CASE WHEN ? THEN datetime('now') ELSE NULL END,
      updated_at = datetime('now') WHERE id = ? AND village_id = ? AND (archived_at IS NULL) = ?
      AND (? OR EXISTS (SELECT 1 FROM listing_owners o JOIN users u ON u.id = o.user_id
        WHERE o.listing_id = listings.id AND u.email = ?))`,
      params: [Number(archive), listing.id, listing.village_id, Number(archive), Number(moderator), actor] },
    { sql: `DELETE FROM listing_claims WHERE listing_id = ? AND EXISTS
      (SELECT 1 FROM listings WHERE id = ? AND archived_at IS NOT NULL)`, params: [listing.id, listing.id] },
  ]);
}

// D1 executes this batch atomically. Recheck both authority and the observed primary
// inside the transaction, including when a queued request races a previous transfer.
export async function changeListingOwners(env, listing, actor, targetId, action) {
  const { id, village_id: villageId, owner_user_id: primary } = listing;
  if (!primary || !['add', 'remove', 'transfer'].includes(action) ||
      (action === 'transfer' && primary === targetId)) return false;
  const scope = `SELECT l.id FROM listings l JOIN villages v ON v.id=l.village_id
    JOIN users a ON a.email=? JOIN users t ON t.id=?
    WHERE l.id=? AND v.id=? AND v.status='active' AND l.owner_user_id=?
      AND (a.is_site_owner=1 OR EXISTS (SELECT 1 FROM village_members m
        WHERE m.user_id=a.id AND m.village_id=v.id AND m.role='owner')
        OR EXISTS (SELECT 1 FROM listing_owners o WHERE o.listing_id=l.id
          AND o.user_id=a.id AND (? <> 'transfer' OR a.id=l.owner_user_id)))`;
  const params = [actor, targetId, id, villageId, primary, action];
  const add = { sql: `INSERT OR IGNORE INTO listing_owners (listing_id,user_id)
    SELECT id, ? FROM (${scope})`, params: [targetId, ...params] };
  if (action === 'add') return Boolean((await batch(env, [add]))[0].meta.changes);

  const transfer = action === 'transfer';
  const removed = transfer ? primary : targetId;
  const remove = { sql: `DELETE FROM listing_owners WHERE listing_id IN (${scope})
    AND user_id=? AND EXISTS (SELECT 1 FROM listing_owners WHERE listing_id=? AND user_id<>?)`,
    params: [...params, removed, id, removed] };
  // Only a successful removal of the primary can leave its pointer without a row.
  const repoint = { sql: `UPDATE listings SET owner_user_id=(
      SELECT user_id FROM listing_owners WHERE listing_id=?
      ORDER BY (user_id=?) DESC, added_at, user_id LIMIT 1
    ), updated_at=datetime('now') WHERE id=? AND village_id=? AND owner_user_id=?
      AND NOT EXISTS (SELECT 1 FROM listing_owners WHERE listing_id=? AND user_id=?)`,
    params: [id, transfer ? targetId : null, id, villageId, removed, id, removed] };
  const results = await batch(env, transfer ? [add, remove, repoint] : [remove, repoint]);
  return results.at(-2).meta.changes === 1;
}

export function queueListingClaim(env, listing, email) {
  return run(env, `INSERT INTO listing_claims (listing_id, user_id)
    SELECT l.id, u.id FROM listings l CROSS JOIN users u WHERE l.id = ? AND l.village_id = ?
      AND u.email = ? AND l.owner_user_id IS NULL AND l.archived_at IS NULL AND l.status = 'published'
    ON CONFLICT(listing_id, user_id) DO NOTHING`, [listing.id, listing.village_id, email]);
}

export function reserveReviewAlert(env, villageId, kind) {
  return run(env, `INSERT OR IGNORE INTO rate_limits (bucket, window_key, count)
    VALUES (?, strftime('%Y-%m-%dT%H','now'), 1)`, ['review:' + villageId + ':' + kind]);
}

export function reviewRecipients(env, villageId) {
  return getAll(env, `WITH owners AS (
      SELECT u.email FROM village_members m JOIN users u ON m.user_id = u.id
      WHERE m.village_id = ? AND m.role = 'owner'
    )
    SELECT email FROM owners
    UNION SELECT email FROM users WHERE is_site_owner = 1 AND NOT EXISTS (SELECT 1 FROM owners)`,
    [villageId]);
}

export function listingRecipients(env, villageId, listingId) {
  return getAll(env, `SELECT DISTINCT u.email FROM listing_owners o
    JOIN users u ON u.id = o.user_id JOIN listings l ON l.id = o.listing_id
    WHERE l.village_id = ? AND l.id = ?`, [villageId, listingId]);
}

export function decideListing(env, villageId, id, approved, featured) {
  return run(env, `UPDATE listings SET status = ?, featured = ?, updated_at = datetime('now')
    WHERE id = ? AND village_id = ? AND archived_at IS NULL AND status = 'pending'`,
    [approved ? 'published' : 'rejected', approved && featured ? 1 : 0, id, villageId]);
}

export function claimRecipient(env, listingId, claimId) {
  return getFirst(env, `SELECT u.email FROM listing_claims c JOIN users u ON u.id = c.user_id
    WHERE c.listing_id = ? AND c.id = ?`, [listingId, claimId]);
}

export function declineListingClaim(env, listing, claimId) {
  return run(env, 'DELETE FROM listing_claims WHERE id = ? AND listing_id = ?', [claimId, listing.id]);
}

// Atomic first-owner assignment. A competing claim cannot add a second owner.
// The legacy governance override can also assign an unpublished listing.
export async function assignFirstOwner(env, listing, { claimId = null, email = null, overrideId = null }) {
  const [result, , closed] = await batch(env, [
    { sql: `UPDATE listings AS l SET owner_user_id = u.id, contact_email = '', updated_at = datetime('now')
      FROM users AS u
      WHERE l.id = ? AND l.village_id = ? AND l.archived_at IS NULL AND l.owner_user_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM listing_owners WHERE listing_id = l.id)
        AND (u.id = ? OR (l.status = 'published' AND (
          (u.email = ? AND l.contact_email = u.email AND l.contact_email <> '')
          OR EXISTS (SELECT 1 FROM listing_claims c WHERE c.id = ? AND c.listing_id = l.id AND c.user_id = u.id)
        )))`,
      params: [listing.id, listing.village_id, overrideId, email, claimId] },
    { sql: `INSERT OR IGNORE INTO listing_owners (listing_id, user_id)
      SELECT id, owner_user_id FROM listings WHERE id = ? AND owner_user_id IS NOT NULL`, params: [listing.id] },
    // Capture only competing claimants in the same transaction that closes their requests.
    { sql: `SELECT u.email FROM listing_claims c JOIN users u ON u.id = c.user_id
      JOIN listings l ON l.id = c.listing_id
      WHERE l.id = ? AND l.village_id = ? AND c.user_id <> l.owner_user_id`,
      params: [listing.id, listing.village_id] },
    { sql: `DELETE FROM listing_claims WHERE listing_id = ? AND EXISTS
      (SELECT 1 FROM listings WHERE id = ? AND owner_user_id IS NOT NULL)`, params: [listing.id, listing.id] },
  ]);
  return result.meta.changes === 1 ? { closed: closed.results } : null;
}

export function eraseClaimData(userId, email) {
  return [
    { sql: 'DELETE FROM listing_claims WHERE user_id = ?', params: [userId] },
    { sql: "UPDATE listings SET contact_email = '' WHERE contact_email = ?", params: [email] },
  ];
}

export function myPendingClaims(env, email) {
  return getAll(env, `SELECT l.id, l.title, v.name FROM listing_claims c
    JOIN users u ON u.id = c.user_id JOIN listings l ON l.id = c.listing_id
    JOIN villages v ON v.id = l.village_id
    WHERE v.status = 'active' AND u.email = ? AND l.status = 'published' AND l.owner_user_id IS NULL AND l.archived_at IS NULL
    ORDER BY c.id DESC`, [email]);
}

export function listingQueues(env, email, siteOwner) {
  return getAll(env, `SELECT v.name, v.slug, v.county, v.place, v.postcode_districts, v.latitude, v.longitude,
    COUNT(c.id) AS requests,
    (SELECT g.created_at FROM governance_events g WHERE g.village_slug=v.slug ORDER BY g.id DESC LIMIT 1) AS last_activity,
    (SELECT count(*) FROM listings b WHERE b.village_id = v.id
      AND b.status = 'published' AND b.archived_at IS NULL) AS published,
    (SELECT count(*) FROM events e LEFT JOIN listings b ON b.id = e.listing_id AND b.village_id = v.id
      WHERE e.village_id = v.id AND e.starts_at >= datetime('now')
      AND (e.listing_id IS NULL OR (b.status = 'published' AND b.archived_at IS NULL))) AS upcoming,
    (SELECT COUNT(*) FROM listings p WHERE p.village_id = v.id
      AND p.status = 'pending' AND p.archived_at IS NULL) AS pending
    FROM villages v
    LEFT JOIN listings l ON l.village_id = v.id AND l.archived_at IS NULL AND l.status = 'published' AND l.owner_user_id IS NULL
    LEFT JOIN listing_claims c ON c.listing_id = l.id
    WHERE v.status = 'active' AND (? OR EXISTS (SELECT 1 FROM village_members m JOIN users u ON u.id = m.user_id
      WHERE m.village_id = v.id AND m.role = 'owner' AND u.email = ?))
    GROUP BY v.id ORDER BY v.name`, [Number(siteOwner), email]);
}

export function suggestListing(env, villageId, data) {
  return run(env, `INSERT INTO listings
    (village_id, title, description, url, status, kind, owner_user_id, profile_json, category_id,
      suggested_by, suggested_kind, suggestion_key)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(suggested_by,village_id,suggestion_key)
      WHERE suggested_by IS NOT NULL AND archived_at IS NULL AND status IN ('pending','published') DO NOTHING`,
    [villageId, data.title, data.description, data.url, data.status, data.kind, data.ownerId, data.profile,
      data.categoryId, data.actor, data.actor ? data.kind : null, data.key]);
}

// Editors receive raw titles. Public views add the cancellation notice.
const visibleEvents = `(SELECT id,village_id,listing_id,starts_at,ends_at,description,location,
  created_at,cancelled,calendar_sequence,series_id,
  CASE WHEN cancelled THEN 'Cancelled: ' || title ELSE title END AS title FROM events)`;
const eventSource = `, l.title AS organiser FROM ${visibleEvents} e
  LEFT JOIN listings l ON l.id = e.listing_id AND l.village_id = e.village_id
    AND l.archived_at IS NULL AND l.status = 'published'
  WHERE e.village_id = ?`;
const eventQuery = 'SELECT e.*' + eventSource;
const eventSummary = 'SELECT e.id, e.title, e.starts_at, e.location' + eventSource;

// The unfiltered anonymous landing page can resolve the village and all its
// sections in one D1 statement. Only fixed, internal query parameters marked
// with this symbol become a reference to the shared row. All input stays bound.
const homeId = Symbol('outer village');
const sectionFields = [
  'id title featured category_name kind owner_user_id profile_json logo_key is_new checked description total review_count average',
  'category', 'id title', 'day count', 'id title starts_at location organiser',
  'slug title', 'id body featured created_at listing_id starts_at location publisher',
  'total', 'id title starts_at location organiser',
];

function homeSnapshot(queries) {
  const params = [];
  const sections = queries.map(({ sql, params: values }, i) => {
    let index = 0;
    const source = sql.replace(/\?/g, () => {
      const value = values[index++];
      if (value === homeId) return '(SELECT id FROM hub)';
      params.push(value);
      return '?';
    });
    const fields = sectionFields[i].split(' ').map(name => "'" + name + "'," + name);
    // A scalar subquery can lose its JSON subtype across SQLite versions.
    // Mark each array explicitly so the outer json_array never quotes it.
    return 'json((SELECT json_group_array(json_object(' + fields.join(',') + ')) FROM (' + source + ')))';
  });
  return { sql: `WITH hub AS MATERIALIZED (SELECT * FROM villages WHERE slug=?)
    SELECT hub.id, hub.slug, hub.name, hub.county, hub.status, hub.content_json,
      hub.facebook_url, hub.instagram_url, hub.challenge_json,
      CASE WHEN hub.status='active' THEN json_array(${sections.join(',')}) END AS sections
      FROM hub`, params };
}

export async function villageGuideData(env, villageId, directory, now) {
  const ids = await unicodeMatches(env, villageId, directory.query);
  const [page] = directoryQueries(villageId, directory, ids);
  const [places, events] = await batch(env, [
    page,
    { sql: eventSummary + ' AND e.starts_at >= ? ORDER BY e.starts_at,e.id LIMIT 10',
      params: [villageId, now] },
  ]);
  return { listings: places.results, events: events.results };
}

// One read transaction for the home page. No cached visibility or membership decisions.
export async function villageHomeData(env, village, email, directory, calendar, feed, slug) {
  const villageId = village?.id ?? homeId;
  const { from, until, current, month, boundaries } = calendar;
  const unicodeIds = await unicodeMatches(env, villageId, directory.query);
  const queries = [
    ...directoryQueries(villageId, directory, unicodeIds),
    dayCounts(villageId, null, boundaries),
    { sql: eventSummary + " AND e.starts_at >= ? AND e.starts_at < ? " +
        "ORDER BY e.starts_at < datetime('now'), e.starts_at, e.id LIMIT 6",
      params: [villageId, from, until] },
    { sql: 'SELECT slug, title FROM group_pages WHERE village_id = ? ORDER BY sort_order ASC, title ASC',
      params: [villageId] },
    publicPostsQuery(villageId, feed.size + 1, null, feed),
    residentStatusQuery(villageId, email),
  ];
  if (month === current) queries.push({
    sql: eventSummary + " AND e.starts_at >= datetime('now') ORDER BY e.starts_at,e.id LIMIT 4",
    params: [villageId],
  });
  let rows;
  if (villageId === homeId) {
    const snapshot = homeSnapshot(queries);
    const result = await getFirst(env, snapshot.sql, [slug, ...snapshot.params]);
    if (!result?.sections) return { village: result };
    const { sections, ...info } = result;
    village = info;
    rows = JSON.parse(sections);
  } else {
    rows = (await batch(env, queries)).map(result => result.results);
  }
  const [listings, categories, pins, counts, events, groups, posts, [resident], upcoming = []] = rows;
  return { village, listings, categories: categories.map(c => c.category), pins, counts, events, groups, posts, resident,
    later: upcoming.filter(e => e.starts_at >= until) };
}

export function setChallenge(env, villageId, goal) {
  return run(env, "UPDATE villages SET challenge_json=? WHERE id=? AND status='active'",
    [goal ? JSON.stringify(goal) : null, villageId]);
}

export function challengeProgress(env, villageId, kind, from, until, email) {
  // An existing public entry with the same name keeps a duplicate from advancing the goal.
  return getFirst(env, `SELECT count(*) AS total, max(mine) AS contributed FROM (
    SELECT max(l.suggested_by=(SELECT id FROM users WHERE email=?)) AS mine
    FROM listings l JOIN villages v ON v.id=l.village_id
    WHERE v.id=? AND v.status='active' AND l.kind=? AND l.status='published'
      AND l.archived_at IS NULL AND l.created_at<? AND l.created_at<=datetime('now')
    GROUP BY lower(trim(l.title)) HAVING min(l.created_at)>=?
  )`, [email || null, villageId, kind, until, from]);
}

export function publicEvent(env, villageId, id) {
  return getFirst(env, eventQuery + ' AND e.id = ?', [villageId, id]);
}

// Recheck public visibility on demand, preserving the tab's most recent order.
export async function recentTitles(env, villageId, paths) {
  const queries = paths.map(path => {
    const [kind, id] = path.split('/');
    return kind === 'events'
      ? { sql: eventSummary + ' AND e.id = ?', params: [villageId, +id] }
      : publicListingQuery(villageId, +id);
  });
  return (await batch(env, queries)).flatMap(({ results }, i) =>
    results.length ? [{ path: paths[i], title: results[0].title }] : []);
}

export function upcoming(env, villageId, limit) {
  return getAll(env, eventQuery + " AND e.starts_at >= datetime('now') ORDER BY e.starts_at LIMIT ?", [villageId, limit]);
}

// Scan one indexed month. Bucket only matching events at the actual London
// midnights, including 23- and 25-hour days. Empty months need no day rows.
function dayCounts(villageId, organiser, boundaries) {
  const cutoffs = boundaries.slice(1, -1);
  const cases = cutoffs.map((_, i) => `WHEN e.starts_at < ? THEN ${i + 1}`).join(' ');
  return { sql: `SELECT CASE ${cases} ELSE ${boundaries.length - 1} END AS day, count(*) AS count
      FROM events e WHERE e.village_id=? AND e.starts_at>=? AND e.starts_at<?
      ${organiser === null ? '' : 'AND e.listing_id=?'} GROUP BY day`,
    params: [...cutoffs, villageId, boundaries[0], boundaries.at(-1), ...(organiser === null ? [] : [organiser])] };
}

export async function calendarPage(env, villageId, organiser, from, until, boundaries, offset, size) {
  const queries = [
    { sql: `SELECT l.id, l.title FROM listings l WHERE l.village_id=?
        AND l.status='published' AND l.archived_at IS NULL
        AND (l.id=? OR EXISTS (SELECT 1 FROM events e WHERE e.listing_id=l.id AND e.village_id=l.village_id))
        ORDER BY l.title COLLATE NOCASE, l.id`, params: [villageId, organiser] },
    { sql: 'SELECT e.id,e.title,e.starts_at,e.ends_at,e.location' + eventSource +
        ` AND (? IS NULL OR l.id=?) AND e.starts_at>=? AND e.starts_at<?
          ORDER BY e.starts_at,e.id LIMIT ? OFFSET ?`,
      params: [villageId, organiser, organiser, from, until, size+1, offset] },
  ];
  if (boundaries) queries.push(dayCounts(villageId, organiser, boundaries));
  const [choices, items, counts = []] = (await batch(env, queries)).map(r => r.results);
  return { choices, items: items.slice(0, size), more: items.length > size, counts };
}


export function eventOrganisers(env, villageId) {
  return getAll(env, `SELECT id, title FROM listings WHERE village_id = ?
    AND status = 'published' AND archived_at IS NULL ORDER BY title COLLATE NOCASE`, [villageId]);
}

export function saveEvent(env, villageId, id, event, access) {
  if (event.series) {
    return run(env, `UPDATE events SET title = ?, description = ?, location = ?,
      starts_at = json_extract(d.value, '$.start'), ends_at = json_extract(d.value, '$.end')
      FROM json_each(?) AS d WHERE events.id = json_extract(d.value, '$.id')
      AND village_id = ? AND series_id = ? AND listing_id IS ?` + eventScope,
      [event.title, event.description, event.location, JSON.stringify(event.dates),
        villageId, event.series, event.organiser, +access.owner, access.email]);
  }
  const values = [event.title, event.description, event.location, event.start, event.end, event.organiser];
  if (id) return run(env, `UPDATE events SET title = ?, description = ?, location = ?, starts_at = ?,
    ends_at = ?, listing_id = ?, series_id = CASE WHEN listing_id IS ? THEN series_id END
    WHERE id = ? AND village_id = ?` + eventScope,
    [...values, event.organiser, id, villageId, +access.owner, access.email]);
  // One SQLite statement keeps the series atomic and avoids a bind per occurrence.
  return run(env, `INSERT INTO events (title, description, location, starts_at, ends_at, listing_id, village_id, created_by_email, series_id)
    SELECT ?, ?, ?, json_extract(value, '$.start'), json_extract(value, '$.end'), ?, ?, ?, ?
    FROM json_each(?)`, [event.title, event.description, event.location, event.organiser,
    villageId, access.email, event.dates.length > 1 ? crypto.randomUUID() : null, JSON.stringify(event.dates)]);
}

export function registryVillage(env, slug) {
  return getFirst(env, 'SELECT id, status, moderation_level FROM villages WHERE slug = ?', [slug]);
}

export function registryRows(env) {
  return getAll(env, `SELECT v.id, v.name, v.slug, v.status, v.moderation_level, v.created_at,
    v.postcode_districts, v.latitude, v.longitude, v.county,
    (SELECT count(*) FROM village_members WHERE village_id = v.id) AS members,
    (SELECT count(*) FROM listings WHERE village_id = v.id) AS listings,
    (SELECT count(*) FROM posts WHERE village_id = v.id) AS posts,
    (SELECT count(*) FROM events WHERE village_id = v.id) AS events,
    max(v.created_at,
      coalesce((SELECT max(created_at) FROM village_members WHERE village_id = v.id), ''),
      coalesce((SELECT max(updated_at) FROM listings WHERE village_id = v.id), ''),
      coalesce((SELECT max(created_at) FROM posts WHERE village_id = v.id), ''),
      coalesce((SELECT max(created_at) FROM events WHERE village_id = v.id), ''),
      coalesce((SELECT max(created_at) FROM governance_events WHERE village_slug = v.slug), '')
    ) AS last_activity
    FROM villages v ORDER BY v.name COLLATE NOCASE, v.slug`);
}

export function applyRegistryChange(env, village, change, audit) {
  const update = change.status
    ? { sql: 'UPDATE villages SET status = ? WHERE id = ?', params: [change.status, village.id] }
    : { sql: 'UPDATE villages SET moderation_level = ? WHERE id = ?', params: [change.level, village.id] };
  return batch(env, [update, audit]);
}


// Editing a post requires both its original author and current publishing access.
const authorScope = `village_id = ? AND author_email = ? AND
  ((listing_id IS NULL AND ?) OR listing_id IN (
    SELECT l.id FROM listings l WHERE l.village_id = posts.village_id
    AND l.status = 'published' AND l.archived_at IS NULL AND (? OR EXISTS (
      SELECT 1 FROM listing_owners o JOIN users u ON u.id = o.user_id
      WHERE o.listing_id = l.id AND u.email = ?))))`;

function authorParams(villageId, access) {
  return [villageId, access.email, +access.owner, +access.owner, access.email];
}

export function authorPosts(env, villageId, access, listingId, offset) {
  return getAll(env, `SELECT id, body, created_at, listing_id FROM posts WHERE ${authorScope}
    AND (? IS NULL OR listing_id = ?) ORDER BY created_at DESC, id DESC LIMIT 11 OFFSET ?`,
    [...authorParams(villageId, access), listingId, listingId, offset]);
}

export function changeAuthorPost(env, villageId, access, id, body) {
  const where = ' WHERE id = ? AND ' + authorScope;
  const params = [id, ...authorParams(villageId, access)];
  return body === null
    ? run(env, 'DELETE FROM posts' + where, params)
    : run(env, 'UPDATE posts SET body = ?' + where, [body, ...params]);
}


export function publicPostById(env, villageId, id) {
  return getFirst(env, `SELECT p.id,p.listing_id,p.body,p.created_at,p.featured,l.title AS publisher
    FROM posts p LEFT JOIN listings l ON l.id=p.listing_id AND l.village_id=p.village_id
    WHERE p.id=? AND p.village_id=? AND (p.listing_id IS NULL OR
      (l.status='published' AND l.archived_at IS NULL))`, [id, villageId]);
}

// A review belongs to the listing's village. Recheck eligibility at write time.
const reviewTarget = `SELECT l.id FROM listings l JOIN villages v ON v.id = l.village_id
  WHERE l.id = ? AND v.id = ? AND v.status = 'active'
    AND l.status = 'published' AND l.archived_at IS NULL`;
const reviewAuthor = 'SELECT id FROM users WHERE email = ?';
const reviewMember = `SELECT r.user_id FROM village_residents r JOIN users u ON u.id = r.user_id
  WHERE u.email = ? AND r.village_id = ?`;

const publicByline = `CASE WHEN r.use_email=1 THEN (SELECT email FROM users WHERE id=r.user_id)
  ELSE r.display_name END AS display_name,
  r.use_email=0 AND EXISTS (SELECT 1 FROM contributor_badges b WHERE b.user_id=r.user_id AND b.status='visible') AS contributor`;

function reviewPageQuery(listingId, offset) {
  return { sql: `WITH totals AS (
    SELECT count(*) AS total, avg(rating) AS average FROM listing_reviews WHERE listing_id = ? AND hidden = 0
  ), recent AS (
    SELECT id, ${publicByline}, rating, body, updated_at, revision FROM listing_reviews r
    WHERE listing_id = ? AND hidden = 0 ORDER BY updated_at DESC, id DESC LIMIT 5 OFFSET ?
  ) SELECT * FROM totals LEFT JOIN recent ON 1 ORDER BY updated_at DESC, id DESC`, params: [listingId, listingId, offset] };
}

export function reviewViewer(env, email, villageId, listingId) {
  const { sql, params } = reviewViewerQuery(email, villageId, listingId);
  return getFirst(env, sql, params);
}

function reviewViewerQuery(email, villageId, listingId) {
  return { sql: `SELECT ${reviewNavigation} AS moderator, u.id IN (${reviewMember}) AS joined, r.id, r.revision, r.hidden,
    EXISTS(SELECT 1 FROM listing_owners o WHERE o.user_id=u.id AND o.listing_id=?) AS owns,
    EXISTS(SELECT 1 FROM village_members m WHERE m.user_id=u.id AND m.village_id=? AND m.role='owner') AS village_owner,
    EXISTS(SELECT 1 FROM favourite_listings f WHERE f.user_id=u.id AND f.listing_id=?) AS saved,
    u.display_name AS account_name, r.display_name, r.use_email, r.body, r.rating FROM users u LEFT JOIN listing_reviews r
    ON r.user_id = u.id AND r.listing_id = ? WHERE u.email = ?`, params: [email, villageId, email, villageId, listingId, villageId, listingId, listingId, email] };
}

// Fetch just this page's permissions and saved state. Publishing still checks ownership on write.
export async function listingPageData(env, villageId, id, email, reviewPage) {
  const queries = [
    publicListingQuery(villageId, id),
    publicPostsQuery(villageId, 20, id),
    reviewPageQuery(id, (reviewPage-1)*5),
  ];
  if (email) queries.push(reviewViewerQuery(email, villageId, id));
  const [[listing], posts, rows, [viewer] = []] = (await batch(env, queries)).map(r => r.results);
  return { listing, posts, rows, viewer };
}

export function writeReview(env, villageId, listingId, email, { id, revision, name, rating, body }) {
  const member = reviewMember + ' AND u.display_name IS ?';
  const values = [name || 'Resident', Number(!name), rating, body, listingId, villageId, email, villageId, name];
  if (!id) return run(env, `INSERT INTO listing_reviews(display_name,use_email,rating,body,listing_id,user_id)
    SELECT ?,?,?,?,l.id,u.user_id FROM (${reviewTarget}) l CROSS JOIN (${member}) u
    WHERE 1 ON CONFLICT(listing_id,user_id) DO NOTHING`, values);
  return run(env, `UPDATE listing_reviews SET display_name=?, use_email=?, rating=?, body=?, updated_at=CURRENT_TIMESTAMP,
    revision=revision+1, edit_count=edit_count+1 WHERE listing_id IN (${reviewTarget}) AND user_id IN (${member})
    AND id=? AND revision=? AND hidden=0`, [...values, id, revision]);
}

export function removeReview(env, villageId, listingId, email, id, revision) {
  return run(env, `DELETE FROM listing_reviews WHERE listing_id IN (${reviewTarget})
    AND user_id = (${reviewAuthor}) AND id=? AND revision=?`, [listingId, villageId, email, id, revision]);
}

export function reportReview(env, villageId, listingId, email, id, revision) {
  return run(env, `UPDATE listing_reviews SET reported=1 WHERE listing_id IN (${reviewTarget})
    AND user_id <> (${reviewAuthor}) AND id=? AND revision=? AND hidden=0
    AND EXISTS(SELECT 1 FROM listing_owners WHERE listing_id=? AND user_id=(${reviewAuthor}))`,
    [listingId, villageId, email, id, revision, listingId, email]);
}

export function reviewQueue(env, villageId, hidden, after, email) {
  return getAll(env, `SELECT r.id,r.revision,r.listing_id,l.title,${publicByline},r.body,r.rating,r.updated_at
    FROM listing_reviews r JOIN listings l ON l.id=r.listing_id
    WHERE l.village_id=? AND l.status='published' AND l.archived_at IS NULL
      AND (r.reported=1 OR r.hidden=1) AND r.hidden=? AND r.id>?
      AND NOT EXISTS(SELECT 1 FROM listing_owners o WHERE o.listing_id=l.id AND o.user_id=(${reviewAuthor}))
    ORDER BY r.id LIMIT 21`, [villageId, hidden, after, email]);
}

export async function moderateReview(env, village, listingId, id, revision, action, audit) {
  // Record only the exact revision changed, in the same transaction as the decision.
  const guard = `listing_id IN (${reviewTarget}) AND id=? AND revision=? AND hidden=?
    AND ${reviewNavigation}
    AND NOT EXISTS(SELECT 1 FROM listing_owners WHERE listing_id=? AND user_id=(${reviewAuthor}))` +
    (action === 'dismiss' ? ' AND reported=1' : '');
  const params = [listingId, village.id, id, revision, Number(action === 'restore'),
    audit.params[0], village.id, listingId, audit.params[0]];
  const [, changed] = await batch(env, [
    { sql: `INSERT INTO governance_events(actor_email,action,target_type,target_id,village_slug,detail)
        SELECT ?,?,?,?,?,? FROM listing_reviews WHERE ${guard}`, params: [...audit.params, ...params] },
    { sql: `UPDATE listing_reviews SET hidden=?, reported=0, revision=revision+1 WHERE ${guard}`,
      params: [Number(action === 'hide'), ...params] },
  ]);
  return changed;
}

const contributingListings = `FROM listings l JOIN villages v ON v.id=l.village_id
  WHERE l.suggested_by=(SELECT id FROM users WHERE email=?) AND v.status='active'
  AND l.archived_at IS NULL AND l.status IN ('pending','published')`;

export async function contributionStats(env, email, before, publishedBefore) {
  const [counts, pending, published] = await Promise.all([
    getFirst(env, `WITH reviews AS (
      SELECT count(*) AS written, coalesce(sum(r.edit_count),0) AS edits
      FROM listing_reviews r JOIN listings l ON l.id=r.listing_id JOIN villages v ON v.id=l.village_id
      WHERE r.user_id=(SELECT id FROM users WHERE email=?) AND r.hidden=0
        AND v.status='active' AND l.status='published' AND l.archived_at IS NULL
    ), suggestions AS (
      SELECT count(CASE WHEN l.suggested_kind='business' THEN 1 END) AS businesses,
        count(CASE WHEN l.suggested_kind='group' THEN 1 END) AS groups,
        count(CASE WHEN l.status='published' AND l.suggested_kind='business' THEN 1 END) AS published_businesses,
        count(CASE WHEN l.status='published' AND l.suggested_kind='group' THEN 1 END) AS published_groups,
        count(CASE WHEN l.status='pending' THEN 1 END) AS pending ${contributingListings}
    ) SELECT reviews.*, suggestions.*, g.login, g.merged, g.issues, g.reviewed, g.synced_at
      FROM reviews CROSS JOIN suggestions LEFT JOIN contribution_github g
      ON g.user_id=(SELECT id FROM users WHERE email=?)`, [email,email,email]),
    getAll(env, `SELECT l.id,l.title,v.name ${contributingListings} AND l.status='pending'
      AND l.id<? ORDER BY l.id DESC LIMIT 11`, [email,before]),
    getAll(env, `SELECT l.id,l.title,v.name,v.slug,v.county,v.place ${contributingListings} AND l.status='published'
      AND l.id<? ORDER BY l.id DESC LIMIT 11`, [email,publishedBefore]),
  ]);
  return { counts, pending, published };
}

export function beginGithubLink(env, email, flow, verifier) {
  return run(env, `INSERT INTO contribution_github(user_id,flow,verifier,started_at)
    SELECT id,?,?,CURRENT_TIMESTAMP FROM users WHERE email=?
    ON CONFLICT(user_id) DO UPDATE SET flow=excluded.flow, verifier=excluded.verifier, started_at=excluded.started_at
    WHERE contribution_github.started_at IS NULL OR contribution_github.started_at <= datetime('now','-1 minute')`,
    [flow,verifier,email]);
}

// One callback per session-bound challenge. An unlink or newer attempt invalidates outstanding writes.
export function claimGithubLink(env, email, flow, claim) {
  return getFirst(env, `UPDATE contribution_github SET flow=?
    WHERE user_id=(SELECT id FROM users WHERE email=?) AND flow=? AND started_at>datetime('now','-10 minutes')
    RETURNING verifier,github_id`, [claim,email,flow]);
}

export function saveGithubStats(env, email, claim, user, merged, issues, reviewed) {
  return run(env, `UPDATE OR IGNORE contribution_github SET github_id=?, login=?, merged=?, issues=?, reviewed=?,
    synced_at=CURRENT_TIMESTAMP, flow=NULL, verifier=NULL
    WHERE user_id=(SELECT id FROM users WHERE email=?) AND flow=? AND (github_id IS NULL OR github_id=?)`,
    [user.id,user.login,merged,issues,reviewed,email,claim,user.id]);
}

export function unlinkGithub(env, email) {
  return run(env, 'DELETE FROM contribution_github WHERE user_id=(SELECT id FROM users WHERE email=?)', [email]);
}

// One transaction keeps simultaneous requests for one mailbox from both
// passing cooldown. IP denials must not spend the site's email allowance.
export async function reserveLink(env, email, hash, expiry, ip, hourly, daily, now = Date.now()) {
  const iso = new Date(now).toISOString();
  const hour = iso.slice(0, 13), day = iso.slice(0, 10);
  const bucket = 'link-ip:' + ip;
  const increment = ' ON CONFLICT(bucket,window_key) DO UPDATE SET count=count+1 RETURNING count';
  const queries = [];
  const guards = [];
  const params = [];
  if (ip && hourly > 0) {
    queries.push({ sql: 'INSERT INTO rate_limits(bucket,window_key,count) VALUES (?,?,1)' + increment,
      params: [bucket, hour] });
    guards.push('(SELECT count FROM rate_limits WHERE bucket=? AND window_key=?) <= ?');
    params.push(bucket, hour, hourly);
  }
  if (daily > 0) {
    queries.push({ sql: "INSERT INTO rate_limits(bucket,window_key,count) SELECT 'link-global',?,1 WHERE " +
      (guards[0] || '1') + increment, params: [day, ...params] });
    guards.push("(SELECT count FROM rate_limits WHERE bucket='link-global' AND window_key=?) <= ?");
    params.push(day, daily);
  }
  guards.push("NOT EXISTS (SELECT 1 FROM magic_links WHERE email=? AND created_at > datetime('now','-60 seconds'))");
  queries.push({ sql: 'INSERT INTO magic_links(email,token_hash,expires_at) SELECT ?,?,datetime(\'now\',?) WHERE ' +
    guards.join(' AND ') + ' RETURNING id', params: [email, hash, expiry, ...params, email] });
  const rows = await batch(env, queries);
  if (ip && hourly > 0 && rows.shift().results[0].count > hourly) return 'ip';
  if (daily > 0 && rows.shift().results[0].count > daily) return 'global';
  return rows[0].results.length ? 'ok' : 'recent';
}

// Keep recently consumed rows until the mailbox cooldown ends.
export function pruneLinkHistory(env) {
  return batch(env, [
    { sql: `DELETE FROM magic_links WHERE id IN (SELECT id FROM magic_links
        WHERE (used_at IS NOT NULL AND created_at <= datetime('now','-60 seconds'))
          OR expires_at < datetime('now') LIMIT 500)` },
    { sql: `DELETE FROM rate_limits WHERE rowid IN (SELECT rowid FROM rate_limits
        WHERE window_key < date('now') LIMIT 500)` },
  ]);
}
