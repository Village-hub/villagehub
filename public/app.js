/* Progressive enhancements for confirmations and public sharing.
 * Forms and public links remain usable without JavaScript. */
document.addEventListener('submit', (event) => {
  const form = event.target;
  if (!form || typeof form.getAttribute !== 'function') return;
  const message = form.getAttribute('data-confirm');
  if (message && !window.confirm(message)) event.preventDefault();
});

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

// Remember open panels within this tab. Never persist form data or account details.
const sections = document.querySelectorAll('.manage-sections details[id]');
for (const section of sections) {
  const key = 'manage:' + section.id;
  try { section.open = section.open || sessionStorage.getItem(key) === 'open'; } catch {}
  section.addEventListener('toggle', () => {
    try {
      if (section.open) sessionStorage.setItem(key, 'open');
      else sessionStorage.removeItem(key);
    } catch {}
  });
}

// Share only the public permalink provided by the server. Never copy the current
// location, which may include search terms or private sign-in parameters.
for (const link of document.querySelectorAll('a[data-share]')) {
  if (link.origin !== location.origin || !(navigator.share || navigator.clipboard?.writeText)) continue;
  const url = link.href;
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Share';
  button.addEventListener('click', async () => {
    status.textContent = '';
    try {
      if (navigator.share) {
        await navigator.share({ url });
      } else {
        await navigator.clipboard.writeText(url);
        status.textContent = 'Link copied';
      }
    } catch (error) {
      if (error.name !== 'AbortError') {
        status.textContent = 'Copy this address: ';
        status.append(link);
      }
    }
  });
  link.replaceWith(button, status);
}
