/* Progressive enhancements. Forms and public links work without JavaScript. */

// Match slugifyName for a suggested address. Only the server can check availability.
for (const preview of document.querySelectorAll('output#address-preview')) {
  const { name, county, slug } = preview.form.elements;
  const update = () => {
    const place = slug.value.trim().toLowerCase() ||
      name.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 63).replace(/^-+|-+$/g, '');
    preview.textContent = !county.value || !place ? '' :
      place !== 'www' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(place)
        ? 'Suggested address: villagehub.uk/' + county.value + '/' + place
        : 'Use letters, numbers and hyphens, or leave the web address blank.';
  };
  preview.form.addEventListener('input', update);
  update();
}

// Read the live fields so a copied day can immediately be copied again.
for (const button of document.querySelectorAll('button[data-copy-hours]')) {
  const day = Number(button.dataset.copyHours);
  const fields = button.form.elements;
  const row = button.closest('fieldset');
  const status = button.nextElementSibling;
  row.addEventListener('input', () => { status.textContent = ''; });
  button.addEventListener('click', () => {
    const keys = ['mode_', 'start_', 'end_', 'second_', 'finish_'];
    const values = keys.map(key => fields[key + (day - 1)].value);
    if (!values.some(Boolean)) {
      status.textContent = 'Enter hours or choose availability for the previous day first.';
      return;
    }
    keys.forEach((key, index) => { fields[key + day].value = values[index]; });
    row.querySelector('details').open = Boolean(values[3] || values[4]);
    status.textContent = 'Hours copied. You can still change them.';
  });
  button.hidden = false;
}

// Close the account menu on a click elsewhere or on Escape. It still opens and closes from
// its own icon without JavaScript.
for (const accountMenu of document.querySelectorAll('details.account-menu')) {
  document.addEventListener('click', (event) => {
    if (accountMenu.open && !accountMenu.contains(event.target)) accountMenu.open = false;
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !accountMenu.open) return;
    accountMenu.open = false;
    accountMenu.querySelector('summary').focus();
  });
}

// Manage panels start open. Remember the ones closed within this tab, unless the link points
// at that panel. Never persist form data or account details.
const sections = document.querySelectorAll('.manage-sections details[id]');
for (const section of sections) {
  const key = 'manage:' + section.id;
  try {
    if (sessionStorage.getItem(key) === 'closed' && location.hash !== '#' + section.id) section.open = false;
  } catch {}
  section.addEventListener('toggle', () => {
    try {
      if (section.open) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, 'closed');
    } catch {}
  });
}

// Share only the public permalink provided by the server. Never copy the current
// location, which may include search terms or private sign-in parameters.
for (const link of document.querySelectorAll('a[data-share]')) {
  const village = link.dataset.share === 'village' &&
    /^\/[a-z0-9-]+\/[a-z0-9-]+\/$/.test(link.pathname) &&
    link.pathname === location.pathname.replace(/\/?$/, '/');
  if (link.origin !== location.origin || link.search || link.hash ||
      (!village && !/\/(listings|events|posts)\/[1-9]\d*$/.test(link.pathname))) continue;
  const url = link.href;
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  const action = (label, run) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', async () => {
      status.textContent = '';
      try {
        await run();
      } catch (error) {
        if (error.name === 'AbortError') return;
        const address = document.createElement('input');
        address.readOnly = true;
        address.value = url;
        address.setAttribute('aria-label', 'Public link to copy');
        address.size = 10;
        status.textContent = 'Copy this address: ';
        status.append(address, link);
        address.focus();
        address.select();
      }
    });
    return button;
  };
  const controls = [];
  if (navigator.share) controls.push(action('Share', () => navigator.share({ url })));
  if (navigator.clipboard?.writeText) controls.push(action('Copy link', async () => {
    await navigator.clipboard.writeText(url);
    status.textContent = 'Link copied';
  }));
  if (controls.length) link.replaceWith(...controls, status);
}
