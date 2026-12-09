import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { httpsUrl, json, readJson } from './common.mjs';

const shows = await readJson('content/catalog.json');
const cdn = await readJson('content/cdn.json');
const packageInfo = await readJson('node_modules/hls.js/package.json');
const version = packageInfo.version;
const vendorDir = 'public/vendor';
const upstream = 'node_modules/hls.js/dist/hls.min.js';
const fallbackName = 'hls-' + version + '.min.js';
const bytes = await readFile(upstream);
const integrity = 'sha384-' + createHash('sha384').update(bytes).digest('base64');
const selected = cdn.version === version && cdn.integrity === integrity ? httpsUrl(cdn.selected) : undefined;

await mkdir(vendorDir, { recursive: true });
await copyFile(upstream, vendorDir + '/' + fallbackName);
await copyFile('node_modules/hls.js/LICENSE', vendorDir + '/hls-LICENSE.txt');
await writeFile(vendorDir + '/config.json', json({
  selected: selected ?? null, integrity, fallback: '/vendor/' + fallbackName,
  origin: selected ? httpsUrl(cdn.origin)?.replace(/\/$/, '') ?? null : null,
}));
await writeFile('public/catalog.json', json(shows.map(({ rss, rssAlternates, ...publicFields }) => publicFields)));
