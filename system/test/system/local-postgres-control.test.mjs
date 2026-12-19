import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureLocalPostgres, readPostmasterPid, clearStalePostmasterPid, runPgCtl, waitForPort } from '../../scripts/local-postgres-control.mjs';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { resolveV3Path } from '../../src/safety/boundaries.mjs';

const ROOT = '/synthetic/system';
const LOCAL_DATA_ROOT = resolveV3Path('.local-data');

async function makeSyntheticClusterDir() {
  await mkdir(LOCAL_DATA_ROOT, { recursive: true });
  return mkdtemp(join(LOCAL_DATA_ROOT, 'postgres-control-test-'));
}

function readyFs({ pgCtlExists = true, dataDirInitialized = true } = {}) {
  return async (path) => {
    if (path.endsWith('pg_ctl') || path.endsWith('pg_ctl.exe')) return pgCtlExists;
    if (path.endsWith('PG_VERSION')) return dataDirInitialized;
    return true;
  };
}

test('ensureLocalPostgres skips pg_ctl when the local port is already open', async () => {
  let pgCtlCalls = 0;
  const result = await ensureLocalPostgres({
    root: ROOT,
    probe: async () => true,
    exists: readyFs(),
    run: async () => { pgCtlCalls += 1; return { code: 0, stdout: '', stderr: '' }; }
  });
  assert.deepEqual({ ...result }, { started: false, alreadyRunning: true, stalePidRemoved: false, host: '127.0.0.1', port: 55432 });
  assert.equal(pgCtlCalls, 0);
});

test('ensureLocalPostgres fails clearly when pg_ctl or the data directory is missing', async () => {
  await assert.rejects(ensureLocalPostgres({
    root: ROOT,
    probe: async () => false,
    exists: readyFs({ pgCtlExists: false })
  }), /PG_CTL_NOT_FOUND/);
  await assert.rejects(ensureLocalPostgres({
    root: ROOT,
    probe: async () => false,
    exists: readyFs({ dataDirInitialized: false })
  }), /PG_DATA_DIR_NOT_INITIALIZED/);
});

test('ensureLocalPostgres starts PostgreSQL when the port is closed and waits for readiness', async () => {
  const calls = [];
  const result = await ensureLocalPostgres({
    root: ROOT,
    exists: readyFs(),
    probe: async () => false,
    readPid: async () => null,
    run: async (command, args, options) => {
      calls.push({ command, args, options });
      return { code: 0, stdout: 'server started', stderr: '' };
    },
    wait: async () => true
  });
  assert.equal(result.started, true);
  assert.equal(result.alreadyRunning, false);
  assert.equal(calls.length, 1);
  assert.match(calls[0].command, /pg_ctl(\.exe)?$/);
  assert.equal(calls[0].options.cwd, ROOT);
  const args = calls[0].args;
  assert.equal(args[0], '-D');
  assert.match(args[1], /postgres-integration$/);
  const logIndex = args.indexOf('-l');
  assert.ok(logIndex > 0);
  assert.equal(args[logIndex + 1], join(ROOT, '.local-data', 'postgres.log'));
  assert.equal(args[logIndex + 1].startsWith(args[1]), false);
  const serverOptionsIndex = args.indexOf('-o');
  assert.ok(serverOptionsIndex > 0);
  assert.equal(args[serverOptionsIndex + 1], '-h 127.0.0.1 -p 55432');
  assert.ok(args.includes('-w'));
  assert.equal(args.at(-1), 'start');
});

test('runPgCtl resolves on process exit even if stdio pipes stay open', async () => {
  const { EventEmitter } = await import('node:events');
  const fakeChild = new EventEmitter();
  const destroyed = { stdout: false, stderr: false };
  fakeChild.stdout = Object.assign(new EventEmitter(), { destroy() { destroyed.stdout = true; } });
  fakeChild.stderr = Object.assign(new EventEmitter(), { destroy() { destroyed.stderr = true; } });
  const promise = runPgCtl('/synthetic/pg_ctl', ['start'], { spawnImpl: () => fakeChild });
  fakeChild.emit('exit', 0);
  const result = await promise;
  assert.equal(result.code, 0);
  assert.equal(destroyed.stdout, true);
  assert.equal(destroyed.stderr, true);
});

test('ensureLocalPostgres clears a stale postmaster.pid before starting', async () => {
  const tmp = await makeSyntheticClusterDir();
  try {
    const dataDir = join(tmp, '.local-data', 'postgres-integration');
    await mkdir(dataDir, { recursive: true });
    await writeFile(join(dataDir, 'PG_VERSION'), '18\n');
    await writeFile(join(dataDir, 'postmaster.pid'), '424242\n/nowhere\n');

    let startedAfterCleanup = false;
    const result = await ensureLocalPostgres({
      root: tmp,
      exists: readyFs(),
      probe: async () => false,
      alive: () => false,
      run: async () => {
        startedAfterCleanup = (await readPostmasterPid(dataDir)) === null;
        return { code: 0, stdout: '', stderr: '' };
      },
      wait: async () => true
    });
    assert.equal(result.started, true);
    assert.equal(result.stalePidRemoved, true);
    assert.equal(startedAfterCleanup, true);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('ensureLocalPostgres refuses to start a second server over a live pid with a closed port', async () => {
  const tmp = await makeSyntheticClusterDir();
  try {
    const dataDir = join(tmp, '.local-data', 'postgres-integration');
    await mkdir(dataDir, { recursive: true });
    await writeFile(join(dataDir, 'PG_VERSION'), '18\n');
    await writeFile(join(dataDir, 'postmaster.pid'), '424242\n/nowhere\n');

    // clearStalePostmasterPid must keep a live pid untouched.
    assert.equal(await clearStalePostmasterPid(dataDir, { alive: () => true }), false);
    assert.equal(await readPostmasterPid(dataDir), 424242);

    let pgCtlCalls = 0;
    await assert.rejects(ensureLocalPostgres({
      root: tmp,
      exists: readyFs(),
      probe: async () => false,
      alive: () => true,
      wait: async () => false,
      run: async () => { pgCtlCalls += 1; return { code: 0, stdout: '', stderr: '' }; }
    }), /PG_PID_ALIVE_BUT_PORT_CLOSED/);
    assert.equal(pgCtlCalls, 0);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('ensureLocalPostgres surfaces pg_ctl failures with exit code detail', async () => {
  await assert.rejects(ensureLocalPostgres({
    root: ROOT,
    exists: readyFs(),
    probe: async () => false,
    readPid: async () => null,
    run: async () => ({ code: 1, stdout: '', stderr: 'port 55432 already in use' })
  }), /PG_START_FAILED: exit 1.*port 55432 already in use/);
});

test('waitForPort returns false when the deadline passes without an open port', async () => {
  let clock = 0;
  const ready = await waitForPort({
    host: '127.0.0.1',
    port: 55432,
    timeoutMs: 5,
    intervalMs: 1,
    probe: async () => false,
    now: () => clock,
    sleep: async () => { clock += 2; }
  });
  assert.equal(ready, false);
});
