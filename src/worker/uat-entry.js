// Wrangler supplies a precompiled module. The production entry has no decoder or bucket.
import decode, { init } from '@jsquash/webp/decode.js';
import wasm from '@jsquash/webp/codec/dec/webp_dec.wasm';
import worker from './index.js';

init(wasm);
export default {
  fetch(request, env, ctx) {
    return worker.fetch(request, Object.assign(Object.create(env), { decodeCover: decode }), ctx);
  },
};
