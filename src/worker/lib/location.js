/**
 * Find your village: postcode districts, village centre points and a rough visitor location.
 *
 * Everything here is a pure function except approximateLocation(), which is the only place
 * that reads Cloudflare's request.cf. Other hosts return null there and the directory keeps
 * its alphabetical order (EXIT_PLAN.md rules 1 and 7).
 */
import { escapeHtml as esc } from './html.js';
import { countyOptions } from './counties.js';

const DISTRICT = /^[A-Z]{1,2}[0-9][A-Z0-9]?$/;
const MAX_DISTRICTS = 8;

/** 'sk17 8nu', 'SK178NU' or 'sk17' → 'SK17'. Anything else → ''. Only the district is ever used. */
export function postcodeDistrict(text) {
  const compact = String(text ?? '').toUpperCase().replace(/\s+/g, '');
  const full = compact.match(/^([A-Z]{1,2}[0-9][A-Z0-9]?)[0-9][A-Z]{2}$/);
  if (full) return full[1];
  return DISTRICT.test(compact) ? compact : '';
}

/** Owner input → normalised 'SK17,DE45' (or '' when blank), or an error message. */
export function parseDistricts(text) {
  const parts = String(text ?? '').toUpperCase().split(/[\s,;]+/).filter(Boolean);
  const districts = [...new Set(parts)];
  if (districts.length > MAX_DISTRICTS || !districts.every(d => DISTRICT.test(d))) {
    return { error: `Enter up to ${MAX_DISTRICTS} postcode districts such as SK17, without the second half of the postcode.` };
  }
  return { districts: districts.join(',') };
}

/** Both blank clears the point. Otherwise both must be numbers inside the British Isles. */
export function parseCoordinates(latitudeText, longitudeText) {
  const lat = String(latitudeText ?? '').trim();
  const lon = String(longitudeText ?? '').trim();
  if (!lat && !lon) return { latitude: null, longitude: null };
  const number = /^-?\d{1,2}(\.\d{1,6})?$/;
  const latitude = Number(lat);
  const longitude = Number(lon);
  if (!number.test(lat) || !number.test(lon) ||
      latitude < 49 || latitude > 61 || longitude < -11 || longitude > 2.5) {
    return { error: 'Enter both latitude and longitude as decimal numbers for a place in the UK, for example 53.28 and -1.77.' };
  }
  // Three decimal places is about 100 metres, which is plenty for a village centre.
  return { latitude: Math.round(latitude * 1000) / 1000, longitude: Math.round(longitude * 1000) / 1000 };
}

/**
 * Rough visitor location from the hosting platform, or null. It comes from the internet
 * provider's network, so it is often a nearby town or city. Use it for ordering only and
 * never store it.
 */
export function approximateLocation(request) {
  const cf = request?.cf;
  if (!cf || cf.latitude == null || cf.longitude == null) return null;
  const latitude = Number(cf.latitude);
  const longitude = Number(cf.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}

/** Great-circle distance in kilometres. */
export function distanceKm(a, b) {
  const rad = degrees => degrees * Math.PI / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const hasPoint = v => Number.isFinite(v.latitude) && Number.isFinite(v.longitude);

/**
 * Villages with a centre point come first, nearest to the origin first. The rest keep their
 * incoming order. Returns the input unchanged when the order cannot differ.
 */
export function nearestFirst(villages, origin) {
  const located = villages.filter(hasPoint);
  if (!origin || !located.length || villages.length < 2) return villages;
  const ranked = located
    .map((village, index) => ({ village, index, km: distanceKm(origin, village) }))
    .sort((a, b) => a.km - b.km || a.index - b.index)
    .map(entry => entry.village);
  return [...ranked, ...villages.filter(v => !hasPoint(v))];
}

/** True when nearestFirst() changed the order, so the page can explain why. */
export function reordered(before, after) {
  return before.some((village, index) => village !== after[index]);
}

/** Location form shared by Village admin and the Site Owner registry. */
export function villageLocationForm(v, section, canEditCounty) {
  const id = esc(String(v.slug));
  const point = value => (value === null || value === undefined ? '' : esc(String(value)));
  return `<details class="profile" id="location-${id}"><summary>${canEditCounty ? 'County, postcode and location' : 'Postcode and location'}</summary>
    <form method="post" action="/api/manage/villages/${encodeURIComponent(v.slug)}/location">
      <input type="hidden" name="section" value="${section}">
      <p>Help people find ${esc(v.name)} by postcode.</p>
      ${canEditCounty ? `<label for="county-${id}">County</label>
      <select id="county-${id}" name="county">${countyOptions(v.county)}</select>
      <p class="muted">Changing the county changes the village web address. Old county links will stop working.</p>` : '<p class="muted">Only a Site Owner can change the county.</p>'}
      <label for="districts-${id}">Postcode districts</label>
      <input id="districts-${id}" name="postcode_districts" maxlength="80" autocomplete="off" value="${esc(String(v.postcode_districts || ''))}" placeholder="SK17">
      <p class="muted">The first half of the postcodes the village covers, separated by commas.</p>
      <div class="slots">
        <label>Latitude<input name="latitude" inputmode="decimal" maxlength="10" autocomplete="off" value="${point(v.latitude)}" placeholder="53.28"></label>
        <label>Longitude<input name="longitude" inputmode="decimal" maxlength="10" autocomplete="off" value="${point(v.longitude)}" placeholder="-1.77"></label>
      </div>
      <p class="muted">Optional village centre. It is only used to list nearer villages first and is never shown.</p>
      <button type="submit">Save location</button>
    </form></details>`;
}
