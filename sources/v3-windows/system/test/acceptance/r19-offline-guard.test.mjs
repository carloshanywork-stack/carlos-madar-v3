import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync, exec, execSync, execFile, execFileSync, fork, ChildProcess } from 'node:child_process';
import { createRequire } from 'node:module';
import { Worker } from 'node:worker_threads';
import { Resolver } from 'node:dns';

test('offline guard blocks CJS, named ESM, direct child and worker launch before execution', () => {
  const cjs = createRequire(import.meta.url)('child_process');
  for (const fn of [spawn, spawnSync, exec, execSync, execFile, execFileSync, fork,
    ...['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork'].map(k => cjs[k])]) {
    assert.throws(() => fn(null), /CHILD_PROCESS_DISABLED_FOR_LOCAL_TESTS/);
  }
  assert.throws(() => new ChildProcess().spawn(null), /CHILD_PROCESS_DISABLED_FOR_LOCAL_TESTS/);
  assert.throws(() => new Worker(null), /CHILD_PROCESS_DISABLED_FOR_LOCAL_TESTS/);
  assert.throws(() => globalThis.fetch(null), /NETWORK_DISABLED_FOR_LOCAL_TESTS/);
  assert.throws(() => new Resolver().resolve(null), /NETWORK_DISABLED_FOR_LOCAL_TESTS/);
});
