import {execFileSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

// Only GitHub's completed PR jobs can supply the proof. A skipped push
// cannot become the source of another skip.
export function findTestedMerge({get, repo, branch, sha, tree, parents}) {
  if (parents?.length !== 2 || parents.some(s => !/^[0-9a-f]{40}$/.test(s))) return null;
  const prs = get(`commits/${sha}/pulls`).filter(pr =>
    pr.merged_at && pr.merge_commit_sha === sha && pr.base.ref === branch &&
    pr.base.repo?.full_name === repo && pr.head.repo?.full_name === repo);
  if (prs.length !== 1) return null;

  const [pr] = prs;
  if (pr.head.sha !== parents[1]) return null;
  const {workflow_runs: runs} = get(
    `actions/workflows/ci.yml/runs?event=pull_request&head_sha=${pr.head.sha}&per_page=100`);
  const run = runs.find(row => row.event === 'pull_request' && row.head_sha === pr.head.sha &&
    row.head_repository?.full_name === repo && row.head_branch === pr.head.ref);
  if (run?.status !== 'completed' || run.conclusion !== 'success') return null;

  // Use one attempt throughout. Partial reruns without all three jobs
  // deliberately take the full-suite path.
  const {jobs} = get(`actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`);
  const passedJob = name => jobs.find(job => job.name === name && job.conclusion === 'success');
  if (!passedJob('unit-workloads') || !passedJob('build-browser')) return null;
  const gate = passedJob('test-build-and-browser');
  // The chosen path depends on the diff. A matching final tree alone
  // cannot authorize reuse when the starting point changed.
  const routeProof = new RegExp('^Checked base '+parents[0]+' path (full-all|(visual|layout|affected)-[a-z]+)$');
  if (!gate?.steps.some(s => s.conclusion === 'success' && routeProof.test(s.name))) return null;
  const proof = `Passed PR ${pr.number} tree ${tree}`;
  return gate?.steps.some(step => step.name === proof && step.conclusion === 'success') ? run.id : null;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {GITHUB_REPOSITORY: repo, GITHUB_REF_NAME: branch, GITHUB_SHA: sha, GITHUB_OUTPUT: output} = process.env;
  try {
    const tree = execFileSync('git', ['rev-parse', `${sha}^{tree}`], {encoding:'utf8'}).trim();
    const get = path => JSON.parse(execFileSync('gh', ['api', `repos/${repo}/${path}`],
      {encoding:'utf8', timeout:20_000, maxBuffer:4 * 1024 * 1024, stdio:['ignore','pipe','pipe']}));
    const parents = execFileSync('git',['show','-s','--format=%P',sha],{encoding:'utf8'}).trim().split(' ');
    const run = findTestedMerge({get, repo, branch, sha, tree, parents});
    if (Number.isSafeInteger(run) && run > 0) {
      appendFileSync(output, `run=${run}\n`);
      console.log(`Matched tree ${tree} to passing PR run ${run}.`);
    } else {
      console.log('No verified passing PR run for this tree. Running the full suite.');
    }
  } catch {
    console.log('Could not verify prior checks. Running the full suite.');
  }
}
