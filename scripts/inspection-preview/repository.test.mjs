import assert from 'node:assert/strict';
import test from 'node:test';
import {inspectionRepository} from './repository.mjs';

const oldName = 'houseosmx/houseosmx';
const newName = 'HouseOS-MX/houseosmx';
const env = name => ({GITHUB_REPOSITORY: name, GITHUB_REPOSITORY_ID: '1350124271'});
for (const name of [oldName, newName]) {
  test('status and preview use the same verified repository at ' + name, () => {
    assert.equal(inspectionRepository(env(name)), name);
    for (const suffix of ['', '.git']) {
      assert.equal(inspectionRepository(env(name), 'https://github.com/' + name.toLowerCase() + suffix), name);
    }
    assert.throws(() => inspectionRepository({...env(name), GITHUB_REPOSITORY_ID: '999'}));
    assert.throws(() => inspectionRepository({GITHUB_REPOSITORY: name}));
  });
}
test('reject an unexpected owner, mismatched checkout, lookalike host or redirect', () => {
  assert.throws(() => inspectionRepository(env('other/houseosmx')));
  for (const remote of ['https://github.com/' + oldName, 'https://githubXcom/' + newName,
    'https://github.com/' + newName + '/other', 'https://github.com@elsewhere.example/' + newName, '']) {
    assert.throws(() => inspectionRepository(env(newName), remote));
  }
});
