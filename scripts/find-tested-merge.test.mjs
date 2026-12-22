import assert from 'node:assert/strict';
import test from 'node:test';
import {findTestedMerge} from './find-tested-merge.mjs';

const repo = 'houseosmx/houseosmx', branch = 'house-os-3-11-parity';
const sha = '1'.repeat(40), tree = '2'.repeat(40), head = '3'.repeat(40);
function fixture() {
  const pr = {number:42, merged_at:'2026-12-05', merge_commit_sha:sha,
    head:{ref:'release/batch', sha:head, repo:{full_name:repo}}, base:{ref:branch, repo:{full_name:repo}}};
  const run = {id:123, run_attempt:2, status:'completed', conclusion:'success', event:'pull_request',
    head_repository:{full_name:repo}, head_sha:head, head_branch:pr.head.ref};
  const proof = {name:`Passed PR 42 tree ${tree}`, conclusion:'success'};
  const jobs = ['unit-workloads','build-browser','test-build-and-browser'].map(name =>
    ({name, conclusion:'success', steps:name === 'test-build-and-browser' ? [proof] : []}));
  const responses = new Map([
    [`commits/${sha}/pulls`, [pr]],
    [`actions/workflows/ci.yml/runs?event=pull_request&head_sha=${head}&per_page=100`, {workflow_runs:[run]}],
    ['actions/runs/123/attempts/2/jobs?per_page=100', {jobs}],
  ]);
  return {pr,run,jobs,proof, check:() => findTestedMerge({repo,branch,sha,tree,get:path=>responses.get(path)})};
}

test('reuses the successful PR attempt with the full tested tree', () => {
  assert.equal(fixture().check(),123);
});
for (const [name, change] of [
  ['different merged tree', f => { f.proof.name = `Passed PR 42 tree ${head}`; }],
  ['different pull request', f => { f.pr.number = 43; }],
  ['direct push', f => { f.pr.merge_commit_sha = head; }],
  ['wrong base', f => { f.pr.base.ref = 'main'; }],
  ['fork', f => { f.pr.head.repo.full_name = 'other/houseosmx'; }],
  ['push run', f => { f.run.event = 'push'; }],
  ['new attempt in progress', f => { f.run.status = 'in_progress'; }],
  ['failed workflow', f => { f.run.conclusion = 'failure'; }],
  ['failed unit job', f => { f.jobs[0].conclusion = 'failure'; }],
  ['skipped browser job', f => { f.jobs[1].conclusion = 'skipped'; }],
  ['missing evidence from old workflow', f => { f.jobs[2].steps = []; }],
  ['failed proof step', f => { f.proof.conclusion = 'failure'; }],
]) {
  test(`runs the full suite for ${name}`, () => {
    const f = fixture();
    change(f);
    assert.equal(f.check(),null);
  });
}
