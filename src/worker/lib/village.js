/**
 * Village resolution — pure hostname → slug logic (Phase 4).
 *
 * EXIT_PLAN.md rule 2: no CF-specific APIs here. Everything is plain string
 * handling on the request hostname, so this module behaves identically under
 * wrangler dev, Miniflare, or any Node host.
 *
 * Hostname shapes handled:
 *   tideswell.villagehub.uk  → 'tideswell'   (production village subdomain)
 *   www.villagehub.uk        → null          (reserved; serves the landing page)
 *   villagehub.uk            → null          (apex; serves the landing page)
 *   tideswell.localhost      → 'tideswell'   (local dev — browsers resolve *.localhost)
 *   localhost / 127.0.0.1    → null          (dev landing page)
 *   *.workers.dev            → null          (pre-domain default: landing page)
 */

export const DEFAULT_VILLAGE_DOMAIN = 'villagehub.uk';

/** Labels that must never be treated as village slugs on the main domain. */
const RESERVED_LABELS = new Set(['www']);

/** Domain suffix used for village subdomains; overridable via env for self-hosters. */
export function villageDomain(env) {
  return String(env?.VILLAGE_DOMAIN || DEFAULT_VILLAGE_DOMAIN).toLowerCase();
}

function isSimpleLabel(label) {
  return /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label);
}

/**
 * Extract a candidate village slug from a request hostname, or null when the
 * hostname cannot identify a single-label village subdomain (apex, www,
 * localhost, workers.dev, raw IP, multi-level subdomains).
 */
export function slugFromHostname(hostname, env) {
  const h = String(hostname || '').toLowerCase().replace(/\.$/, '');
  if (!h) return null;

  // Local dev convention: <slug>.localhost (browsers resolve *.localhost to loopback).
  if (h.endsWith('.localhost')) {
    const label = h.slice(0, -'.localhost'.length);
    return isSimpleLabel(label) && !RESERVED_LABELS.has(label) ? label : null;
  }

  // Production: <slug>.villagehub.uk (or whatever VILLAGE_DOMAIN is set to).
  const domain = villageDomain(env);
  if (h.endsWith('.' + domain)) {
    const rest = h.slice(0, -(domain.length + 1));
    if (!rest.includes('.') && !RESERVED_LABELS.has(rest) && isSimpleLabel(rest)) return rest;
  }

  // Apex / www / anything else → not a village host.
  return null;
}

/**
 * Cookie Domain attribute for session cookies: domain-scoped ('.villagehub.uk')
 * on the main domain and its subdomains so one sign-in works everywhere;
 * undefined (host-only) elsewhere — dev .localhost, workers.dev, IPs.
 */
export function cookieDomainFor(hostname, env) {
  const h = String(hostname || '').toLowerCase().replace(/\.$/, '');
  if (!h) return undefined;
  const domain = villageDomain(env);
  if (h === domain || h.endsWith('.' + domain)) return '.' + domain;
  return undefined;
}

/** True when the hostname is a single-label subdomain of the village domain. */
export function isVillageHost(hostname, env) {
  return slugFromHostname(hostname, env) !== null;
}