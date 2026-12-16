/**
 * Shared input-validation helpers (Phase 7 security hardening).
 *
 * Portable pure functions only, shared across request, approval and rendering paths.
 */
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function isVillageSlug(label) {
  return label !== 'www' && label.length <= 63 && SLUG_RE.test(label);
}

/**
 * True only for absolute http(s) URLs — blocks javascript:, data:, vbscript: and other
 * script-bearing schemes that HTML escaping alone cannot neutralise inside <a href>.
 *
 * The public /submit form accepts a free-text "website link" (routes/village.js), so this is the
 * server-side gate at the write point; render-time callers re-check stored rows as defence in
 * depth. Relative URLs are rejected too: listing links must be absolute by design (the form's
 * placeholder is https://…).
 */
export function isHttpUrl(value) {
  const s = String(value ?? '').trim();
  if (!s || s.length > 500) return false; // same cap the /submit handler applies to listings.url
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false; // not an absolute URL → reject
  }
}

/** Restrict Instagram links to HTTPS profiles on the main site. */
export function isInstagramUrl(value) {
  if (!isHttpUrl(value)) return false;
  const url = new URL(value);
  return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
    ['instagram.com', 'www.instagram.com'].includes(url.hostname) &&
    /^\/[a-z0-9_.]{1,30}\/?$/i.test(url.pathname);
}

/** Facebook and fb.com also support mobile subdomains. */
export function isFacebookUrl(value) {
  if (!isHttpUrl(value)) return false;
  try {
    const host = new URL(String(value).trim()).hostname.toLowerCase();
    return (
      host === 'facebook.com' || host.endsWith('.facebook.com') ||
      host === 'fb.com' || host.endsWith('.fb.com')
    );
  } catch {
    return false; // unreachable once isHttpUrl passed, but keeps the function total
  }
}
