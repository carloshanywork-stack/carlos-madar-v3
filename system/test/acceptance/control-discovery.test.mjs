import test from 'node:test';
import assert from 'node:assert/strict';
import { discoverControls } from '../../scripts/generate-control-matrix.mjs';

test('source discovery never claims an interaction and keeps IDs across line changes', () => {
  const source = '<button id="save">Save</button><input name="amount">';
  const first = discoverControls('page.mjs', source);
  const shifted = discoverControls('page.mjs', '\n\n' + source);
  assert.equal(first.length, 2);
  assert.deepEqual(first.map((c) => c.controlId), shifted.map((c) => c.controlId));
  assert.ok(first.every((c) => c.verificationState === 'DISCOVERED' && c.evidence === null));
  assert.notEqual(first[0].controlId, discoverControls('other.mjs', source)[0].controlId);
});

test('repeated controls receive distinct source identifiers', () => {
  const controls = discoverControls('page.mjs', '<input name="qty"><input name="qty">');
  assert.equal(controls.length, 2);
  assert.notEqual(controls[0].controlId, controls[1].controlId);
});
