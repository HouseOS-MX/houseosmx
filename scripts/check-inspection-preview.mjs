import assert from 'node:assert/strict';
const branch = 'preview/front-desk-inspection-continuity';
const project = 'wluxojasxylcvqkgiwae';
assert.equal(process.env.VERCEL_ENV, 'preview');
assert.equal(process.env.VERCEL_GIT_COMMIT_REF, branch);
assert.equal(process.env.HOUSEOS_PREVIEW_SUPABASE_REF, project);
assert.equal(process.env.HOUSEOS_REQUIRE_MANAGED_DB, 'true');
for (const name of ['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL']) {
  assert.equal(process.env[name], 'https://' + project + '.supabase.co');
}
if (!process.env.SUPABASE_SECRET_KEY?.startsWith('sb_secret_')) {
  throw new Error('The isolated preview needs its Supabase secret key.');
}
for (const name of ['CLOUDBEDS_API_KEY','CLOUDBEDS_ACCESS_TOKEN','CLOUDBEDS_ACCOUNTING_TOKEN','PARROT_API_KEY','DIAMO_API_KEY']) {
  if (process.env[name]) throw new Error('External provider credentials are outside this rehearsal.');
}
