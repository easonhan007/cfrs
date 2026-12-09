import { readFile, rename, writeFile } from 'node:fs/promises';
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

export async function writeSnapshot(file, snapshot) {
  const temporary = file + '.' + process.pid + '.tmp';
  await writeFile(temporary, json(snapshot));
  await rename(temporary, file);
}

export async function readSnapshot(file, validate) {
  try {
    const snapshot = await readJson(file);
    return validate(snapshot) ? snapshot : undefined;
  } catch {
    return undefined;
  }
}

export async function readPublishedSnapshot(root, path, validate) {
  if (!root) return undefined;
  try {
    const response = await fetch(root + path, { signal: AbortSignal.timeout(6500), cache: 'no-cache' });
    if (response.ok && httpsUrl(response.url)) {
      const snapshot = await response.json();
      return validate(snapshot) ? snapshot : undefined;
    }
    await response.body?.cancel();
  } catch {
    // The published snapshot may be unavailable.
  }
}

export async function readFeedText(response, limit) {
  if (!response.ok || !httpsUrl(response.url) || !response.body) {
    await response.body?.cancel();
    throw new Error('RSS HTTP ' + response.status);
  }
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > limit) throw new Error('RSS exceeds ' + limit / (1024 * 1024) + ' MiB');
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks).toString('utf8');
}
