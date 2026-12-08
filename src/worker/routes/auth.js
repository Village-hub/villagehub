/**
 * Magic-link auth routes (Phase 3).
 *
 * POST /api/auth/request-link — create + email a single-use sign-in link.
 *   Accepts JSON or form-encoded bodies so the login page works without JS.
 * GET  /api/auth/verify?token=… — consume token, set session cookie, redirect to /manage.
 * POST /api/auth/logout — clear session cookie (form posts from /manage).
 */
import { getFirst } from '../lib/db.js';
import {
  createMagicLinkToken,
  consumeMagicLinkToken,
  createSession,
  sessionCookie,
  clearedSessionCookie,
  upsertUser,
  SESSION_COOKIE,
  MAGIC_LINK_TTL_MINUTES,
} from '../lib/auth.js';
import { ensureSiteOwner } from '../lib/roles.js';
import { cookieDomainFor } from '../lib/village.js';
import { sendMail } from '../lib/mail.js';
import { layout, escapeHtml } from '../lib/html.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COOLDOWN_SECONDS = 60; // app-level rate limiting — EXIT_PLAN.md rule 2 (portable, no CF rules)

export async function handleRequestLink(request, env) {
  let email = '';
  const contentType = request.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      email = (await request.json())?.email ?? '';
    } catch {
      /* malformed JSON body — treated as empty below */
    }
  } else {
    try {
      email = String((await request.formData()).get('email') ?? '');
    } catch {
      /* non-form POST — treated as empty below */
    }
  }
  email = String(email).trim().toLowerCase();

  if (!EMAIL_RE.test(email)) return errorResponse(request, 400, 'Please enter a valid email address.');

  // One link per minute per email (D1 counter query — portable rate limiting).
  const recent = await getFirst(
    env,
    `SELECT COUNT(*) AS n FROM magic_links WHERE email = ? AND created_at > datetime('now', '-60 seconds')`,
    [email],
  );
  if ((recent?.n ?? 0) > 0) return errorResponse(request, 429, 'Please wait a minute before requesting another link.');

  const token = await createMagicLinkToken(env, email);
  const origin = new URL(request.url).origin;
  const link = `${origin}/api/auth/verify?token=${encodeURIComponent(token)}`;
  await sendMail(env, {
    to: email,
    subject: 'Your Village Hub sign-in link',
    text: `Welcome to Village Hub!\n\nSign in — no password needed:\n${link}\n\nThis link works once and expires after ${MAGIC_LINK_TTL_MINUTES} minutes.\n\n— The Village Hub team`,
  });

  if (contentType.includes('application/json')) return Response.json({ ok: true });
  return new Response(null, { status: 302, headers: { Location: '/manage?sent=1' } });
}

export async function handleVerify(request, env) {
  const url = new URL(request.url);
  const token = url.searchParams.get('token') || '';
  const email = token ? await consumeMagicLinkToken(env, token) : null;
  if (!email) {
    return errorResponse(request, 400, 'That sign-in link is invalid or has expired. Please request a new one.');
  }
  // Phase 4 identity wiring: every verified signer gets a users row (membership joins go through it).
  await upsertUser(env, email);
  // Phase 5 roles bootstrap: SITE_OWNER_EMAILS allowlist flips is_site_owner at sign-in
  // (Decision Log 2026-12-08 — portable env var, survives DB resets, no chicken-and-egg seeding).
  await ensureSiteOwner(env, email);
  const { value, maxAgeSeconds } = await createSession(env, email);
  const secure = url.protocol === 'https:'; // local dev over http:// gets a non-Secure cookie so it sticks
  // Domain-scoped cookie on the main domain + subdomains → one sign-in works everywhere (pure string logic).
  const domain = cookieDomainFor(url.hostname, env);
  return new Response(null, {
    status: 302,
    headers: { Location: '/manage', 'Set-Cookie': sessionCookie(SESSION_COOKIE, value, { maxAgeSeconds, secure, domain }) },
  });
}

export async function handleLogout(request, env) {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } });
  const url = new URL(request.url);
  const secure = url.protocol === 'https:';
  const domain = cookieDomainFor(url.hostname, env); // must match the setting cookie or clearing silently fails
  return new Response(null, {
    status: 302,
    headers: { Location: '/', 'Set-Cookie': clearedSessionCookie(SESSION_COOKIE, secure, domain) },
  });
}

function errorResponse(request, status, message) {
  const wantsJson =
    (request.headers.get('content-type') || '').includes('application/json') ||
    (request.headers.get('accept') || '').includes('application/json');
  if (wantsJson) return Response.json({ error: message }, { status });
  return new Response(
    layout({
      title: 'Sign-in problem',
      body: `<h1>Couldn't sign you in</h1><div class="banner err">${escapeHtml(message)}</div><p><a href="/manage">Back to sign in</a></p>`,
    }),
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  );
}