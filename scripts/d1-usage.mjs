import { pathToFileURL } from 'node:url';
import { uatTarget } from './deploy-uat.mjs';
import { productionConfig } from './production.mjs';

function targetFor(environment, env) {
  if (environment === 'uat') return uatTarget;
  if (environment !== 'production') throw Error('Choose uat or production.');
  const config = productionConfig({
    UAT_ACCOUNT_ID: uatTarget.account,
    CLOUDFLARE_ACCOUNT_ID: env.PRODUCTION_ACCOUNT_ID,
    PRODUCTION_DATABASE_ID: env.PRODUCTION_DATABASE_ID,
  });
  return { account: config.account_id, database: config.d1_databases[0].database_id, worker: config.name };
}

function budget(used, limit) {
  return {
    used, limit, remaining: Math.max(0, limit - used),
    percent: Number((used * 100 / limit).toFixed(5)),
    level: used >= limit ? 'limit reached' : used >= limit * .9 ? 'critical' : used >= limit * .7 ? 'warning' : 'normal',
  };
}

function count(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw Error('Incomplete analytics. Check access and date coverage.');
  return value;
}

// Only aggregate sums. Never request raw SQL, client identifiers or request URLs.
export async function usage(environment, date, env, request = fetch, now = new Date()) {
  const target = targetFor(environment, env);
  const start = Date.parse(date + 'T00:00:00Z');
  if (!Number.isFinite(start) || new Date(start).toISOString().slice(0, 10) !== date || start > now.getTime()) {
    throw Error('Use a UTC date in YYYY-MM-DD format, no later than today.');
  }
  const end = start + 86400000;
  const partial = now.getTime() < end;
  const until = new Date(Math.min(end, now.getTime())).toISOString().slice(0, 19) + 'Z';
  const token = env.CLOUDFLARE_API_TOKEN?.trim();
  if (!token) throw Error('Set CLOUDFLARE_API_TOKEN for the selected analytics account.');
  const query = `query Usage {
    viewer { accounts(filter:{accountTag:"${target.account}"}) {
      total: d1AnalyticsAdaptiveGroups(limit:1, filter:{date_geq:"${date}",date_leq:"${date}"}) {
        sum { rowsRead rowsWritten }
      }
      hub: d1AnalyticsAdaptiveGroups(limit:1, filter:{date_geq:"${date}",date_leq:"${date}",databaseId:"${target.database}"}) {
        sum { rowsRead rowsWritten }
      }
      workersInvocationsAdaptive(limit:1, filter:{datetime_geq:"${date}T00:00:00Z",datetime_lt:"${until}",scriptName:"${target.worker}"}) {
        sum { requests }
      }
    }}
  }`;
  let result;
  try {
    const response = await request('https://api.cloudflare.com/client/v4/graphql', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query }),
    });
    if (response.ok) result = await response.json();
  } catch {
    // Transport and parsing errors can contain credentials or response content.
    throw Error('Could not retrieve Cloudflare analytics.');
  }
  if (!result) throw Error('Analytics request failed. Check the token and account access.');
  const data = result.data?.viewer?.accounts?.[0];
  if (result.errors?.length || !data) throw Error('Analytics unavailable. Check permissions and date coverage.');
  const total = data.total?.[0]?.sum;
  const hub = data.hub?.[0]?.sum;
  const reads = count(hub?.rowsRead);
  const requests = count(data.workersInvocationsAdaptive?.[0]?.sum?.requests);
  return {
    environment, date, partial,
    accountReads: budget(count(total?.rowsRead), 5000000),
    accountWrites: budget(count(total?.rowsWritten), 100000),
    villageHub: { reads, writes: count(hub?.rowsWritten), requests,
      readsPerRequest: requests ? Number((reads / requests).toFixed(2)) : null },
  };
}

export async function compareUsage(environment, date, baselineDate, env, request = fetch, now = new Date()) {
  if (baselineDate >= date || date >= now.toISOString().slice(0, 10)) {
    throw Error('Compare two complete UTC days with the baseline first in time.');
  }
  const baseline = await usage(environment, baselineDate, env, request, now);
  const current = await usage(environment, date, env, request, now);
  const before = baseline.villageHub;
  const after = current.villageHub;
  // Use raw totals so a small baseline rounded to 0.00 still gives a meaningful change.
  const relative = before.requests && after.requests && before.reads
    ? (after.reads / after.requests) / (before.reads / before.requests) : null;
  return { baseline, current, change: {
    accountReads: current.accountReads.used - baseline.accountReads.used,
    accountWrites: current.accountWrites.used - baseline.accountWrites.used,
    villageHub: {
      reads: after.reads - before.reads, writes: after.writes - before.writes,
      requests: after.requests - before.requests,
      readsPerRequestPercent: relative === null ? null : Number(((relative - 1) * 100).toFixed(2)),
    },
  } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [, , environment, date, baselineDate] = process.argv;
    const report = baselineDate
      ? await compareUsage(environment, date, baselineDate, process.env)
      : await usage(environment, date, process.env);
    console.log(JSON.stringify(report, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
