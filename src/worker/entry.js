import worker from './index.js';
import { decodeImage } from './lib/cover-image.js';

export default {
  fetch(request, env, ctx) {
    const decodeCover = env.IMAGES && (bytes => decodeImage(env.IMAGES, bytes));
    return worker.fetch(request, Object.assign(Object.create(env), { decodeCover }), ctx);
  },
};
