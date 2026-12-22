import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {findInspection} from './reuse.mjs';

const repo='HouseOS-MX/houseosmx', sha='a'.repeat(40), base='b'.repeat(40);
const head='c'.repeat(40), tree='d'.repeat(40), other='e'.repeat(40);
const branch='house-os-3-11-parity', ref='ui/bar';
const now=Date.parse('2026-12-22T03:35:00Z');
const repository={full_name:repo};

function fixture(){
  const pr={merged_at:'2026-12-22T03:32:50Z',merge_commit_sha:sha,
    base:{ref:branch,repo:repository},head:{sha:head,ref,repo:repository}};
  const run={id:123,run_attempt:1,event:'workflow_dispatch',head_sha:head,head_branch:ref,
    repository,head_repository:repository,status:'completed',conclusion:'success',
    path:'.github/workflows/inspection-preview.yml',run_started_at:'2026-12-22T03:22:04Z',
    updated_at:'2026-12-22T03:26:31Z'};
  const check={name:'Rehearse the inspection from the previous release to this exact commit',conclusion:'success'};
  const receipt={name:'Inspection '+base+' '+tree,conclusion:'success'};
  const job={name:'Front Desk inspection across preview release',head_sha:head,run_id:123,
    conclusion:'success',steps:[check,receipt]};
  const runs=[run],prs=[pr],jobs=[job];
  const responses=new Map([
    ['commits/'+sha+'/pulls',prs],
    ['actions/workflows/inspection-preview.yml/runs?event=workflow_dispatch&head_sha='+head+'&per_page=100',{workflow_runs:runs}],
    ['actions/runs/123/attempts/1/jobs?per_page=100',{jobs}],
  ]);
  const f={run,pr,job,runs,jobs,prs,check,receipt,parents:base+' '+head,diff:'',headTree:tree,now};
  f.lookup=()=>findInspection({repo,sha,baseline:base,now:f.now,get:path=>responses.get(path),
    git:(cmd,arg)=>cmd==='show'?f.parents:cmd==='diff'?f.diff:arg===sha+'^{tree}'?tree:f.headTree});
  return f;
}

test('one completed exact two-version check can serve the identical release',()=>{
  assert.equal(fixture().lookup(),123);
});
for(const [reason,change] of [
  ['direct push', f=>f.parents=base],
  ['different production baseline', f=>f.parents=other+' '+head],
  ['merge changed contents', f=>f.headTree=other],
  ['changed rehearsal or configuration', f=>f.diff='vercel.json'],
  ['wrong base branch', f=>f.pr.base.ref='main'],
  ['unmerged PR', f=>f.pr.merged_at=null],
  ['another PR', f=>f.pr.head.sha=other],
  ['ambiguous PR', f=>f.prs.push(f.pr)],
  ['fork', f=>f.pr.head.repo={full_name:'fork/houseosmx'}],
  ['no evidence', f=>f.runs.length=0],
  ['prior reuse', f=>f.run.event='repository_dispatch'],
  ['different workflow', f=>f.run.path='other.yml'],
  ['different branch', f=>f.run.head_branch='other'],
  ['different run source', f=>f.run.head_sha=other],
  ['wrong repository', f=>f.run.head_repository={full_name:'fork/houseosmx'}],
  ['newer failure', f=>f.runs.unshift({...f.run,conclusion:'failure'})],
  ['check still in progress', f=>f.run.status='in_progress'],
  ['expired proof', f=>f.now+=46*60_000],
  ['after merge', f=>f.run.updated_at='2026-12-22T03:33:00Z'],
  ['different job', f=>f.job.run_id=234],
  ['skipped rehearsal', f=>f.check.conclusion='skipped'],
  ['failed cleanup', f=>f.job.conclusion='failure'],
  ['staff or negative test without standard receipt', f=>f.job.steps.pop()],
  ['wrong baseline proof', f=>f.receipt.name='Inspection '+other+' '+tree],
  ['wrong tree proof', f=>f.receipt.name='Inspection '+base+' '+other],
  ['skipped proof step', f=>f.receipt.conclusion='skipped'],
]){
  test('requires a new inspection for '+reason,()=>{
    const f=fixture();change(f);assert.equal(f.lookup(),null);
  });
}
for(const hour of ['06','13']){
  test('no reuse across Mexico City '+(hour==='06'?'midnight':'operating day'),()=>{
    const f=fixture(); f.now=Date.parse('2026-12-22T'+hour+':02:00Z');
    f.run.run_started_at=new Date(f.now-12*60_000).toISOString();
    f.run.updated_at=new Date(f.now-7*60_000).toISOString();
    f.pr.merged_at=new Date(f.now-60_000).toISOString();
    assert.equal(f.lookup(),null);
  });
}

test('deployment rules preserve automatic main and dedicated inspection builds',()=>{
  const {git:{deploymentEnabled:rules}}=JSON.parse(readFileSync(new URL('../../vercel.json',import.meta.url)));
  assert.equal(rules[branch],false);
  for(const prefix of ['fix','ui','feat','ops','batch','release','test'])assert.equal(rules[prefix+'/**'],false);
  for(const name of ['main','preview/front-desk-inspection-continuity','preview/requested']){
    assert.equal(Object.keys(rules).some(k=>k===name || k==='**' ||
      k.endsWith('/**') && name.startsWith(k.slice(0,-2))),false);
  }
});
