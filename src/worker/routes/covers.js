import { getSessionEmail } from '../lib/auth.js';
import { hitRateLimit } from '../lib/rate-limit.js';
import { coverRecord, beginCover, changeCover } from '../lib/db.js';
import { isListingOwner, isSiteOwner, isVillageOwner } from '../lib/roles.js';
import { GOVERNANCE_ACTIONS, recordGovernanceEvent } from '../lib/governance.js';
import { readImage, validCover } from '../lib/cover-image.js';
import { saveCover, readCover, discardCover } from '../lib/storage.js';
import { escapeHtml } from '../lib/html.js';
import { uatHost } from '../lib/uat.js';
import { slugFromHostname } from '../lib/village.js';

const problem = (status, message) => new Response(message, { status });
const unavailable = () => problem(404, 'Cover unavailable.');

async function canRemoveCover(env, email, villageId) {
  return email && (await isVillageOwner(env, email, villageId) || await isSiteOwner(env, email));
}

export async function handleCover(request, env, slug, id) {
  const url = new URL(request.url);
  const matchingHost = env.DEPLOYMENT_ENV === 'production'
    ? slugFromHostname(url.hostname, env) === slug
    : url.hostname === uatHost;
  if (!matchingHost || !env.COVERS || !env.decodeCover || !Number.isSafeInteger(id)) return unavailable();
  const listing = await coverRecord(env, id, slug);
  if (!listing) return unavailable();
  const previous = listing.cover_key;
  if (request.method === 'GET') {
    if (!previous || url.searchParams.get('v') !== previous) return unavailable();
    const tag = '"' + previous + '"';
    const headers = { 'Content-Type': 'image/webp', ETag: tag, 'Cache-Control': 'private, no-cache' };
    if (request.headers.get('if-none-match') === tag) return new Response(null, { status: 304, headers });
    const body = await readCover(env, previous);
    return body ? new Response(body, { headers }) : unavailable();
  }
  if (!['POST', 'DELETE'].includes(request.method)) return problem(405, 'Unsupported method.');
  if (request.headers.get('origin') !== url.origin) return problem(403, 'Use the listing page.');
  const email = await getSessionEmail(request, env);
  const remove = request.method === 'DELETE';
  if (!email || (!await isListingOwner(env, email, id) &&
      !(remove && await canRemoveCover(env, email, listing.village_id)))) {
    return problem(403, 'You cannot change this cover.');
  }
  if (remove && !previous) return unavailable();
  const conflict = () => problem(409, 'The listing changed. Reload and try again.');
  if (request.headers.get('x-cover-version') !== (previous || 'none')) return conflict();
  let key = null, alt = null;
  if (!remove) {
    try {
      alt = decodeURIComponent(request.headers.get('x-cover-alt') || '').trim();
    } catch { return problem(400, 'Invalid description.'); }
    if (!alt || alt.length > 200 || /[\x00-\x1f]/.test(alt) || request.headers.get('x-cover-rights') !== 'yes') {
      return problem(400, 'Describe the picture and confirm permission to publish.');
    }
    if (!await beginCover(env, id, slug, email)) return problem(429, 'Wait ten seconds before trying again.');
    if (!(await hitRateLimit(env, 'cover:' + slug, 60)).allowed ||
        !(await hitRateLimit(env, 'cover-global', 200, 'day')).allowed) {
      return problem(429, 'Upload limit reached. Please try later.');
    }
    const bytes = await readImage(request);
    if (!await validCover(bytes, env.decodeCover)) return problem(400, 'Choose a valid 16:9 photo up to 250 KB.');
    key = await saveCover(env, bytes);
    if (!key) return problem(503, 'Photo storage is temporarily unavailable.');
  }
  if (!await changeCover(env, id, slug, email, previous, key, alt)) {
    await discardCover(env, key);
    return conflict();
  }
  await discardCover(env, previous);
  if (remove) await recordGovernanceEvent(env, email, GOVERNANCE_ACTIONS.coverRemoved,
    { targetType: 'listing', targetId: id, villageSlug: slug });
  return new Response(null, { status: 204 });
}

export async function listingCover(env, village, id, email, { ownsPage, editing = false }) {
  const production = env.DEPLOYMENT_ENV === 'production';
  if (!env.COVERS || !env.decodeCover || (!production && !env.previewSlug)) return '';
  const record = await coverRecord(env, id, village.slug);
  if (!record) return '';
  const api = '/api/covers/' + village.slug + '/' + id;
  const key = record.cover_key;
  const image = key ? `<img src="${api}?v=${encodeURIComponent(key)}" alt="${escapeHtml(record.cover_alt)}"
    width="640" height="360" style="width:100%;height:auto;border-radius:10px">` : '';
  const owner = editing && ownsPage;
  if (!owner && (ownsPage || !key || !await canRemoveCover(env, email, record.village_id))) return image;
  return image + `<details ${owner ? 'open ' : ''}id="cover" data-api="${api}" data-version="${key || 'none'}">
    <summary>${owner ? (key ? 'Change cover photo' : 'Add cover photo') : 'Moderate cover photo'}</summary>
    <p>${production ? 'Use a photo you have permission to publish.' : 'UAT only · Use a test image you have permission to publish.'} The crop (up to 640 × 360) and description are public until replaced or removed.</p>
    ${key ? '<button type="button" id="delete-cover" class="reject">Remove published cover</button>' : ''}
    ${owner ? `<p><label>Choose a JPEG, PNG or WebP up to 8 MB
      <input type="file" accept="image/jpeg,image/png,image/webp" style="max-width:100%"></label></p>
      <section hidden>
        <canvas tabindex="0" aria-label="Cover crop" aria-describedby="crop-help" style="width:100%;touch-action:none;cursor:grab"></canvas>
        <label>Zoom <input type="range" min="1" max="3" step=".01" value="1"><output>100%</output></label>
        <p id="crop-help">Drag the photo or use the arrow keys on the picture to position it.</p>
        <button type="button" id="reset">Reset crop</button> <button type="button" id="remove">Cancel</button>
        <a hidden download="cover.webp">Download preview</a>
        <form>
          <label>Describe the image for visitors using screen readers
            <input type="text" required maxlength="200" style="width:100%;padding:.6rem;box-sizing:border-box"></label>
          <p><label><input type="checkbox" required> I have permission to publish this image.</label></p>
          <button id="publish-cover" disabled>${key ? 'Replace cover' : 'Publish cover'}</button>
        </form>
      </section>` : ''}
    <p role="status"></p><noscript>Enable JavaScript to edit cover photos.</noscript>
  </details><script type="module" src="/cover-preview/editor.mjs"></script>`;
}
