import {execFileSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {inspectionRepository} from './repository.mjs';

const release = 'house-os-3-11-parity';
const hex = /^[0-9a-f]{40}$/;
const workflow = '.github/workflows/inspection-preview.yml';
const day = new Intl.DateTimeFormat('en-CA', {timeZone:'America/Mexico_City', dateStyle:'short'});
const sameDay = (a,b) => day.format(a) === day.format(b);
const validId = n => Number.isSafeInteger(n) && n > 0;

// Only a GitHub-recorded, successful *manual* two-version rehearsal can
// supply evidence. A deployment that reused evidence cannot chain another skip.
export function findInspection({repo,sha,baseline,get,git,now=Date.now()}) {
  if (!hex.test(sha) || !hex.test(baseline)) return null;
  const parents = git('show','-s','--format=%P',sha).split(' ');
  const [base,head] = parents;
  if (parents.length !== 2 || base !== baseline || !hex.test(head)) return null;
  const tree = git('rev-parse',sha+'^{tree}');
  if (!hex.test(tree) || tree !== git('rev-parse',head+'^{tree}')) return null;
  // Never let a change to the rehearsal itself approve its own reuse.
  if (git('diff','--name-only',base,sha,'--','.github/workflows','scripts/inspection-preview',
          'scripts/save-continuity','vercel.json')) return null;
  const prs = get('commits/'+sha+'/pulls').filter(pr => pr.merged_at && pr.merge_commit_sha === sha &&
    pr.base.ref === release && pr.base.repo?.full_name === repo &&
    pr.head.repo?.full_name === repo && pr.head.sha === head);
  if (prs.length !== 1) return null;
  const [pr] = prs;
  const {workflow_runs:runs} = get('actions/workflows/inspection-preview.yml/runs?event=workflow_dispatch&head_sha='+head+'&per_page=100');
  // Do not search past a newer failure, partial run or different branch.
  const run = runs[0];
  if (!run || run.event !== 'workflow_dispatch' || run.path !== workflow ||
      run.head_sha !== head || run.head_branch !== pr.head.ref ||
      run.head_repository?.full_name !== repo || run.repository?.full_name !== repo ||
      run.status !== 'completed' || run.conclusion !== 'success' ||
      !validId(run.id) || !validId(run.run_attempt)) return null;
  const start = Date.parse(run.run_started_at);
  const finish = Date.parse(run.updated_at);
  if (!(start <= finish && finish <= Date.parse(pr.merged_at) && Date.parse(pr.merged_at) <= now &&
        now - start <= 45*60_000 && sameDay(start,now) && sameDay(start-7*3600_000,now-7*3600_000))) return null;
  const {jobs} = get('actions/runs/'+run.id+'/attempts/'+run.run_attempt+'/jobs?per_page=100');
  const job = jobs[0];
  if (jobs.length !== 1 || job.name !== 'Front Desk inspection across preview release' ||
      job.conclusion !== 'success' || job.head_sha !== head || job.run_id !== run.id) return null;
  const passed = name => job.steps.some(s => s.name === name && s.conclusion === 'success');
  if (!passed('Rehearse the inspection from the previous release to this exact commit') ||
      !passed('Inspection '+baseline+' '+tree)) return null;
  return run.id;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env;
  const repo = inspectionRepository(env);
  const git = (...args) => execFileSync('git',args,{encoding:'utf8',timeout:15000}).trim();
  const get = path => JSON.parse(execFileSync('gh',['api','repos/'+repo+'/'+path],
    {encoding:'utf8',timeout:15000,maxBuffer:4*1024*1024,stdio:['ignore','pipe','pipe']}));
  try {
    const sha = env.DEPLOYED_COMMIT;
    if (env.GITHUB_EVENT_NAME !== 'repository_dispatch' || env.GITHUB_REF_NAME !== release ||
        env.GITHUB_RUN_ATTEMPT !== '1' || sha !== env.GITHUB_SHA || git('rev-parse','HEAD') !== sha)
      throw Error('Not a fresh release merge');
    const baseline = () => git('for-each-ref','--sort=-version:refname','--count=1',
      '--format=%(objectname)','refs/tags/inspection-baseline/');
    const base = baseline();
    const run = findInspection({repo,sha,baseline:base,get,git});
    if (run && get('branches/'+release).commit.sha === sha) {
      git('fetch','--no-tags','origin','refs/tags/inspection-baseline/*:refs/tags/inspection-baseline/*');
      if (base !== baseline()) throw Error('Baseline changed');
      appendFileSync(env.GITHUB_STEP_SUMMARY,'Reused [inspection '+run+'](https://github.com/'+repo+
        '/actions/runs/'+run+') from '+base+' to the exact tree of '+sha+'.\n');
      appendFileSync(env.GITHUB_OUTPUT,'run='+run+'\n');
    } else console.log('No exact rehearsal proof. Running the full inspection.');
  } catch {
    console.log('Could not establish rehearsal proof. Running the full inspection.');
  }
}
