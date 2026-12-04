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
const key = (process.env.SUPABASE_SECRET_KEY || '').trim();
if (!key || key === 'UNCONFIGURED_PREVIEW_ONLY') {
  throw new Error('The preview credential is empty or still the setup placeholder.');
}
const headers = { apikey: key, 'Content-Type': 'application/json' };
if (!key.startsWith('sb_secret_')) {
  let claims;
  try { claims = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()); }
  catch { throw new Error('The saved value is neither a server secret nor a service-role JWT.'); }
  if (claims.role !== 'service_role' || claims.ref !== project) {
    throw new Error('The saved credential does not identify this preview project and service role.');
  }
  headers.Authorization = 'Bearer ' + key;
}
const proof = await fetch('https://' + project + '.supabase.co/rest/v1/rpc/houseos_get_overview_document', {
  method: 'POST', headers, body: JSON.stringify({ p_scope: 'house' }), redirect: 'error'
});
if (!proof.ok) throw new Error('Preview database access check failed with HTTP ' + proof.status);
for (const name of ['CLOUDBEDS_API_KEY','CLOUDBEDS_ACCESS_TOKEN','CLOUDBEDS_ACCOUNTING_TOKEN','PARROT_API_KEY','DIAMO_API_KEY']) {
  if (process.env[name]) throw new Error('External provider credentials are outside this rehearsal.');
}
