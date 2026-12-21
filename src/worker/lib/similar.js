/**
 * Rough "does this village already exist?" check for new-village requests.
 *
 * Pure string comparison, no dataset or outside service. It is deliberately cautious: a
 * match never refuses a request, it only sends it to a Site Owner instead of creating the
 * village automatically. Two real places can share a name, so a person decides those.
 */

/** 'The Village of St. Mary's' and 'saint-marys' both become 'stmarys'. */
export function nameKey(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(the|village|parish|of)\b/g, ' ')
    .replace(/\bsaint\b/g, 'st')
    .replace(/ /g, '');
}

/** Edit distance, stopping early once it passes `limit`. */
function distance(a, b, limit) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    if (Math.min(...next) > limit) return limit + 1;
    row = next;
  }
  return row[b.length];
}

/** Same name, one name inside the other, or a spelling one or two letters apart. */
export function similarNames(a, b) {
  const x = nameKey(a);
  const y = nameKey(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  if (short.length >= 5 && long.includes(short)) return true;
  const limit = short.length >= 8 ? 2 : short.length >= 5 ? 1 : 0;
  return limit > 0 && distance(x, y, limit) <= limit;
}

/**
 * First existing village whose name or address looks like the requested one, else null.
 * With a county, only villages in that county or with no county yet are compared, since the
 * same name in another county is a different place.
 */
export function similarVillage(villages, name, slug, county = '') {
  return villages.find(v => (!county || !v.county || v.county === county) &&
    [name, slug].some(mine => mine &&
      [v.name, v.place || v.slug].some(theirs => similarNames(mine, theirs)))) || null;
}
