import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inspectionRepository} from './repository.mjs';

const env = process.env;
const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
const candidate = env.GITHUB_EVENT_NAME === 'repository_dispatch' ? event.client_payload.git.sha : env.GITHUB_SHA;
const state = process.argv[2];
const repository = inspectionRepository(env);
assert.match(candidate, /^[0-9a-f]{40}$/);
assert(['pending', 'success', 'failure'].includes(state));
const response = await fetch('https://api.github.com/repos/' + repository + '/statuses/' + candidate, {
  method: 'POST',
  redirect: 'error',
  headers: {authorization: 'Bearer ' + env.GITHUB_TOKEN, 'content-type': 'application/json'},
  body: JSON.stringify({
    context: 'House OS - Production inspection preview',
    state,
    target_url: 'https://github.com/' + repository + '/actions/runs/' + env.GITHUB_RUN_ID,
    description: {pending:'Testing the inspection in preview', success:env.PRIOR_INSPECTION ?
      'Matched verified inspection run '+env.PRIOR_INSPECTION+' to the same baseline and tree' :
      'Inspection saved and confirmed in preview', failure:'Preview inspection rehearsal did not pass'}[state]
  })
});
assert.equal(response.status, 201, 'GitHub must acknowledge the inspection result');
assert.equal((await response.json()).state, state);
console.log('Reported ' + state + ' for ' + candidate);
