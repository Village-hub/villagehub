/**
 * Magic-link tokens + stateless HMAC session cookies (Phase 3).
 *
 * Uses only Web Crypto (crypto.subtle / crypto.getRandomValues) - no CF-specific
 * APIs, so this module works unchanged on any host providing global Web Crypto
 * (Node >= 18 has it). See EXIT_PLAN.md rules 2 & 4.
 */
import { databaseUnavailable, getFirst, run } from './db.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const SESSION_COOKIE = 'vh_session';
export const MAGIC_LINK_TTL_MINUTES = 15;
const DEFAULT_SESSION_TTL_DAYS = 30;

/* ---------- encoding helpers ---------- */

function toHex(bytes) {
  let hex = '';
  for (const b of bytes) hex += b.toString(16).padStart(2, '0');
  return hex;
}

export function bytesToB64Url(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64UrlToBytes(s) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/* ---------- magic links ---------- */

export async function sha256Hex(text) {
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text))));
}

export function newMagicLinkToken() {
  return bytesToB64Url(crypto.getRandomValues(new Uint8Array(32)));
}

/**
 * Consume a magic-link token - atomically single-use.
 * Returns the email on success, or null if invalid / expired / already used.
 */
export async function consumeMagicLinkToken(env, token) {
  const hash = await sha256Hex(token);
  const res = await run(
    env,
    `UPDATE magic_links SET used_at = datetime('now')
      WHERE token_hash = ? AND used_at IS NULL AND expires_at >= datetime('now')`,
    [hash],
  );
  const changes = res?.meta?.changes ?? res?.changes ?? 0;
  if (!changes) return null;
  const row = await getFirst(env, `SELECT email FROM magic_links WHERE token_hash = ?`, [hash]);
  return row?.email ?? null;
}

/**
 * Check a magic-link token WITHOUT consuming it (issue #13). Used by the GET
 * confirmation interstitial: corporate/webmail link-scanners prefetch GET links and
 * would silently burn single-use tokens before the user ever clicks. Only the POST
 * path calls consumeMagicLinkToken, so a scanner can no longer invalidate a link.
 */
export async function peekMagicLinkToken(env, token) {
  if (!token) return null;
  const hash = await sha256Hex(token);
  const row = await getFirst(
    env,
    `SELECT email FROM magic_links WHERE token_hash = ? AND used_at IS NULL AND expires_at >= datetime('now')`,
    [hash],
  );
  return row?.email ?? null;
}

/* ---------- sessions (stateless HMAC cookies) ---------- */

async function importHmacKey(secret) {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

function requireSecret(env) {
  if (!env.SESSION_SECRET) {
    throw new Error(
      'SESSION_SECRET is not set - add it to .dev.vars locally, or run `wrangler secret put SESSION_SECRET` in production',
    );
  }
  return env.SESSION_SECRET;
}

/**
 * Sign a session value: base64url(JSON{email,uid,exp}).hexHMAC. Returns {value, maxAgeSeconds}.
 * The uid binds the cookie to its users row (fleet review 2026-12-11 - High): verifySession
 * rejects any cookie whose identity has been deleted, so account erasure invalidates sessions
 * immediately instead of leaving a stale session.
 */
export async function createSession(env, email, userId) {
  const ttlDays = Number(env.SESSION_TTL_DAYS || DEFAULT_SESSION_TTL_DAYS);
  const exp = Math.floor(Date.now() / 1000) + ttlDays * 86400;
  const payload = bytesToB64Url(encoder.encode(JSON.stringify({ email, uid: userId ?? null, exp })));
  const key = await importHmacKey(requireSecret(env));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(payload)));
  return { value: `${payload}.${toHex(sig)}`, maxAgeSeconds: ttlDays * 86400 };
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// A private form receipt, valid only in the session that removed the item.
async function undoSignature(env, session, payload) {
  const key = await importHmacKey(requireSecret(env));
  const input = encoder.encode('undo-save:' + session + ':' + payload);
  return toHex(new Uint8Array(await crypto.subtle.sign('HMAC', key, input)));
}

export async function createSaveUndo(env, session, type, id, previous) {
  const payload = bytesToB64Url(encoder.encode(JSON.stringify({
    type, id, previous, expires: Date.now() + 5 * 60_000,
  })));
  return payload + '.' + await undoSignature(env, session, payload);
}

export async function verifySaveUndo(env, session, value) {
  if (!session || typeof value !== 'string') return null;
  const [payload, signature, ...extra] = value.split('.');
  if (!payload || !signature || extra.length ||
      !timingSafeEqual(signature, await undoSignature(env, session, payload))) return null;
  const receipt = JSON.parse(decoder.decode(b64UrlToBytes(payload)));
  return receipt.expires > Date.now() ? receipt : null;
}

// Signature and expiry only. Every caller must check the live user ID in D1.
async function signedIdentity(env, value) {
  try {
    if (!value) return null;
    const dot = value.lastIndexOf('.');
    if (dot < 1 || dot === value.length - 1) return null;
    const payload = value.slice(0, dot);
    const sigHex = value.slice(dot + 1);
    const key = await importHmacKey(requireSecret(env));
    const expected = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(payload)));
    if (!timingSafeEqual(toHex(expected), sigHex)) return null;
    const data = JSON.parse(decoder.decode(b64UrlToBytes(payload)));
    if (typeof data?.email !== 'string' || typeof data?.exp !== 'number') return null;
    if (data.exp * 1000 <= Date.now()) return null;
    const uid = Number(data?.uid);
    if (!Number.isSafeInteger(uid) || uid <= 0) return null;
    return { uid, email: data.email };
  } catch {
    return null;
  }
}

// Cover admission, publication and removal verify the ID and email in the
// ownership query. Never treat these claims alone as a session.
export function coverClaims(request, env) {
  return signedIdentity(env, parseCookies(request.headers.get('cookie') || '')[SESSION_COOKIE]);
}

export async function verifySession(env, value) {
  const identity = await signedIdentity(env, value);
  if (!identity) return null;
  try {
    // AUTOINCREMENT prevents re-registration from reviving deleted sessions.
    const user = await getFirst(env, `SELECT id FROM users WHERE id = ?`, [identity.uid]);
    return user ? identity.email : null;
  } catch (error) {
    if (databaseUnavailable(error)) throw error;
    return null;
  }
}

/* ---------- cookies ---------- */

export function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const name = part.slice(0, idx).trim();
    // PR-2 hardening (PREPROD_PLAN): a malformed %-escape in the cookie header must not throw
    // URIError → unauthenticated 500s on every route that parses cookies. Treat as absent.
    if (name) {
      try {
        out[name] = decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        /* malformed escape - treat this cookie as absent */
      }
    }
  }
  return out;
}

export function sessionCookie(name, value, { maxAgeSeconds, secure, domain }) {
  const parts = [`${name}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSeconds}`];
  if (domain) parts.push(`Domain=${domain}`); // unused since v0.16.0: sessions are host-only
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function clearedSessionCookie(name, secure, domain) {
  const parts = [`${name}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0', 'Expires=Thu, 01 Jan 1970 00:00:00 GMT'];
  if (domain) parts.push(`Domain=${domain}`); // only to clear a pre-v0.16.0 domain-wide cookie
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

/* ---------- identity wiring (Phase 4, Decision Log 2026-12-08 "Option B") ---------- */

/** Ensure a users row exists for this email; returns its id (or null). */
export async function upsertUser(env, email) {
  await run(env, `INSERT OR IGNORE INTO users (email) VALUES (?)`, [email]);
  const row = await getFirst(env, `SELECT id FROM users WHERE email = ?`, [email]);
  return row?.id ?? null;
}

/** A database outage must not look like an expired session. */
export async function getSessionEmail(request, env) {
  const cookies = parseCookies(request.headers.get('cookie') || '');
  return verifySession(env, cookies[SESSION_COOKIE]);
}
