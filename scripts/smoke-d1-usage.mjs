import assert from 'node:assert/strict';
import { usage, compareUsage } from './d1-usage.mjs';
import { uatTarget } from './deploy-uat.mjs';

const env = {
  CLOUDFLARE_API_TOKEN: 'fixture-secret',
  PRODUCTION_ACCOUNT_ID: 'a'.repeat(32),
  PRODUCTION_DATABASE_ID: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
};
const now = new Date('2026-12-30T11:00:00Z');
const date = '2026-12-29';
let calls = 0;
const data = {
  total: [{ sum: { rowsRead: 3500000, rowsWritten: 89999 } }],
  hub: [{ sum: { rowsRead: 50, rowsWritten: 1 } }],
  workersInvocationsAdaptive: [{ sum: { requests: 3 } }],
};
function analytics(target) {
  return async (url, options) => {
    calls++;
    assert.equal(url, 'https://api.cloudflare.com/client/v4/graphql');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, 'Bearer fixture-secret');
    const { query } = JSON.parse(options.body);
    assert.ok(query.includes(target.account) && query.includes(target.database));
    assert.ok(query.includes('scriptName:"' + target.worker + '"'));
    assert.doesNotMatch(query, /fixture-secret|dimensions|mutation/);
    assert.ok(query.includes(target === uatTarget ? '2026-12-30T00:00:00Z' : '2026-12-30T11:00:00Z'));
    return Response.json({ data: { viewer: { accounts: [data] } } });
  };
}
const read = () => usage('uat', date, env, analytics(uatTarget), now);
const first = await read();
assert.equal(first.partial, false);
assert.equal(first.accountReads.level, 'warning');
assert.equal(first.accountReads.remaining, 1500000);
assert.equal(first.accountWrites.level, 'warning');
assert.equal(first.villageHub.readsPerRequest, 16.67);
assert.doesNotMatch(JSON.stringify(first), /fixture-secret|databaseId|accountTag/);
data.total[0].sum = { rowsRead: 4500000, rowsWritten: 100000 };
data.workersInvocationsAdaptive[0].sum.requests = 0;
const live = await usage('production', '2026-12-30', env, analytics({
  account: env.PRODUCTION_ACCOUNT_ID, database: env.PRODUCTION_DATABASE_ID, worker: 'village-hub-production',
}), now);
assert.equal(live.partial, true);
assert.equal(live.accountReads.level, 'critical');
assert.equal(live.accountWrites.level, 'limit reached');
assert.equal(live.villageHub.readsPerRequest, null);
data.total[0].sum.rowsRead = 3499999;
assert.equal((await read()).accountReads.level, 'normal');
data.hub = [];
await assert.rejects(read, /Incomplete analytics/);
for (const invalid of ['2026-02-30','2026-12-31','invalid']) {
  await assert.rejects(usage('uat', invalid, env, analytics(uatTarget), now), /UTC date/);
}
await assert.rejects(usage('production', date, { ...env, PRODUCTION_ACCOUNT_ID: uatTarget.account }, analytics(uatTarget), now), /distinct/);
assert.equal(calls, 4);
await assert.rejects(usage('uat', date, env, async () => Response.json({ errors: [{ message: 'private' }] }), now), /Analytics unavailable/);
await assert.rejects(usage('uat', date, env, async () => { throw Error('fixture-secret'); }, now), /Could not retrieve/);
const compare = (current, baseline, requests = 20000, reads = 20) =>
  compareUsage('uat', current, baseline, env, async (_, options) => {
    const previous = options.body.includes('2026-12-28T00:00:00Z');
    const rowsRead = previous ? reads : 30;
    const sum = { rowsRead, rowsWritten: previous ? 2 : 1 };
    const account = { total: [{ sum: { ...sum, rowsRead: previous ? 500 : 400 } }], hub: [{ sum }],
      workersInvocationsAdaptive: [{ sum: { requests: previous ? 10000 : requests } }] };
    return Response.json({ data: { viewer: { accounts: [account] } } });
  }, now);
const earlier = '2026-12-28';
const comparison = await compare(date, earlier);
assert.deepEqual(comparison.change, { accountReads: -100, accountWrites: -1,
  villageHub: { reads: 10, writes: -1, requests: 10000, readsPerRequestPercent: -25 } });
assert.equal((await compare(date, earlier, 0)).change.villageHub.readsPerRequestPercent, null);
assert.equal((await compare(date, earlier, 10, 0)).change.villageHub.readsPerRequestPercent, null);
await assert.rejects(compare(date, date), /complete UTC days/);
await assert.rejects(compare(earlier, date), /complete UTC days/);
await assert.rejects(compare('2026-12-30', date), /complete UTC days/);
console.log('D1 usage report checks passed.');
