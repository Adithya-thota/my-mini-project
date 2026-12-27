import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidPrivateObjectPath } from '../supabase/functions/_shared/privateObjectPath.js';

const prefix = 'assignments/CSE/assignment-a';
const uuid = 'f13411ae-7507-4ce6-8ad4-7d9e4f8735ca';

test('private PDF object paths require the exact prefix and one UUID PDF filename', () => {
  assert.equal(isValidPrivateObjectPath(`${prefix}/${uuid}.pdf`, prefix), true);
  assert.equal(isValidPrivateObjectPath(`${prefix}/nested/${uuid}.pdf`, prefix), false);
  assert.equal(isValidPrivateObjectPath(`${prefix}/${uuid}.txt`, prefix), false);
  assert.equal(isValidPrivateObjectPath(`assignments/CSE/another-assignment/${uuid}.pdf`, prefix), false);
  assert.equal(isValidPrivateObjectPath(`${prefix}/not-a-uuid.pdf`, prefix), false);
  assert.equal(isValidPrivateObjectPath('assignments/CSE/assignment-a/nested/' + uuid + '.pdf', 'assignments/CSE/assignment-a/nested'), false);
  assert.equal(isValidPrivateObjectPath(`${prefix}/${uuid}.pdf`, 'assignments/CSE/assignment-a/nested'), false);
  assert.equal(isValidPrivateObjectPath(null, prefix), false);
});
