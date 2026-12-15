/**
 * Email sending seam — EXIT_PLAN.md rule 6. Provider-agnostic interface:
 *   sendMail(env, { to, subject, text })
 *
 * Provider selection (first match wins):
 *   BREVO_API_KEY set  → Brevo transactional API v3 — production provider, once villagehub.uk exists.
 *                        Brevo sender verification requires DNS control of the sender's domain, so a
 *                        free @proton.me address can't be verified; don't set this key until the domain
 *                        lands (docs/DEPLOYMENT.md).
 *   RESEND_API_KEY set → Resend — kept as a fallback option; same env-driven switch.
 *   neither             → console provider: magic links print in the wrangler logs as [mail:dev]
 *                        blocks, which is what the smoke suites read tokens back out of. Keep local
 *                        dev on this mode (a Brevo key would send real email and starve the suites).
 *
 * UAT display mode bypasses all of the above: when DISPLAY_MAGIC_LINKS is set, routes/auth.js renders
 * the magic link on the page instead of calling sendMail (workers.dev has no verifiable sender until
 * the domain exists). consoleMail is exported so that mode can still log [mail:dev] for wrangler tail.
 *
 * MAIL_FROM ("Name <address>" or a bare address) sets the From identity for both API providers;
 * Brevo defaults to Village Hub <villagehub@proton.me> when unset. Swapping email providers is a
 * change to this file only; nothing else in the app knows about it.
 */

/** PR-2: provider fetch timeout — a hung Brevo/Resend call must not pin the Worker request. */
const MAIL_TIMEOUT_MS = 10000;

export async function sendMail(env, message) {
  if (env.BREVO_API_KEY) return sendViaBrevo(env, message);
  if (env.RESEND_API_KEY) return sendViaResend(env, message);
  return consoleMail(message);
}

async function sendViaBrevo(env, { to, subject, text }) {
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    signal: AbortSignal.timeout(MAIL_TIMEOUT_MS),
    method: 'POST',
    headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      sender: parseSender(env.MAIL_FROM) || { name: 'Village Hub', email: 'villagehub@proton.me' },
      to: [{ email: to }],
      subject,
      textContent: text,
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Brevo API error ${res.status}: ${detail}`);
  }
}

/** "Name <address>" → { name, email }; a bare address keeps the default display name. */
function parseSender(mailFrom) {
  if (!mailFrom) return null;
  const match = String(mailFrom).trim().match(/^(.*?)\s*<([^>]+)>$/);
  if (match) return { name: match[1].trim() || 'Village Hub', email: match[2].trim() };
  return { name: 'Village Hub', email: String(mailFrom).trim() };
}

async function sendViaResend(env, { to, subject, text }) {
  const res = await fetch('https://api.resend.com/emails', {
    signal: AbortSignal.timeout(MAIL_TIMEOUT_MS),
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.MAIL_FROM || 'Village Hub <onboarding@resend.dev>',
      to: [to],
      subject,
      text,
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Resend API error ${res.status}: ${detail}`);
  }
}

export function consoleMail({ to, subject, text }) {
  console.log(`[mail:dev] To: ${to}\nSubject: ${subject}\n\n${text}\n`);
}