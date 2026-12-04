import assert from 'node:assert/strict';
const env=process.env, database='https://wluxojasxylcvqkgiwae.supabase.co';
assert.equal(env.VERCEL_ENV,'preview');
assert.equal(env.VERCEL_GIT_COMMIT_REF,'preview/front-desk-inspection-continuity');
assert.equal(env.HOUSEOS_PREVIEW_SUPABASE_REF,'wluxojasxylcvqkgiwae');
assert.equal(env.HOUSEOS_PREVIEW_ISOLATED,'true');
assert.equal(env.HOUSEOS_REQUIRE_MANAGED_DB,'true');
assert.equal(env.SUPABASE_URL,database);
assert.equal(env.NEXT_PUBLIC_SUPABASE_URL,database);
for(const key of ['CLOUDBEDS_API_KEY','CLOUDBEDS_ACCESS_TOKEN','CLOUDBEDS_ACCOUNTING_TOKEN','PARROT_API_KEY','DIAMO_API_KEY']) {
  if(env[key])throw Error('Live provider access is outside this rehearsal');
}
const key=env.SUPABASE_SECRET_KEY?.trim();
if(!key)throw Error('Missing preview database key');
const headers={apikey:key,'content-type':'application/json'};
if(!key.startsWith('sb_secret_')) {
  const claims=JSON.parse(Buffer.from(key.split('.')[1],'base64url'));
  assert.equal(claims.role,'service_role');assert.equal(claims.ref,'wluxojasxylcvqkgiwae');
  headers.authorization='Bearer '+key;
}
const check=await fetch(database+'/rest/v1/rpc/houseos_get_overview_document',{method:'POST',headers,body:JSON.stringify({p_scope:'house'}),redirect:'error'});
assert.equal(check.status,200,'Preview storage must answer before building');
