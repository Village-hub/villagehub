/**
 * Email sending seam — EXIT_PLAN.md rule 6. Provider-agnostic interface:
 *   sendMail(env, { to, subject, text })
 *
 * Dev (no RESEND_API_KEY): console provider — magic links print in the wrangler logs.
 * Prod: set RESEND_API_KEY (+ optional MAIL_FROM) as Wrangler secrets. Swapping email
 * providers is a change to this file only; nothing else in the app knows about it.
 */

export async function sendMail(env, message) {
  if (env.RESEND_API_KEY) return sendViaResend(env, message);
  return consoleMail(message);
}

async function sendViaResend(env, { to, subject, text }) {
  const res = await fetch('https://api.resend.com/emails', {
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

function consoleMail({ to, subject, text }) {
  console.log(`[mail:dev] To: ${to}\nSubject: ${subject}\n\n${text}\n`);
}