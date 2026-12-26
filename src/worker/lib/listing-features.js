// Clubs and community groups share a listing type and can offer both sets of activities.
const sections = [
  { title: 'Access and facilities', options: {
    wheelchair: 'Wheelchair access', stepFree: 'Step-free entrance',
    accessibleToilet: 'Accessible toilet', disabledParking: 'Accessible parking',
    parking: 'On-site parking', wifi: 'Wi-Fi', outdoor: 'Outdoor seating',
    babyChanging: 'Baby changing', dogs: 'Dog friendly'
  } },
  { title: 'Business services', kind: 'business', options: {
    cards: 'Card payments', delivery: 'Delivery', collection: 'Click and collect',
    takeaway: 'Takeaway', bookings: 'Online booking', homeVisits: 'Home visits',
    quotes: 'Free quotes', emergency: 'Emergency call-outs'
  } },
  { title: 'Clubs and activities', kind: 'group', options: {
    members: 'New members welcome', beginners: 'Beginners welcome',
    juniors: 'Junior sessions', equipment: 'Equipment provided',
    trial: 'Free trial session', coaching: 'Coaching available'
  } },
  { title: 'Community groups', kind: 'group', options: {
    dropIn: 'Drop-in sessions', free: 'Free to attend', volunteers: 'Volunteers welcome',
    online: 'Online meetings', families: 'Families welcome', transport: 'Transport available'
  } }
];

export const facilities = Object.entries(sections[0].options);

function optionsFor(kind) {
  return sections.filter(section => !section.kind || section.kind === kind)
    .flatMap(section => Object.entries(section.options));
}

export function readFeatures(form, kind) {
  return optionsFor(kind).filter(([key]) => form.get('feature_' + key) === 'yes').map(([key]) => key);
}

export function featureFields(saved, form) {
  const checked = key => form ? form.get('feature_' + key) === 'yes' : saved?.includes(key);
  return `<fieldset class="profile feature-editor"><legend>Features (optional)</legend>
    <p>Tick everything you offer. Only ticked features appear on your page.</p>
    ${sections.map(({ title, kind, options }) => `
      <fieldset class="${kind ? 'features-' + kind : ''}"><legend>${title}</legend>
        <div class="feature-grid">${Object.entries(options).map(([key, label]) =>
          `<label><input type="checkbox" name="feature_${key}" value="yes"${checked(key) ? ' checked' : ''}> ${label}</label>`
        ).join('')}</div>
      </fieldset>`).join('')}
  </fieldset>`;
}

export function publicFeatures(saved, kind) {
  if (!Array.isArray(saved)) return '';
  const items = optionsFor(kind).filter(([key]) => saved.includes(key));
  return items.length ? `<section class="listing-features"><h3>Features</h3>
    <ul class="feature-grid">${items.map(([, label]) => `<li><span aria-hidden="true">✓</span> ${label}</li>`).join('')}</ul>
  </section>` : '';
}
