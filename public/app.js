/* Progressive enhancements. Forms and public links work without JavaScript. */

const recentPrefix = 'vh-recent:';
for (const form of document.querySelectorAll('form[action="/api/auth/logout"]')) {
  form.addEventListener('submit', () => {
    try {
      for (const key of Object.keys(sessionStorage)) {
        if (key.startsWith(recentPrefix)) sessionStorage.removeItem(key);
      }
    } catch { /* Storage is optional. */ }
  });
}

for (const panel of document.querySelectorAll('details[data-recent]')) {
  const { recent, item, prefix } = panel.dataset;
  const key = recentPrefix + recent;
  const toggle = panel.querySelector('[data-switch]');
  const clear = panel.querySelector('[data-clear]');
  const status = panel.querySelector('[role=status]');
  const list = panel.querySelector('ul');
  let generation = 0;
  async function refresh(action) {
    const request = ++generation;
    list.replaceChildren();
    status.textContent = '';
    let paths;
    try {
      if (action === 'switch' && sessionStorage.getItem(key) !== null) sessionStorage.removeItem(key);
      else if (action === 'switch' || action === 'clear') sessionStorage.setItem(key, '');
      const saved = sessionStorage.getItem(key);
      toggle.textContent = saved === null ? 'Turn on' : 'Turn off';
      clear.hidden = saved === null;
      if (saved === null) return;
      paths = saved.split(',').filter(Boolean);
      if (item && (action === 'visit' || action === 'switch')) {
        paths = [item, ...paths.filter(path => path !== item)].slice(0, 5);
        sessionStorage.setItem(key, paths.join(','));
      }
    } catch {
      panel.hidden = true;
      return;
    }
    if (!panel.open) return;
    status.textContent = 'No recent pages in this village.';
    if (!paths.length) return;
    status.textContent = 'Checking public pages...';
    try {
      const response = await fetch(prefix + '/recent', {
        method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer',
        headers: { 'X-Recent': paths.join(',') },
      });
      if (!response.ok) throw new Error();
      const pages = await response.json();
      if (generation !== request) return;
      sessionStorage.setItem(key, pages.map(page => page.path).join(','));
      status.textContent = pages.length ? '' : 'No recent pages in this village.';
      for (const { path, title } of pages) {
        const link = document.createElement('a');
        link.href = prefix + '/' + path;
        link.textContent = (path.startsWith('events/') ? 'Event - ' : 'Listing - ') + title;
        const row = document.createElement('li');
        row.append(link);
        list.append(row);
      }
    } catch {
      if (generation === request) status.textContent = 'Close and reopen this list to try again.';
    }
  }
  toggle.addEventListener('click', () => refresh('switch'));
  clear.addEventListener('click', () => refresh('clear'));
  panel.addEventListener('toggle', () => refresh());
  window.addEventListener('pagehide', () => {
    generation++;
    panel.open = false;
    list.replaceChildren();
  });
  window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
  panel.hidden = false;
  refresh('visit');
}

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

// Only prompt when leaving an edited form. Never persist its contents.
for (const form of document.querySelectorAll('form[data-warn], .listing-form, .suggestion, .event-editor')) {
  const warn = event => {
    event.preventDefault();
    event.returnValue = true;
  };
  const clear = () => window.removeEventListener('beforeunload', warn);
  form.addEventListener('input', () => window.addEventListener('beforeunload', warn));
  form.addEventListener('submit', clear);
  form.addEventListener('reset', clear);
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
    row.dispatchEvent(new Event('input', { bubbles: true }));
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
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Share';
  button.addEventListener('click', async () => {
    status.textContent = '';
    try {
      if (navigator.share && (!navigator.canShare || navigator.canShare({ url }))) {
        await navigator.share({ url });
        return;
      }
    } catch (error) {
      // Cancelling the share sheet should leave the clipboard alone.
      if (error.name === 'AbortError') return;
    }
    try {
      await navigator.clipboard.writeText(url);
      status.textContent = 'Link copied';
    } catch {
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
  link.replaceWith(button, status);
}

// Logos use the same version and budget checks as covers. Only the square
// preview leaves the browser. Flatten transparency onto white for bare VP8.
for (const panel of document.querySelectorAll('details[data-logo]')) {
  const form = panel.querySelector('form');
  const status = panel.querySelector('[role=status]');
  const remove = panel.querySelector('button[type=button]');
  const send = async (body, alt = '') => {
    const headers = { 'x-cover-version': panel.dataset.version, 'x-cover-rights': 'yes',
      'x-cover-alt': encodeURIComponent(alt), 'content-type': 'image/webp' };
    try {
      const response = await fetch(panel.dataset.api, {
        method: body ? 'POST' : 'DELETE', headers, body, redirect: 'error', mode: 'same-origin',
      });
      if (response.status === 204) return location.reload();
      status.textContent = response.status === 429 ? 'Upload limit reached. Try again later.' :
        'Logo unchanged. Reload to check the current version and try again.';
    } catch { status.textContent = 'Could not save the logo. Check your connection.'; }
  };
  remove?.addEventListener('click', () => {
    if (confirm('Remove the published logo?')) send(null);
  });
  if (!form) continue;
  const input = form.querySelector('input[type=file]');
  const canvas = form.querySelector('canvas');
  const publish = form.querySelector('button');
  let preview;
  input.addEventListener('change', async () => {
    preview = null;
    publish.disabled = canvas.hidden = true;
    const file = input.files[0];
    if (!file || file.size > 5000000 || !['image/jpeg','image/png','image/webp'].includes(file.type)) {
      status.textContent = 'Choose a PNG, JPEG or WebP up to 5 MB.';
      return;
    }
    try {
      const { openPhoto, compress } = await import('/cover-preview/resize.mjs');
      const image = await openPhoto(file);
      if (input.files[0] !== file) { image.close(); return; }
      const ratio = 160 / Math.max(image.width, image.height);
      const w = image.width * ratio, h = image.height * ratio;
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, 160, 160);
      ctx.drawImage(image, (160-w)/2, (160-h)/2, w, h);
      image.close();
      const blob = await compress(canvas, 32000);
      if (input.files[0] !== file) return;
      preview = blob;
      publish.disabled = canvas.hidden = false;
      status.textContent = 'Check the preview before publishing.';
    } catch { status.textContent = 'Preview unavailable. Try a smaller image or a browser with WebP support.'; }
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!preview) return;
    publish.disabled = true;
    await send(preview, form.elements.alt.value);
    publish.disabled = !preview;
  });
}
