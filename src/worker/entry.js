import worker from './index.js';
import { deliverDigest } from './lib/digest.js';
import { decodeImage } from './lib/cover-image.js';

export default {
  async scheduled(controller, env) {
    await deliverDigest(env, controller.scheduledTime);
  },
  fetch(request, env, ctx) {
    const decodeCover = env.IMAGES && ((bytes, width, height) => decodeImage(env.IMAGES, bytes, width === 160 && height === 160));
    return worker.fetch(request, Object.assign(Object.create(env), { decodeCover }), ctx);
  },
};
