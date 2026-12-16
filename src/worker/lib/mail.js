/**
 * Email sending seam — EXIT_PLAN.md rule 6. Provider-agnostic interface:
 *   sendMail(env, { to, subject, text }, hostname)
 *
 * Provider selection (first match wins):
 *   Production sends via Brevo. Resend is an alternative for other deployments.
 *   Only loopback development may use console delivery. UAT display mode bypasses mail.
 *
 * MAIL_FROM ("Name <address>" or a bare address) sets the From identity for both API providers;
 * Brevo defaults to Village Hub <villagehub@proton.me> when unset. Swapping email providers is a
 * change to this file only; nothing else in the app knows about it.
 */

/** PR-2: provider fetch timeout — a hung Brevo/Resend call must not pin the Worker request. */
const MAIL_TIMEOUT_MS = 10000;

export async function sendMail(env, message, hostname) {
  if (env.BREVO_API_KEY) return sendViaBrevo(env, message);
  if (env.RESEND_API_KEY) return sendViaResend(env, message);
  if (env.DEPLOYMENT_ENV !== 'production' && (hostname === 'localhost' || hostname === '127.0.0.1' ||
      hostname === '[::1]' || hostname?.endsWith('.localhost'))) return consoleMail(message);
  throw new Error('Mail delivery is not configured');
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
    throw new Error(`Brevo API error ${res.status}`);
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
    throw new Error(`Resend API error ${res.status}`);
  }
}

function consoleMail({ to, subject, text }) {
  console.log(`[mail:dev] To: ${to}\nSubject: ${subject}\n\n${text}\n`);
}