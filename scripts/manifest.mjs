import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { httpsUrl, json, sha256 } from './common.mjs';

async function files(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const children = await Promise.all(entries.map((entry) => {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) return files(file);
    return entry.name === 'build-manifest.json' ? [] : [file];
  }));
  return children.flat();
}

const names = (await files('dist')).sort();
const hashes = await Promise.all(names.map(async (name) => name + ':' + sha256(await readFile(name))));
const digest = sha256(hashes.join('\n'));
await writeFile('dist/build-manifest.json', json({ digest }));

const root = httpsUrl(process.env.PAGES_URL)?.replace(/\/+$/, '');
let deployed;
if (root) {
  try {
    const response = await fetch(root + '/build-manifest.json', {
      signal: AbortSignal.timeout(8000), cache: 'no-cache',
    });
    if (response.ok) ({ digest: deployed } = await response.json());
  } catch {
    console.warn('无法比对线上版本，继续准备部署。');
  }
}
const changed = digest !== deployed;
console.log(changed ? 'changed' : 'unchanged', digest);
if (process.env.GITHUB_OUTPUT) {
  const { appendFile } = await import('node:fs/promises');
  await appendFile(process.env.GITHUB_OUTPUT, 'changed=' + changed + '\n');
}
