import { sendMail } from './mail.js';
import { reviewRecipients, reserveReviewAlert, listingRecipients } from './db.js';

const live = env => env.DEPLOYMENT_ENV === 'production' && env.DISPLAY_MAGIC_LINKS === undefined;

// Send separately so recipients cannot see one another. A failed send never rolls back a write.
async function deliver(env, recipients, subject, text) {
  const results = await Promise.allSettled(recipients.map(({ email }) =>
    sendMail(env, { to: email, subject, text })));
  if (results.some(result => result.status === 'rejected')) {
    console.error('mail_delivery_failed');
    return false;
  }
  return true;
}

export async function notifyClosedClaims(env, id, assignment) {
  if (!live(env) || !assignment.closed.length) return true;
  return deliver(env, assignment.closed, 'Village Hub listing claim closed',
    'Your ownership request for listing #' + id + ' has closed because an owner was assigned.' +
    '\n\nIf you think this was a mistake, email contact@villagehub.uk with the listing number.');
}

export async function notifyReviewers(env, village, kind) {
  if (!live(env)) return;
  try {
    if (!(await reserveReviewAlert(env, village.id, kind)).meta.changes) return;
    const recipients = await reviewRecipients(env, village.id);
    const subject = kind === 'claim' ? 'Village Hub ownership claims awaiting review'
      : 'Village Hub listings awaiting review';
    await deliver(env, recipients, subject,
      'Sign in to review the queue for ' + village.slug + ' at https://villagehub.uk/manage?listings=' +
      encodeURIComponent(village.slug) + '\n\nCheck the whole queue. Additional requests this hour may be grouped.');
  } catch {
    console.error('review_notification_failed');
  }
}

export async function notifyListingDecision(env, village, id, approved) {
  if (!live(env)) return true;
  try {
    const recipients = await listingRecipients(env, village.id, id);
    const outcome = approved ? 'approved' : 'declined';
    return await deliver(env, recipients, 'Village Hub listing ' + outcome,
      'Your listing #' + id + ' in ' + village.slug + ' was ' + outcome +
      '.\n\nSign in at https://villagehub.uk/manage to check your listings.');
  } catch {
    console.error('review_notification_failed');
    return false;
  }
}
