/**
 * Magic-link auth routes (Phase 3; hardened per issue #13).
 *
 * POST /api/auth/request-link — create + deliver a single-use sign-in link (emailed via the mail.js
 *   provider, or rendered on the page when DISPLAY_MAGIC_LINKS is set — UAT display mode).
 *   Accepts JSON or form-encoded bodies so the login page works without JS.
 * GET  /api/auth/verify?token=… — confirmation interstitial only; NEVER consumes the
 *   token (email scanners prefetch GET links and would burn it before the user clicks).
 * POST /api/auth/verify — consume token, set session cookie, return to the same host.
 * POST /api/auth/logout — clear session cookie (form posts from /manage).
 */
import { getFirst } from '../lib/db.js';
import {
  createMagicLinkToken,
  consumeMagicLinkToken,
  peekMagicLinkToken,
  purgeExpiredMagicLinks,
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
import { clientIp, hitRateLimit, linkPerHourIp, linkPerDayGlobal, pruneStaleWindows } from '../lib/rate-limit.js';
import { layout, escapeHtml } from '../lib/html.js';
import { EMAIL_RE } from '../lib/validate.js';

const COOLDOWN_SECONDS = 60; // app-level rate limiting — EXIT_PLAN.md rule 2 (portable, no CF rules)

// Carry only known tasks through email and confirmation, never a supplied URL.
export function loginQuery(url, separator = '?') {
  const id = url.searchParams.get('claim');
  if (/^[1-9][0-9]{0,15}$/.test(id)) return separator + 'claim=' + id;
  const task = url.searchParams.get('task');
  if (/^(?:join|post|events|(?:listing|review|event)-[1-9]\d{0,14})$/.test(task)) return separator + 'task=' + task;
  for (const key of ['home', 'account', 'saved', 'residents', 'contributions']) {
    if (url.searchParams.get(key) === '1') return separator + key + '=1';
  }
  return '';
}

export function loginDestination(url) {
  const query = loginQuery(url);
  if (query === '?home=1') return '/';
  if (!query.startsWith('?task=')) return '/manage' + query;
  const [task, id] = query.slice(6).split('-');
  switch (task) {
    case 'join': return '/#residency';
    case 'post': return '/post';
    case 'events': return '/events/manage';
    case 'review': return '/listings/' + id + '#reviews';
    case 'listing': return '/listings/' + id + '#bookmark';
    case 'event': return '/events/' + id + '#bookmark';
    default: return '/manage';
  }
}

export async function handleRequestLink(request, env) {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } });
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

  // PR-2 abuse hardening (PREPROD_PLAN Decision 4): D1 fixed-window counters — per-IP hourly cap
  // when the client IP is known (behind Cloudflare it always is; locally wrangler dev sends no IP
  // headers, so this stays inert and the smoke suites keep working), plus a site-wide daily cap that
  // protects the Brevo quota once live. Checked before token creation so floods never reach D1 writes.
  const ip = clientIp(request);
  if (ip) {
    const rl = await hitRateLimit(env, `link-ip:${ip}`, linkPerHourIp(env));
    if (!rl.allowed) return errorResponse(request, 429, 'Too many sign-in link requests from this address — please try again later.');
  }
  const globalRl = await hitRateLimit(env, 'link-global', linkPerDayGlobal(env), 'day');
  if (!globalRl.allowed) return errorResponse(request, 429, 'Sign-in links are temporarily paused site-wide — please try again tomorrow.');

  // One link per minute per email (D1 counter query — portable rate limiting).
  const recent = await getFirst(
    env,
    `SELECT COUNT(*) AS n FROM magic_links WHERE email = ? AND created_at > datetime('now', '-60 seconds')`,
    [email],
  );
  if ((recent?.n ?? 0) > 0) return errorResponse(request, 429, 'Please wait a minute before requesting another link.');

  const token = await createMagicLinkToken(env, email);

  // PR-3a opportunistic D1 hygiene (PREPROD_PLAN): piggyback dead-row cleanup on the
  // request-link path — magic_links purge + stale rate-limit window pruning. Both are
  // bounded no-ops at village scale and best-effort inside their modules; this path is
  // already capped (~200 link requests/day site-wide), so no throttle machinery needed.
  await purgeExpiredMagicLinks(env);
  await pruneStaleWindows(env);
  const origin = new URL(request.url).origin + (env.previewPrefix || '');
  const link = `${origin}/api/auth/verify?token=${encodeURIComponent(token)}${loginQuery(new URL(request.url), '&')}`;
  const message = {
    to: email,
    subject: 'Your Village Hub sign-in link',
    text: `Welcome to Village Hub!\n\nSign in — no password needed:\n${link}\n\nThis link works once and expires after ${MAGIC_LINK_TTL_MINUTES} minutes.\n\n— The Village Hub team`,
  };

  // UAT display mode (DISPLAY_MAGIC_LINKS): Brevo can't verify a free @proton.me sender without DNS
  // control of the domain, so during workers.dev UAT the link is rendered on the page instead of being
  // emailed. Keep the link out of remote logs. Never set
  // this flag in production — it lets anyone sign in as any address (docs/DEPLOYMENT.md).
  if (env.DISPLAY_MAGIC_LINKS) {
    if (contentType.includes('application/json')) return Response.json({ ok: true, magicLink: link });
    return renderDisplayLinkPage(link, email);
  }

  // PR-2: a provider failure must not surface as an unhandled 500 — friendly error + structured log.
  // The token row created above is harmless (single-use, expires in MAGIC_LINK_TTL_MINUTES).
  try {
    await sendMail(env, message, new URL(request.url).hostname);
  } catch (err) {
    console.error('mail_delivery_failed');
    return errorResponse(request, 502, "We couldn't send your sign-in email right now — please try again in a moment.");
  }
  if (contentType.includes('application/json')) return Response.json({ ok: true });
  const url = new URL(request.url);
  const hint = email[0] + '…' + email.slice(email.lastIndexOf('@'));
  return new Response(null, { status: 302, headers: {
    Location: '/manage?sent=1' + loginQuery(url, '&'),
    'Set-Cookie': `vh_inbox=${encodeURIComponent(hint)}; Path=/manage; Max-Age=120; HttpOnly; SameSite=Lax${url.protocol === 'https:' ? '; Secure' : ''}`,
    'Cache-Control': 'no-store',
  } });
}

export async function handleVerify(request, env) {
  const url = new URL(request.url);

  // Issue #13 hardening: GET never consumes the token — it renders a confirmation
  // interstitial whose form POSTs back here. Link-scanners that prefetch GET links
  // can no longer burn single-use magic links before the user clicks.
  if (request.method === 'GET') {
    const email = await peekMagicLinkToken(env, url.searchParams.get('token') || '');
    if (!email) return errorResponse(request, 400, 'That sign-in link is invalid or has expired. Please request a new one.');
    return renderConfirmInterstitial(url, email);
  }
  if (request.method !== 'POST') {
    return errorResponse(request, 405, 'Method not allowed.');
  }

  let token = '';
  try {
    const formData = await request.formData();
    token = String(formData.get('token') || '');
  } catch {
    /* non-form POST — treated as empty below */
  }
  if (!token) token = url.searchParams.get('token') || '';

  const email = token ? await consumeMagicLinkToken(env, token) : null;
  if (!email) {
    return errorResponse(request, 400, 'That sign-in link is invalid or has expired. Please request a new one.');
  }
  // Phase 4 identity wiring: every verified signer gets a users row (membership joins go through it).
  const userId = await upsertUser(env, email);
  // Phase 5 roles bootstrap: SITE_OWNER_EMAILS allowlist flips is_site_owner at sign-in
  // (Decision Log 2026-12-08 — portable env var, survives DB resets, no chicken-and-egg seeding).
  await ensureSiteOwner(env, email);
  // Fleet review 2026-12-11 (High): the session embeds userId so verifySession can require a live
  // users row — deleting an account now invalidates its cookies immediately.
  const { value, maxAgeSeconds } = await createSession(env, email, userId);
  const secure = url.protocol === 'https:'; // local dev over http:// gets a non-Secure cookie so it sticks
  // Domain-scoped cookie on the main domain + subdomains → one sign-in works everywhere (pure string logic).
  const domain = cookieDomainFor(url.hostname, env);
  return new Response(null, {
    status: 302,
    headers: { Location: loginDestination(url), 'Set-Cookie': sessionCookie(SESSION_COOKIE, value, { maxAgeSeconds, secure, domain }) },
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

/** Issue #13: GET confirmation page — one deliberate click consumes the token (form POST). */
function renderConfirmInterstitial(url, email) {
  const body = `
    <h1>Confirm sign-in</h1>
    <p>You're about to sign in to Village Hub as <strong>${escapeHtml(email)}</strong>.</p>
    <div class="card">
      <form method="post" action="/api/auth/verify${loginQuery(url)}">
        <input type="hidden" name="token" value="${escapeHtml(url.searchParams.get('token') || '')}">
        <button type="submit">Sign in as ${escapeHtml(email)}</button>
      </form>
      <p>Only continue if this is your email address. On a shared computer, sign out when you finish.</p>
    </div>
    <p><a href="/manage${loginQuery(url)}">Use a different email address</a></p>`;
  return new Response(layout({ title: 'Confirm sign-in', body }), {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

/** UAT display mode (DISPLAY_MAGIC_LINKS): the magic link IS the page — no email involved. */
function renderDisplayLinkPage(link, email) {
  const body = `
    <h1>UAT sign-in link</h1>
    <div class="banner err">Email sending is disabled in this environment (<code>DISPLAY_MAGIC_LINKS</code>). Anyone who can open this page can sign in as any address — UAT only; never enable it in production.</div>
    <div class="card">
      <p>Your single-use sign-in link for <strong>${escapeHtml(email)}</strong>:</p>
      <p><a href="${escapeHtml(link)}"><strong>Sign in as ${escapeHtml(email)}</strong></a></p>
      <p class="muted">Or copy this URL: <code>${escapeHtml(link)}</code></p>
      <p class="muted">It works once and expires after ${MAGIC_LINK_TTL_MINUTES} minutes.</p>
    </div>
    <p><a href="/manage${loginQuery(new URL(link))}">← Back to sign in</a></p>`;
  return new Response(layout({ title: 'UAT sign-in link', body }), {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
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
      body: `<h1>Couldn't sign you in</h1><div class="banner err" role="alert">${escapeHtml(message)}</div><p><a href="/manage${loginQuery(new URL(request.url))}">Request a new sign-in link</a></p>`,
    }),
    // PR-2: session-dependent HTML must never be cached (PREPROD_PLAN).
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
  );
}
