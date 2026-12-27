/**
 * Public new-village request form (Phase 6 - onboarding & growth).
 *
 * GET  /request-village      - the public form. No sign-in required: the approval matrix in
 *                              project.md says "Anyone (public form)". Signed-in visitors get
 *                              their session email prefilled, and the server treats a valid
 *                              session as authoritative for the contact address (anti-spoofing).
 * POST /api/village-requests - records a village_requests row. A signed-in requester whose
 *                              village does not look like an existing one gets it created
 *                              straight away as its Village Owner. Everything else (not signed
 *                              in, a similar village exists, a second village within a day)
 *                              waits in the Site Owner approval queue.
 *
 * Spam control v1 (portable D1 counter queries, no CF-specific rules - EXIT_PLAN.md rule 2):
 * one pending request per contact email + a 60-second per-email cooldown mirroring the
 * magic-link rate limit in routes/auth.js. Honeypot / proper app-level rate limiting is
 * Phase 7 work (project.md "Security review").
 */
import { getFirst, run, villageNames, autoVillageToday, pendingVillageRequest, openRequestedVillage } from '../lib/db.js';
import { grantVillageRole } from '../lib/roles.js';
import { GOVERNANCE_ACTIONS as GA, recordGovernanceEvent } from '../lib/governance.js';
import { similarVillage } from '../lib/similar.js';
import { countyBySlug, countyOptions } from '../lib/counties.js';
import { getSessionEmail } from '../lib/auth.js';
import { layout, escapeHtml, formProblem } from '../lib/html.js';
import { EMAIL_RE, isVillageSlug } from '../lib/validate.js';


/** Derive an address label from a free-text village name ('Smoky Vale' → 'smoky-vale'). */
export function slugifyName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 63)
    .replace(/^-+|-+$/g, ''); // re-strip after truncation: a cut at position 63 can leave a trailing hyphen that SLUG_RE would reject
}

const titleCase = text => text.replace(/\b[a-z]/g, c => c.toUpperCase());

/**
 * Create the village for a pending request and make the requester its Village Owner. Shared
 * by automatic creation and Site Owner approval (routes/admin.js). `actor` is the Site Owner's
 * email, or null when the village is created automatically for the requester.
 * Returns { slug, name } or { error }.
 */
export async function openVillage(env, request, actor = null) {
  const slug = String(request.requested_slug || '').trim().toLowerCase();
  if (!isVillageSlug(slug)) return { error: 'Requested web address is not valid.' };
  const name = String(request.requested_name || '').trim() || titleCase(slug.replace(/-/g, ' '));
  const county = countyBySlug(request.requested_county)?.slug || '';
  const village = await openRequestedVillage(env, { ...request, requested_slug: slug, requested_county: county }, name, actor || 'automatic');
  if (!village) return { error: `A village with the slug "${slug}" already exists.` };
  await grantVillageRole(env, request.contact_email, village.id, 'owner');
  // One governed act, one audit line: the owner membership is part of the same event.
  await recordGovernanceEvent(env, actor || request.contact_email, actor ? GA.villageRequestApproved : GA.villageAutoCreated, {
    targetType: 'village_request', targetId: String(request.id), villageSlug: village.slug,
    detail: `created village; ${request.contact_email} is Village Owner`,
  });
  return { slug: village.slug, name };
}

/**
 * Validate + insert a village request. Shared by the public POST endpoint and the /manage
 * onboarding card's "I'd like to start a village" form (routes/admin.js), so both paths get
 * identical validation and spam control. `verified` means the contact email is a signed-in
 * session, which is the only case where a village may be created without review.
 * Returns { error }, or { ok: true } with `created` ({ slug, name }) when the village now
 * exists, or `similar` (an existing village's name) when that is why it waits for review.
 */
export async function createVillageRequest(env, { slug = '', name = '', county = '', contactEmail = '', note = '', verified = false }) {
  const email = String(contactEmail).trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return { field: 'email', error: 'Please enter a valid email address.' };

  // Suggested address label: use the provided one, else derive it from the village name.
  let label = String(slug).trim().toLowerCase();
  if (!label) label = slugifyName(name);
  if (!label) return { field: 'name', error: 'Please enter a village name, or suggest a web address.' };
  if (!isVillageSlug(label)) {
    return { field: 'slug', error: 'The suggested web address is not valid - use lowercase letters, numbers and hyphens (e.g. my-village).' };
  }

  // The county comes from the fixed list (lib/counties.js) and becomes part of the address.
  const where = countyBySlug(county);
  if (!where) return { field: 'county', error: 'Please choose the county your village is in.' };

  // This county already has the label, or a village with no county yet holds it site-wide.
  const existing = await getFirst(env,
    `SELECT county FROM villages WHERE (county = ? AND place = ?) OR (county = '' AND slug = ?)`, [where.slug, label, label]);
  // Two places in one county can share a name. The second adds something nearby to its address.
  if (existing?.county) return { field: 'slug', error: `A village with the web address "${label}" already exists in ${where.name}. If yours is a different place, add somewhere nearby to its web address, for example wootton-woodstock.` };
  if (existing) return { field: 'slug', error: `A village with the web address "${label}" already exists.` };

  // One pending request per contact email; also blocks a duplicate label in flight.
  const pending = await getFirst(
    env,
    `SELECT id FROM village_requests WHERE status = 'pending'
      AND (contact_email = ? OR (requested_slug = ? AND requested_county IN (?, '')))`,
    [email, label, where.slug],
  );
  if (pending) return { error: 'A request from this email (or for this web address) is already waiting for review.' };

  // 60-second per-email cooldown - same portable D1 counter pattern as /api/auth/request-link.
  const recent = await getFirst(
    env,
    `SELECT COUNT(*) AS n FROM village_requests WHERE contact_email = ? AND created_at > datetime('now', '-60 seconds')`,
    [email],
  );
  if ((recent?.n ?? 0) > 0) return { error: 'Please wait a minute before submitting another request.' };

  // Race-safe insert - same single-statement pattern as grantVillageOwner: the
  // pending-dedupe guard lives inside the statement (D1 serialises writes), so two concurrent
  // submissions from one email can't both land; the loser sees changes = 0 and gets the dedupe error.
  const res = await run(
    env,
    `INSERT INTO village_requests (requested_slug, requested_name, contact_email, note, requested_county)
     SELECT ?, ?, ?, ?, ?
      WHERE NOT EXISTS (
        SELECT 1 FROM village_requests
        WHERE status = 'pending' AND (contact_email = ? OR (requested_slug = ? AND requested_county IN (?, '')))
      )`,
    [label, String(name).trim().slice(0, 200), email, String(note).trim().slice(0, 1000), where.slug, email, label, where.slug],
  );
  if (!(res?.meta?.changes ?? res?.changes ?? 0)) {
    return { error: 'A request from this email (or for this web address) is already waiting for review.' };
  }

  // Rough duplicate check within the county. A lookalike is never refused, it just waits for a Site Owner.
  const match = similarVillage(await villageNames(env), String(name).trim(), label, where.slug);
  if (match) return { ok: true, similar: match.name };
  // Only a proven inbox may open a village unreviewed, and only one a day per account.
  if (!verified || await autoVillageToday(env, email)) return { ok: true };

  const request = await pendingVillageRequest(env, email, label, where.slug);
  if (!request) return { ok: true };
  const created = await openVillage(env, request);
  return created.error ? { ok: true } : { ok: true, created };
}

/** GET /request-village - the public form (+ ?sent=1 / ?err= banners, POST-redirect-GET). */
export async function handleVillageRequestPage(request, env) {
  if (request.method !== 'GET') return methodNotAllowed('GET');
  const url = new URL(request.url);
  const email = await getSessionEmail(request, env);
  const sent = url.searchParams.has('sent');
  const err = url.searchParams.get('err');

  return villageRequestForm(email, sent, err, undefined, url.searchParams.get('like'));
}

function villageRequestForm(email, sent, err, form, like, field) {
  const value = (name, max) => escapeHtml(String(form?.get(name) || '').slice(0, max));
  const invalid = key => field === key ? ' aria-invalid="true" aria-describedby="request-error"' : '';
  const correction = key => field === key ? `<p id="request-error" class="banner err">${escapeHtml(err)}</p>` : '';
  const textInput = 'width:100%;padding:.6rem .75rem;border:1px solid #c9c2b0;border-radius:8px;font-size:1rem;background:#fff';
  const emailField = email
    ? `<label for="email">Your email</label>
       ${correction('email')}<input id="email" name="email"${invalid('email')} type="email" value="${escapeHtml(email)}" readonly autocomplete="email">
       <p class="muted">Using your signed-in address - you will be the Village Owner.</p>`
    : `<label for="email">Your email *</label>
       ${correction('email')}<input id="email" name="email"${invalid('email')} type="email" required autocomplete="email" value="${value('email',254)}" placeholder="you@example.org">`;

  const body = `
    <h1>Request a village</h1>
    ${sent ? `<div class="banner ok">${like
      ? `Thanks - a village with a similar name (${escapeHtml(like)}) already exists, so a Site Owner will check your request and contact you via email.`
      : 'Thanks - your request is in the queue. A Site Owner will review it and contact you via email.'}</div>` : ''}
    ${field ? formProblem(err, field) : err ? `<div class="banner err" role="alert" tabindex="-1" autofocus>${escapeHtml(err)}</div>` : ''}
    ${!email && !sent ? '<p><a href="/manage?task=request">Sign in before filling in this form</a> to create a village straight away unless a similar name needs review. You can also request a review without signing in.</p>' : ''}
    <div class="card">
      <form method="post" action="/api/village-requests">
        <input type="hidden" name="retry" value="inline">
        <label for="name">Village name *</label>
        ${correction('name')}<input id="name" name="name"${invalid('name')} type="text" required maxlength="200" autocomplete="off" value="${value('name',200)}" placeholder="e.g. Smoky Vale" style="${textInput}">
        <label for="county">County *</label>
        ${correction('county')}<select id="county" name="county"${invalid('county')} required style="${textInput}">${countyOptions(String(form?.get('county') || ''))}</select>
        <label for="slug">Village web address (optional)</label>
        <p id="slug-help">Leave this blank to use your village name. For example, Smoky Vale in Derbyshire becomes <strong>villagehub.uk/derbyshire/smoky-vale</strong>.</p>
        ${correction('slug')}<input id="slug" name="slug" type="text" maxlength="63" autocomplete="off" value="${value('slug',63)}" ${field === 'slug' ? 'aria-invalid="true" aria-describedby="request-error slug-help"' : 'aria-describedby="slug-help"'} placeholder="smoky-vale" style="${textInput}">
        <output id="address-preview" for="name county slug"></output>
        ${emailField}
        <label for="note">Anything else we should know?</label>
        <textarea id="note" name="note" rows="3" maxlength="1000" style="width:100%;padding:.6rem .75rem;border:1px solid #c9c2b0;border-radius:8px;font-size:1rem;font-family:inherit">${value('note',1000)}</textarea>
        <button type="submit">Request this village</button>
      </form>
      <p class="muted">${email
        ? 'Your village is created straight away unless one with a similar name already exists. Then a Site Owner checks it first.'
        : 'A Site Owner will review your request and contact you by email.'}</p>
    </div>
    <p><a href="/">← Village Hub home</a>${email ? ' · <a href="/manage">Manage</a>' : ''}</p>`;
  return new Response(layout({ title: 'Request a village', body }), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

/** POST /api/village-requests - create the request row, then redirect back (POST-redirect-GET). */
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
    county: String(form.get('county') || ''),
    contactEmail: sessionEmail || String(form.get('email') || ''),
    note: String(form.get('note') || ''),
    verified: Boolean(sessionEmail),
  });

  if (!result.ok && form.get('retry') === 'inline') return villageRequestForm(sessionEmail, false, result.error, form, undefined, result.field);
  if (!result.ok) return redirect(`/request-village?err=${encodeURIComponent(result.error)}`);
  if (result.created) return redirect('/manage?ok=' + encodeURIComponent(createdMessage(result.created)));
  return redirect('/request-village?sent=1' + (result.similar ? '&like=' + encodeURIComponent(result.similar) : ''));
}

/** Banner shown to the requester when their village was created automatically. */
export const createdMessage = v => `${v.name} is now live and you are its Village Owner.`;

function redirect(location) {
  return new Response(null, { status: 302, headers: { Location: location } });
}

function methodNotAllowed(allow) {
  return new Response('Method not allowed', { status: 405, headers: { Allow: allow } });
}
