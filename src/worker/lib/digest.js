import { digestContent, digestTarget, reserveDigest } from './db.js';
import { sendMail } from './mail.js';
import { formatUkDateTime } from './dates.js';
import { villagePath } from './village.js';

export const digestSubject = 'Your weekly Village Hub update';
export const digestAvailable = env => env.DEPLOYMENT_ENV !== 'production' || env.WEEKLY_DIGESTS === '1';

export async function digestText(env, village, origin) {
  const [posts, events] = await digestContent(env, village.village_id);
  if (!posts.length && !events.length) return '';
  const base = origin + villagePath(village);
  const line = text => text.replace(/\s+/g, ' ').trim();
  const rows = [line(village.name) + ' this week', base];
  if (posts.length) rows.push('News from the last seven days', ...posts.map(p =>
    line(p.body) + '\n' + base + '/posts/' + p.id));
  if (events.length) rows.push('Next seven days (UK time)', ...events.map(e =>
    formatUkDateTime(e.starts_at) + ' - ' + line(e.title) + '\n' + base + '/events/' + e.id));
  rows.push('You requested these emails. Sign in and choose Stop weekly emails at ' +
    origin + '/manage?residents=1#residents');
  return rows.join('\n\n');
}

// One reservation per Monday slot. A failed provider call cannot cause a duplicate.
export async function deliverDigest(env, scheduledTime, send = sendMail) {
  if (env.DEPLOYMENT_ENV !== 'production' || !digestAvailable(env) || !env.BREVO_API_KEY ||
      env.DISPLAY_MAGIC_LINKS !== undefined) return;
  const date = new Date(scheduledTime);
  const slot = date.getUTCMinutes() / 5;
  if (date.getUTCDay() !== 1 || date.getUTCHours() !== 8 || !Number.isInteger(slot) || slot > 9) return;
  const target = await digestTarget(env, slot);
  if (!target) return;
  const text = await digestText(env, target, 'https://villagehub.uk');
  if (!text) return;
  const saved = await reserveDigest(env, target, date.toISOString().slice(0, 10));
  if (saved.meta.changes) await send(env, { to: target.email, subject: digestSubject, text }, 'villagehub.uk');
}
