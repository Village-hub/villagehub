/**
 * Public new-village request form (Phase 6 — onboarding & growth).
 *
 * GET  /request-village      — the public form. No sign-in required: the approval matrix in
 *                              project.md says "Anyone (public form)". Signed-in visitors get
 *                              their session email prefilled, and the server treats a valid
 *                              session as authoritative for the contact address (anti-spoofing).
 * POST /api/village-requests — creates a village_requests row → Site Owner approval queue.
 *
 * Spam control v1 (portable D1 counter queries, no CF-specific rules — EXIT_PLAN.md rule 2):
 * one pending request per contact email + a 60-second per-email cooldown mirroring the
 * magic-link rate limit in routes/auth.js. Honeypot / proper app-level rate limiting is
 * Phase 7 work (project.md "Security review").
 */
import { getFirst, run } from '../lib/db.js';
import { getSessionEmail } from '../lib/auth.js';
import { layout, escapeHtml, formProblem } from '../lib/html.js';
import { EMAIL_RE, isVillageSlug } from '../lib/validate.js';


/** Derive a subdomain label from a free-text village name ('Smoky Vale' → 'smoky-vale'). */
export function slugifyName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 63)
    .replace(/^-+|-+$/g, ''); // re-strip after truncation: a cut at position 63 can leave a trailing hyphen that SLUG_RE would reject
}

/**
 * Validate + insert a village request. Shared by the public POST endpoint and the /manage
 * onboarding card's "I'd like to start a village" form (routes/admin.js), so both paths get
 * identical validation and spam control. Returns { ok: true } or { error: message }.
 */
export async function createVillageRequest(env, { slug = '', name = '', contactEmail = '', note = '' }) {
  const email = String(contactEmail).trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return { error: 'Please enter a valid email address.' };

  // Suggested subdomain label: use the provided one, else derive it from the village name.
  let label = String(slug).trim().toLowerCase();
  if (!label) label = slugifyName(name);
  if (!label) return { error: 'Please enter a village name, or suggest a subdomain.' };
  if (!isVillageSlug(label)) {
    return { error: 'The suggested subdomain is not valid — use lowercase letters, numbers and hyphens (e.g. my-village).' };
  }

  // An existing village already owns this label (mirrors the approve-side guard in routes/admin.js).
  const existing = await getFirst(env, `SELECT id FROM villages WHERE slug = ?`, [label]);
  if (existing) return { error: `A village with the subdomain "${label}" already exists.` };

  // One pending request per contact email; also blocks a duplicate label in flight.
  const pending = await getFirst(
    env,
    `SELECT id FROM village_requests WHERE status = 'pending' AND (contact_email = ? OR requested_slug = ?)`,
    [email, label],
  );
  if (pending) return { error: 'A request from this email (or for this subdomain) is already waiting for review.' };

  // 60-second per-email cooldown — same portable D1 counter pattern as /api/auth/request-link.
  const recent = await getFirst(
    env,
    `SELECT COUNT(*) AS n FROM village_requests WHERE contact_email = ? AND created_at > datetime('now', '-60 seconds')`,
    [email],
  );
  if ((recent?.n ?? 0) > 0) return { error: 'Please wait a minute before submitting another request.' };

  // Race-safe insert — same single-statement pattern as grantVillageOwner: the
  // pending-dedupe guard lives inside the statement (D1 serialises writes), so two concurrent
  // submissions from one email can't both land; the loser sees changes = 0 and gets the dedupe error.
  const res = await run(
    env,
    `INSERT INTO village_requests (requested_slug, requested_name, contact_email, note)
     SELECT ?, ?, ?, ?
      WHERE NOT EXISTS (
        SELECT 1 FROM village_requests
        WHERE status = 'pending' AND (contact_email = ? OR requested_slug = ?)
      )`,
    [label, String(name).trim().slice(0, 200), email, String(note).trim().slice(0, 1000), email, label],
  );
  if (!(res?.meta?.changes ?? res?.changes ?? 0)) {
    return { error: 'A request from this email (or for this subdomain) is already waiting for review.' };
  }
  return { ok: true };
}

/** GET /request-village — the public form (+ ?sent=1 / ?err= banners, POST-redirect-GET). */
export async function handleVillageRequestPage(request, env) {
  if (request.method !== 'GET') return methodNotAllowed('GET');
  const url = new URL(request.url);
  const email = await getSessionEmail(request, env);
  const sent = url.searchParams.has('sent');
  const err = url.searchParams.get('err');

  return villageRequestForm(email, sent, err);
}

function villageRequestForm(email, sent, err, form) {
  const value = (name, max) => escapeHtml(String(form?.get(name) || '').slice(0, max));
  const textInput = 'width:100%;padding:.6rem .75rem;border:1px solid #c9c2b0;border-radius:8px;font-size:1rem;background:#fff';
  const emailField = email
    ? `<label for="email">Your email</label>
       <input id="email" name="email" type="email" value="${escapeHtml(email)}" readonly autocomplete="email">
       <p class="muted">Using your signed-in address — a Site Owner will contact you there.</p>`
    : `<label for="email">Your email *</label>
       <input id="email" name="email" type="email" required autocomplete="email" value="${value('email',254)}" placeholder="you@example.org">`;

  const body = `
    <h1>Request a village</h1>
    ${sent ? '<div class="banner ok">Thanks — your request is in the queue. A Site Owner reviews new villages and will contact you at the email above.</div>' : ''}
    ${err ? formProblem(err, err.includes('email') ? 'email' : 'slug') : ''}
    <div class="card">
      <form method="post" action="/api/village-requests">
        <input type="hidden" name="retry" value="inline">
        <label for="name">Village name *</label>
        <input id="name" name="name" type="text" required maxlength="200" autocomplete="off" value="${value('name',200)}" placeholder="e.g. Smoky Vale" style="${textInput}">
        <label for="slug">Village web address (optional)</label>
        <p id="slug-help">Leave this blank to use your village name. For example, Smoky Vale becomes <strong>smoky-vale.villagehub.uk</strong>.</p>
        <input id="slug" name="slug" type="text" maxlength="63" autocomplete="off" value="${value('slug',63)}" aria-describedby="slug-help" placeholder="smoky-vale" style="${textInput}">
        ${emailField}
        <label for="note">Anything else we should know?</label>
        <textarea id="note" name="note" rows="3" maxlength="1000" style="width:100%;padding:.6rem .75rem;border:1px solid #c9c2b0;border-radius:8px;font-size:1rem;font-family:inherit">${value('note',1000)}</textarea>
        <button type="submit">Request this village</button>
      </form>
      <p class="muted">New villages are approved by a Site Owner before their subdomain goes live. No account needed to ask — but signing in makes follow-up easier.</p>
    </div>
    <p><a href="/">← Village Hub home</a>${email ? ' · <a href="/manage">Manage</a>' : ''}</p>`;
  return new Response(layout({ title: 'Request a village', body }), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

/** POST /api/village-requests — create the request row, then redirect back (POST-redirect-GET). */
export async function handleVillageRequestCreate(request, env) {
  if (request.method !== 'POST') return methodNotAllowed('POST');
  let form;
  try {
    form = await request.formData();
  } catch {
    return redirect(`/request-village?err=${encodeURIComponent('Could not read the submitted form.')}`);
  }

  // A valid session is authoritative for the contact address (anti-spoofing); anonymous posts must supply it.
  const sessionEmail = await getSessionEmail(request, env);
  const result = await createVillageRequest(env, {
    slug: String(form.get('slug') || ''),
    name: String(form.get('name') || ''),
    contactEmail: sessionEmail || String(form.get('email') || ''),
    note: String(form.get('note') || ''),
  });

  if (!result.ok && form.get('retry') === 'inline') return villageRequestForm(sessionEmail, false, result.error, form);
  if (!result.ok) return redirect(`/request-village?err=${encodeURIComponent(result.error)}`);
  return redirect('/request-village?sent=1');
}

function redirect(location) {
  return new Response(null, { status: 302, headers: { Location: location } });
}

function methodNotAllowed(allow) {
  return new Response('Method not allowed', { status: 405, headers: { Allow: allow } });
}
