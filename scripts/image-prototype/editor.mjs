import { crop, openPhoto, compress } from './resize.mjs';

const find = selector => document.querySelector(selector);
const picker = find('[type=file]');
const canvas = find('canvas');
const zoom = find('[type=range]');
const download = find('a');
const status = find('[role=status]');
let photo, drag, timer;
let revision = 0;
let x = .5, y = .5;

function invalidate() {
  revision++;
  clearTimeout(timer);
  if (download.href) URL.revokeObjectURL(download.href);
  download.removeAttribute('href');
  download.hidden = true;
}

function render() {
  invalidate();
  const current = revision;
  const { source, width, height } = crop(photo.width, photo.height, +zoom.value, x, y);
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').drawImage(photo, ...source, 0, 0, width, height);
  find('output').value = Math.round(100 * zoom.value) + '%';
  status.textContent = 'Compressing…';
  timer = setTimeout(async () => {
    try {
      const blob = await compress(canvas);
      if (current !== revision) return;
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

function clearPhoto() {
  invalidate();
  photo?.close();
  photo = drag = null;
  canvas.width = 0;
  picker.value = '';
  find('[type=text]').value = '';
  find('section').hidden = true;
  status.textContent = '';
}

picker.onchange = async () => {
  const file = picker.files[0];
  clearPhoto();
  if (!file) return;
  const current = revision;
  try {
    const bitmap = await openPhoto(file);
    if (current !== revision) return bitmap.close();
    photo = bitmap;
    find('section').hidden = false;
    reset();
  } catch (error) {
    if (current === revision) status.textContent = 'Cannot open photo. ' + error.message;
  }
};
find('#reset').onclick = reset;
find('#remove').onclick = () => { clearPhoto(); picker.focus(); };
zoom.oninput = render;

function move(dx, dy) {
  const [, , w, h] = crop(photo.width, photo.height, +zoom.value);
  const clamp = n => Math.max(0, Math.min(1, n));
  if (photo.width > w) x = clamp(x - dx * w / (photo.width - w));
  if (photo.height > h) y = clamp(y - dy * h / (photo.height - h));
  render();
}

canvas.onpointerdown = event => {
  canvas.setPointerCapture(event.pointerId);
  drag = event;
};
canvas.onlostpointercapture = () => { drag = null; };
canvas.onpointermove = event => {
  if (drag?.pointerId !== event.pointerId) return;
  move((event.clientX - drag.clientX) / canvas.clientWidth,
       (event.clientY - drag.clientY) / canvas.clientHeight);
  drag = event;
};
canvas.onkeydown = event => {
  const delta = { ArrowLeft: [-.02, 0], ArrowRight: [.02, 0], ArrowUp: [0, -.02], ArrowDown: [0, .02] };
  if (!Object.hasOwn(delta, event.key)) return;
  event.preventDefault();
  move(...delta[event.key]);
};
