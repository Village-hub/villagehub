# Listing covers · v0.14 development

Use only synthetic photos on UAT. Anyone with UAT access can sign in as a test address. The standalone [cover preview](https://village-hub.askewholdings.workers.dev/cover-preview/) keeps files in the browser. To try it locally run `node scripts/image-prototype/preview.mjs`. The editor modules ship in both environments. The standalone preview page is only deployed on UAT.

## Test on a listing

Sign in as a listing owner or co-owner. Under **My businesses and groups**, choose **Manage page** then **Cover photo** for a published page. Choose JPEG, PNG or WebP up to 8 MB. Drag, use arrow keys or zoom. Describe the image, confirm permission and publish. Check it signed out, replace it and remove it. Village Owners can remove inappropriate covers in their own villages. Site Owners can do so across villages. Use **Moderate cover photo** on the listing page. Archiving or suspending hides the cover. Ownership changes retain the cover with the listing.

The standalone preview targets 1280 × 720. listing submissions use up to 640 × 360 to reduce decoder CPU. Both try progressively lower WebP qualities to fit 250 KB. A large source image can still exhaust phone memory before the 24 megapixel browser check. The Worker bounds streamed input and accepts a single bare VP8 frame, rejecting metadata, animation and unexpected dimensions before independent Cloudflare Images decode to a disposable PNG. It stores the validated WebP directly. This does not sanitise arbitrary hidden data inside compressed pixels.

## Budget and recovery

The private Standard buckets are `village-hub-uat-covers` and `village-hub-production-covers` in separate accounts. Each has its own D1 ledger. Keep public URLs, other clients and automatic transforms disabled. The Worker checks publication and the current object key even for conditional cache hits. Each get and put requires an atomic reservation in D1. Missing budget, exhaustion or D1 failure prevents that operation. An authorised, in-quota upload with a valid frame header reserves its byte count before the full decode. Failed decodes and failed writes consume that reservation. Invalid headers, stale versions and unauthorised requests reserve nothing. There is no automatic reset, even after removal. [R2 deletes are free](https://developers.cloudflare.com/r2/pricing/).

Site administration shows the cumulative limits of 5 GB, 500,000 writes and 5 million reads. Allow one upload attempt per listing per ten seconds, 60 per village per UTC hour and 150 across the pilot per UTC day. These controls apply to this application only. Account-level usage outside the Worker, including manual operations, is outside these counters. Monitor Cloudflare billing independently.

To pause reads and uploads set the singleton cover_budget.enabled to 0 on the verified target. Removal remains available. Never restore an earlier ledger against a populated bucket. Before recovery reconcile all reservations and R2 usage, including failed writes and old versions. Keep the higher counters. A SQL dump alone contains no photos. Check for cover_cleanup_failed and reconcile unreferenced keys after failed updates or listing deletion. Before public launch rehearse object export, restore and cleanup, verify Worker CPU with real devices and review moderation and privacy. The automated SQL backup does not include R2 objects.

Run `node scripts/smoke-covers.mjs` for the Worker, SQLite upgrade and in-memory storage tests. `node scripts/smoke-images.mjs` covers browser geometry and the earlier Node reference encoder.
