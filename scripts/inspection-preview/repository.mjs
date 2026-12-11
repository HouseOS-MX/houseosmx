import assert from 'node:assert/strict';

// The numeric ID follows the repository through an ownership transfer.
// A fork or a new repository at the old address must never pass this check.
export function inspectionRepository(env, remote) {
  assert.equal(env.GITHUB_REPOSITORY_ID, '1350124271', 'Unexpected House OS repository ID');
  const repo = env.GITHUB_REPOSITORY;
  assert.match(repo, /^(?:houseosmx|houseos-mx)\/houseosmx$/i);
  if (remote !== undefined) {
    assert.equal(remote.replace(/\.git$/i, '').toLowerCase(), 'https://github.com/' + repo.toLowerCase(), 'Unexpected repository remote');
  }
  return repo;
}
