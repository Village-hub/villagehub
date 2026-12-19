// Both deployments use the same precompiled decoder with separate storage bindings.
import decode, { init } from '@jsquash/webp/decode.js';
import wasm from '@jsquash/webp/codec/dec/webp_dec.wasm';
import worker from './index.js';

init(wasm);
export default {
  fetch(request, env, ctx) {
    return worker.fetch(request, Object.assign(Object.create(env), { decodeCover: decode }), ctx);
  },
};
