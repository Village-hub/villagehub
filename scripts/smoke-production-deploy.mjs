import assert from 'node:assert/strict';
import { verifyPromotion, verifyReleaseOwner, verifyTarget, verifySchema } from './deploy-production.mjs';
import { productionConfig } from './production.mjs';

const main = 'a'.repeat(40);
const uat = 'b'.repeat(40);
const repo = 'Village-hub/villagehub';
const env = { GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main',
  GITHUB_REPOSITORY: repo, GITHUB_SHA: main, UAT_PARENT: uat };
const head = { ref: 'uat', sha: uat, repo: { full_name: repo } };
const pr = { head, merged_at: '2026-12-17', merge_commit_sha: main, base: { ref: 'main' } };
const check = (vars = {}, change = {}, current = main, tree = 'same') =>
  verifyPromotion({ ...env, ...vars }, [{ ...pr, ...change }], current, 'same', tree);
check();
for (const vars of [{ GITHUB_EVENT_NAME: 'pull_request' }, { GITHUB_REF: 'refs/heads/uat' },
  { UAT_PARENT: '' }, { UAT_PARENT: main }]) assert.throws(() => check(vars));
for (const change of [{ merged_at: null }, { merge_commit_sha: uat }, { head: { ...head, ref: 'feature' } },
  { head: { ...head, repo: { full_name: 'fork/villagehub' } } }]) assert.throws(() => check({}, change));
assert.throws(() => check({}, {}, uat));
assert.throws(() => check({}, {}, main, 'changed'));

const policy = { id: 30123060, source: repo, enforcement: 'active', updated_at: '2026-12-21T13:45:32.716+00:00' };
const rule = { type: 'update', ruleset_id: policy.id, ruleset_source: repo, ruleset_source_type: 'Repository' };
const release = { ...pr, merged_at: '2026-12-21T14:00:00Z', merged_by: { id: 123, type: 'User' } };
const actor = { ...env, GITHUB_ACTOR_ID: '123', GITHUB_ACTOR: 'owner', GITHUB_TRIGGERING_ACTOR: 'owner' };
const verify = (vars = {}, change = {}, settings = {}, rules = [rule]) =>
  verifyReleaseOwner({ ...actor, ...vars }, { ...release, ...change }, { ...policy, ...settings }, rules);
verify();
verify({ GITHUB_ACTOR_ID: '456' }, { merged_by: { id: 456, type: 'User' } });
for (const vars of [{ GITHUB_ACTOR_ID: '456' }, { GITHUB_TRIGGERING_ACTOR: 'other' }]) {
  assert.throws(() => verify(vars));
}
for (const change of [{ merged_by: null }, { merged_by: { id: 123, type: 'Bot' } },
  { merged_at: pr.merged_at }, { merge_commit_sha: uat }]) assert.throws(() => verify({}, change));
for (const settings of [{ id: 99 }, { enforcement: 'evaluate' }, { source: 'other/repo' },
  { updated_at: '2026-12-21T13:46:00Z' }]) assert.throws(() => verify({}, {}, settings));
for (const rules of [[], [{ ...rule, type: 'pull_request' }], [{ ...rule, ruleset_id: 99 }]]) {
  assert.throws(() => verify({}, {}, {}, rules));
}

const config = productionConfig({ UAT_ACCOUNT_ID: 'a'.repeat(32),
  CLOUDFLARE_ACCOUNT_ID: 'f7aed40f6cb2019a8b104bde21641a97',
  PRODUCTION_DATABASE_ID: '7cd27f74-524c-402e-bcf5-a418c7ee7707' });
const db = { name: 'village-hub-production-db', uuid: config.d1_databases[0].database_id };
const bindings = ['SESSION_SECRET', 'SITE_OWNER_EMAILS', 'MAIL_FROM', 'BREVO_API_KEY']
  .map(name => ({ type: 'secret_text', name }));
bindings.push({ name: 'DB', type: 'd1', id: db.uuid });
verifyTarget(config, db, { bindings });
assert.throws(() => verifyTarget(config, { ...db, uuid: 'wrong' }, { bindings }));
assert.throws(() => verifyTarget({ ...config, r2_buckets: [
  { binding: 'COVERS', bucket_name: 'village-hub-uat-covers' },
] }, db, { bindings }));
assert.throws(() => verifyTarget(config, db, { bindings: bindings.slice(1) }));
assert.throws(() => verifyTarget(config, db, { bindings: [...bindings, { name: 'DISPLAY_MAGIC_LINKS' }] }));
const files = ['one.sql', 'two.sql'];
const first = [{ name: files[0] }];
verifySchema(first, files);
verifySchema(files.map(name => ({ name })), files, true);
assert.throws(() => verifySchema(first, files, true));
assert.throws(() => verifySchema([{ name: files[1] }], files));
console.log('Production promotion, binding and schema checks passed.');
