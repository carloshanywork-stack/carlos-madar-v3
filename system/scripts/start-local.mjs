import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ensureLocalPostgres } from './local-postgres-control.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export async function launchLocalApi({
  spawnImpl = spawn,
  childArgs = ['apps/api/server.mjs', '--start-local', '--with-local-db'],
  write = (line) => process.stdout.write(`${line}\n`),
  ensurePostgres = ensureLocalPostgres,
  registerSignals = true
} = {}) {
  const status = await ensurePostgres({ root, log: write });
  write(status.alreadyRunning
    ? `PostgreSQL المحلي يعمل بالفعل على ${status.host}:${status.port}`
    : `تم تشغيل PostgreSQL المحلي على ${status.host}:${status.port}`);

  const child = spawnImpl(process.execPath, childArgs, { cwd: root, stdio: 'inherit', env: process.env });
  if (registerSignals) {
    const forward = (signal) => {
      try { child.kill(signal); } catch { /* The child may already be gone. */ }
    };
    process.once('SIGINT', () => forward('SIGINT'));
    process.once('SIGTERM', () => forward('SIGTERM'));
  }
  return new Promise((resolvePromise, rejectPromise) => {
    child.once('error', rejectPromise);
    child.once('exit', (code, signal) => {
      if (signal) resolvePromise(0);
      else resolvePromise(Number.isInteger(code) ? code : 1);
    });
  });
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  launchLocalApi()
    .then((code) => { process.exitCode = code; })
    .catch((error) => {
      process.stderr.write(`MADAR V3 local startup failed: ${error?.message || 'LOCAL_START_FAILED'}\n`);
      process.exitCode = 1;
    });
}
