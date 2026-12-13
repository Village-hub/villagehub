/**
 * Shared input-validation helpers (Phase 7 security hardening).
 *
 * Portable pure functions only — no CF-specific APIs, no dependencies (EXIT_PLAN.md rules 1–2),
 * so they behave identically under wrangler dev, Miniflare, or any Node host. This file is the
 * first extract of the "unify shared helpers" backlog item; further validators (EMAIL_RE, SLUG_RE)
 * can join here as that work lands.
 */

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