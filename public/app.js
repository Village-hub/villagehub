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
  if (link.origin !== location.origin) continue;
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  function addButton(label, action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', async () => {
      status.textContent = '';
      try {
        await action();
      } catch (error) {
        if (error.name !== 'AbortError') status.textContent = 'Use the link to copy its address.';
      }
    });
    link.parentElement.append(' ', button);
  }
  if (navigator.clipboard?.writeText) addButton('Copy link', async () => {
    await navigator.clipboard.writeText(link.href);
    status.textContent = 'Link copied';
  });
  if (navigator.share) addButton('Share', () => navigator.share({ url: link.href }));
  link.parentElement.append(' ', status);
}
