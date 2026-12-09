import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

export function httpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : undefined;
  } catch {
    return undefined;
  }
}

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export async function readJson(file) {
  return JSON.parse(await readFile(file, 'utf8'));
}

export function json(value) {
  return JSON.stringify(value, null, 2) + '\n';
}
