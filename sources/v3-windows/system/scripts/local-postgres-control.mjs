import net from 'node:net';
import { spawn } from 'node:child_process';
import { access, readFile, rm } from 'node:fs/promises';
import { constants } from 'node:fs';
import { join } from 'node:path';

export const LOCAL_POSTGRES_DEFAULTS = Object.freeze({
  host: '127.0.0.1',
  port: 55432,
  readyTimeoutMs: 20_000,
  pollIntervalMs: 250
});

export function isPortOpen(host, port, timeoutMs = 750) {
  return new Promise((resolvePromise) => {
    const socket = net.createConnection({ host, port });
    let settled = false;
    const finish = (open) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolvePromise(open);
    };
    socket.setTimeout(timeoutMs, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

export async function waitForPort({
  host,
  port,
  timeoutMs,
  intervalMs = LOCAL_POSTGRES_DEFAULTS.pollIntervalMs,
  probe = isPortOpen,
  now = () => Date.now(),
  sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms))
}) {
  const deadline = now() + timeoutMs;
  for (;;) {
    if (await probe(host, port)) return true;
    if (now() >= deadline) return false;
    await sleep(intervalMs);
  }
}

export function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

export async function readPostmasterPid(dataDir) {
  try {
    const text = await readFile(join(dataDir, 'postmaster.pid'), 'utf8');
    const firstLine = text.split(/\r?\n/, 1)[0];
    const pid = Number.parseInt(firstLine, 10);
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

export async function clearStalePostmasterPid(dataDir, { alive = isPidAlive } = {}) {
  const pid = await readPostmasterPid(dataDir);
  if (pid === null || alive(pid)) return false;
  await rm(join(dataDir, 'postmaster.pid'), { force: true });
  return true;
}

export function runPgCtl(pgCtl, args, { spawnImpl = spawn, cwd } = {}) {
  return new Promise((resolvePromise, rejectPromise) => {
    let stdout = '';
    let stderr = '';
    const child = spawnImpl(pgCtl, args, { cwd, windowsHide: true });
    child.stdout?.on('data', (chunk) => { stdout += chunk; });
    child.stderr?.on('data', (chunk) => { stderr += chunk; });
    child.once('error', rejectPromise);
    // Use 'exit' rather than 'close': pg_ctl may spawn the postgres server which can inherit
    // stdio handles, so the pipes might never close even after pg_ctl itself has exited.
    child.once('exit', (code) => {
      child.stdout?.destroy();
      child.stderr?.destroy();
      resolvePromise({ code: code ?? 1, stdout, stderr });
    });
  });
}

async function fileExists(path) {
  try {
    await access(path, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

export async function ensureLocalPostgres({
  root,
  host = LOCAL_POSTGRES_DEFAULTS.host,
  port = LOCAL_POSTGRES_DEFAULTS.port,
  timeoutMs = LOCAL_POSTGRES_DEFAULTS.readyTimeoutMs,
  pollIntervalMs = LOCAL_POSTGRES_DEFAULTS.pollIntervalMs,
  pgCtl = join(root, '.tools', 'postgresql-18.7', 'pgsql', 'bin', process.platform === 'win32' ? 'pg_ctl.exe' : 'pg_ctl'),
  dataDir = join(root, '.local-data', 'postgres-integration'),
  // Keep the pg_ctl log outside PGDATA: on Windows the server's recovery fsync pass
  // cannot open a log file inside PGDATA that pg_ctl still holds open.
  logFile = join(root, '.local-data', 'postgres.log'),
  probe = isPortOpen,
  wait = waitForPort,
  run = runPgCtl,
  alive = isPidAlive,
  exists = fileExists,
  readPid = readPostmasterPid,
  removePid = (dir) => rm(join(dir, 'postmaster.pid'), { force: true }),
  log = () => {}
} = {}) {
  if (!root) throw new TypeError('ensureLocalPostgres requires the repository system/ root path.');

  if (await probe(host, port)) {
    return Object.freeze({ started: false, alreadyRunning: true, stalePidRemoved: false, host, port });
  }

  if (!(await exists(pgCtl))) throw new Error(`PG_CTL_NOT_FOUND: ${pgCtl}`);
  if (!(await exists(join(dataDir, 'PG_VERSION')))) throw new Error(`PG_DATA_DIR_NOT_INITIALIZED: ${dataDir}`);

  let stalePidRemoved = false;
  const recordedPid = await readPid(dataDir);
  if (recordedPid !== null && !alive(recordedPid)) {
    await removePid(dataDir);
    stalePidRemoved = true;
    log(`Removed stale postmaster.pid (pid ${recordedPid}) from a previous PostgreSQL run.`);
  } else if (recordedPid !== null && alive(recordedPid)) {
    if (await wait({ host, port, timeoutMs, intervalMs: pollIntervalMs, probe })) {
      return Object.freeze({ started: false, alreadyRunning: true, stalePidRemoved: false, host, port });
    }
    throw new Error(`PG_PID_ALIVE_BUT_PORT_CLOSED: pid ${recordedPid} is running while ${host}:${port} is closed.`);
  }

  const startTimeoutSeconds = String(Math.max(1, Math.ceil(timeoutMs / 1000)));
  const serverOptions = `-h ${host} -p ${port}`;
  const result = await run(pgCtl, ['-D', dataDir, '-l', logFile, '-o', serverOptions, '-w', '-t', startTimeoutSeconds, 'start'], { cwd: root });
  if (result.code !== 0) {
    const detail = `${result.stderr || ''}\n${result.stdout || ''}`.trim().replace(/\s+/g, ' ').slice(0, 400);
    throw new Error(`PG_START_FAILED: exit ${result.code}${detail ? ` — ${detail}` : ''}`);
  }
  if (!(await wait({ host, port, timeoutMs, intervalMs: pollIntervalMs, probe }))) {
    throw new Error(`PG_START_TIMEOUT: ${host}:${port} did not accept connections within ${timeoutMs}ms.`);
  }
  return Object.freeze({ started: true, alreadyRunning: false, stalePidRemoved, host, port });
}
