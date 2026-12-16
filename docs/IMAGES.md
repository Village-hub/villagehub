# Image feasibility for v0.9.0

Keep public uploads disabled. The experiment uses synthetic data and an in-memory store. It creates no bucket, external traffic or billable service.

## Cost envelope

At 250 KB per stored image, 1,000 images occupy at most 250 MB. At 100,000 uncached deliveries per month that design needs roughly 100,000 object reads. Include existing account use, backups, replacements, retries and abuse in any forecast.

[Cloudflare R2 Standard pricing](https://developers.cloudflare.com/r2/pricing/) includes 10 GB-month, one million Class A operations and ten million Class B operations per month. Overage is billable. Before enabling storage, agree a hard usage budget, enforce per-village and account quotas and stop uploads before exhaustion. Monitor reads separately. Keep the £0 monthly target.

## Local experiment

Run `node scripts/smoke-images.mjs` after `npm ci`. The optional browser module under `scripts/image-prototype` uses Canvas to shrink a selected photo to a maximum 1280-pixel edge. The input byte cap is checked before client decode. Large decoded images can still exhaust phone memory. Test real devices before rollout.

The Node reference validator accepts only small single-frame WebP files. It independently decodes and re-encodes them, discards metadata and stores the result under a random key via an injected adapter. Sharp is a development dependency already present through Wrangler. Its native binaries cannot be used directly in the Worker. A production decoder must be portable and measured against [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) including 10 ms CPU on Free. Reject excess bytes while streaming before buffering. Never trust browser resizing alone.

## Before any public pilot

- Start with owner-managed logos. Check village and listing permissions on every operation. Require rights to publish the image and meaningful alternative text. Provide moderation, reporting and removal. Avoid identifiable bystanders and location details.
- Never retain originals, filenames or EXIF. Document retention and deletion in the privacy notice. Test replacement, archive, ownership transfer, account deletion, cache purge and orphan cleanup.
- Use separate private test storage. Serve approved derivatives with fixed image types and nosniff. Test corrupt files, animation, decompression limits and rate limits. Export a key manifest and exercise restore and deletion before selecting a provider.
