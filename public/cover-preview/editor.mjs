import { crop, openPhoto, compress } from './resize.mjs';

const panel = document.querySelector('#cover[data-api]');
const find = selector => (panel || document).querySelector(selector);
const publish = find('#publish-cover');
const remove = find('#delete-cover');
let ready, busy = false;
const picker = find('[type=file]');
const canvas = find('canvas');
const zoom = find('[type=range]');
const download = find('a');
const status = find('[role=status]');
let photo, drag, timer;
let revision = 0;
let x = .5, y = .5;

function invalidate() {
  ready = null;
  if (publish) publish.disabled = true;
  revision++;
  clearTimeout(timer);
  if (download.href) URL.revokeObjectURL(download.href);
  download.removeAttribute('href');
  download.hidden = true;
}

function render() {
  invalidate();
  const current = revision;
  const frame = crop(photo.width, photo.height, +zoom.value, x, y);
  const { source } = frame;
  const width = panel ? Math.min(192, frame.width) : frame.width;
  const height = width * 9 / 16;
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  context.drawImage(photo, ...source, 0, 0, width, height);
  find('output').value = Math.round(100 * zoom.value) + '%';
  status.textContent = 'Compressing…';
  timer = setTimeout(async () => {
    try {
      const blob = await compress(canvas, panel ? 22000 : 250000);
      if (current !== revision) return;
      ready = blob;
      if (publish) publish.disabled = false;
      download.href = URL.createObjectURL(blob);
      download.hidden = false;
      status.textContent = width + ' × ' + height + ' · WebP · ' + Math.ceil(blob.size / 1000) + ' KB';
    } catch (error) {
      if (current === revision) status.textContent = error.message;
    }
  }, 150);
}

function reset() {
  zoom.value = 1;
  x = y = .5;
  render();
}

function clearPhoto(clearPicker = true) {
  invalidate();
  photo?.close();
  photo = drag = null;
  canvas.width = 0;
  if (clearPicker) picker.value = '';
  find('[type=text]').value = '';
  if (publish) find('[type=checkbox]').checked = false;
  find('section').hidden = true;
  status.textContent = '';
}

async function updateCover(deleting) {
  if (busy || (!deleting && !ready)) return;
  busy = true;
  panel.inert = true;
  status.textContent = deleting ? 'Removing…' : 'Publishing…';
  try {
    const headers = { 'X-Cover-Version': panel.dataset.version };
    if (!deleting) {
      headers['X-Cover-Alt'] = encodeURIComponent(find('[type=text]').value.trim());
      headers['X-Cover-Rights'] = find('[type=checkbox]').checked ? 'yes' : 'no';
    }
    const response = await fetch(panel.dataset.api, {
      method: deleting ? 'DELETE' : 'POST', headers, body: deleting ? null : ready,
    });
    if (response.status === 204) return location.reload();
    status.textContent = response.status < 500 ? await response.text() : 'Storage unavailable. Please try later.';
  } catch {
    status.textContent = 'Connection interrupted. Reload to check the published cover.';
  } finally {
    panel.inert = false;
    busy = false;
  }
}

if (remove) remove.onclick = () => {
  if (confirm('Remove the published cover photo?')) updateCover(true);
};
if (publish) find('form').onsubmit = event => {
  event.preventDefault();
  updateCover(false);
};

if (picker) picker.onchange = async () => {
  const file = picker.files[0];
  clearPhoto(false);
  if (!file) return;
  const current = revision;
  try {
    const bitmap = await openPhoto(file);
    if (current !== revision) return bitmap.close();
    photo = bitmap;
    find('section').hidden = false;
    reset();
  } catch (error) {
    if (current === revision) {
      picker.value = '';
      status.textContent = 'Cannot open photo. ' + error.message;
    }
  }
};
if (picker) {
  find('#reset').onclick = reset;
  find('#remove').onclick = () => { clearPhoto(); picker.focus(); };
  zoom.oninput = render;
}

function move(dx, dy) {
  const [, , w, h] = crop(photo.width, photo.height, +zoom.value);
  const clamp = n => Math.max(0, Math.min(1, n));
  if (photo.width > w) x = clamp(x - dx * w / (photo.width - w));
  if (photo.height > h) y = clamp(y - dy * h / (photo.height - h));
  render();
}

if (canvas) canvas.onpointerdown = event => {
  canvas.setPointerCapture(event.pointerId);
  drag = event;
};
if (canvas) canvas.onlostpointercapture = () => { drag = null; };
if (canvas) canvas.onpointermove = event => {
  if (drag?.pointerId !== event.pointerId) return;
  move((event.clientX - drag.clientX) / canvas.clientWidth,
       (event.clientY - drag.clientY) / canvas.clientHeight);
  drag = event;
};
if (canvas) canvas.onkeydown = event => {
  const delta = { ArrowLeft: [-.02, 0], ArrowRight: [.02, 0], ArrowUp: [0, -.02], ArrowDown: [0, .02] };
  if (!Object.hasOwn(delta, event.key)) return;
  event.preventDefault();
  move(...delta[event.key]);
};
