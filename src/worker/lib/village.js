/**
 * Village addresses - pure path logic (v0.16.0 county paths).
 *
 * EXIT_PLAN.md rule 2: no CF-specific APIs here. A village lives at one address on the main
 * host, with no subdomains, wildcard DNS or domain-wide cookies:
 *
 *   /derbyshire/tideswell   the village's address: its county, then its place label
 *   /v/tideswell            by site-wide slug. Redirects to the address above once the village
 *                           has a county, and serves the village directly until then
 *
 * index.js resolves the address, hands the routes the rest of the path and puts the prefix
 * back on links and redirects (lib/navigation.js).
 */

import { isVillageSlug } from './validate.js';
import { countyBySlug } from './counties.js';

export const DEFAULT_VILLAGE_DOMAIN = 'villagehub.uk';

/** The site's main domain; overridable via env for self-hosters. */
export function villageDomain(env) {
  return String(env?.VILLAGE_DOMAIN || DEFAULT_VILLAGE_DOMAIN).toLowerCase();
}

/** A village's path. Pass the village row for its county address, or a slug for /v/<slug>. */
export function villagePath(village) {
  if (typeof village === 'string') return '/v/' + village;
  return village.county ? `/${village.county}/${village.place || village.slug}` : '/v/' + village.slug;
}

/**
 * Absolute address of a village on the main domain, with no trailing slash. Pages rewrite it
 * to a path on the host that served them (lib/navigation.js), so it also works on localhost
 * and the UAT Worker. Emails and feeds keep it as written.
 */
export function villageHref(village, url, env) {
  return `https://${villageDomain(env)}${villagePath(village)}`;
}

/**
 * Split a request path into a village address and the rest. Returns null when the path is
 * not a village address, { county, place } or { slug } to look up, plus the prefix to strip.
 * Counties come from the fixed list, so they can never clash with routes such as /manage.
 */
export function villageAddress(pathname) {
  const [, first, second] = pathname.split('/');
  if (!second || !isVillageSlug(second)) return null;
  if (first === 'v') return { slug: second, prefix: '/v/' + second };
  if (countyBySlug(first)?.slug !== first) return null;
  return { county: first, place: second, prefix: `/${first}/${second}` };
}
