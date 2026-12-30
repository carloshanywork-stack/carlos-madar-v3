import { readdir, readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { Script, SourceTextModule } from 'node:vm';

const root = resolve('.');
const roots = ['apps', 'src', 'scripts', 'test'];
const files = [];

async function walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await walk(path);
    else if (entry.isFile() && ['.mjs', '.cjs', '.js'].includes(extname(entry.name))) files.push(path);
  }
}

for (const name of roots) {
  try {
    await walk(join(root, name));
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
}

for (const file of files) {
  const source = (await readFile(file, 'utf8')).replace(/^#![^\n]*(?:\n|$)/, '');
  try {
    if (extname(file) === '.cjs') new Script(source, { filename: file });
    else new SourceTextModule(source, { identifier: file });
  } catch (error) {
    console.error(file, error.message);
    process.exitCode = 1;
  }
}
if (!process.exitCode) process.stdout.write('Syntax check passed for ' + files.length + ' local modules.\n');
