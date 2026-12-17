import { escapeHtml } from './html.js';

// Public sign-in destinations only. The owner sends the draft from their own inbox.
export function invitation(env, listing, claim) {
  if (listing.archived_at || listing.status !== 'published') return '';
  if (claim && listing.owner_user_id) return '';
  const label = claim ? 'Invite someone to claim this listing' : 'Invite a co-owner';
  const path = claim ? '/manage?claim=' + listing.id : '/manage';
  const live = env.DEPLOYMENT_ENV === 'production' && env.DISPLAY_MAGIC_LINKS === undefined;
  const link = live ? 'https://villagehub.uk' + path : path;
  const title = String(listing.title).replace(/[\r\n]+/g, ' ').trim();
  const text = claim
    ? `If you represent ${title}, sign in with your organisation’s email and request ownership on Village Hub.\n\n${link}`
    : `Would you help manage ${title} on Village Hub? Sign in and tell me which email address you used so I can add you as a co-owner. Keep your sign-in link private.\n\n${link}`;
  return `<details class="listing-invite">
    <summary>${label}</summary>
    <p>${claim ? 'The usual ownership checks still apply.' : 'Confirm their identity before using Add owner. Transfer removes the previous primary owner.'}</p>
    <label>Invitation text<textarea readonly rows="6" style="width:100%;box-sizing:border-box">${escapeHtml(text)}</textarea></label>
    ${live ? `<a href="mailto:?subject=Village%20Hub%20invitation&amp;body=${escapeHtml(encodeURIComponent(text))}">Open email draft</a>`
      : '<p>Preview only. Keep test links private.</p>'}
  </details>`;
}
