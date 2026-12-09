import { get } from 'node:https';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { httpsUrl, json, readJson } from './common.mjs';

const { version } = await readJson('node_modules/hls.js/package.json');
const upstream = await readFile('node_modules/hls.js/dist/hls.min.js');
const integrity = 'sha384-' + createHash('sha384').update(upstream).digest('base64');
const suffix = version + '/hls.min.js';
const mirrors = [
  'https://cdn.bootcdn.net/ajax/libs/hls.js/' + suffix,
  'https://cdn.staticfile.net/hls.js/' + suffix,
  'https://registry.npmmirror.com/hls.js/' + version + '/files/dist/hls.min.js',
];
const carriers = ['telecom', 'unicom', 'mobile'];

function measure(url, origin) {
  return new Promise((resolve) => {
    const begin = performance.now();
    const request = get(url, {
      agent: false,
      signal: AbortSignal.timeout(2000),
      headers: { Origin: origin, 'Accept-Encoding': 'identity' },
    }, (response) => {
      const cors = response.headers['access-control-allow-origin'];
      const type = response.headers['content-type'] ?? '';
      if (response.statusCode !== 200 || !['*', origin].includes(cors) ||
          !/^(application|text)\/(javascript|x-javascript|ecmascript)(?:;|$)/i.test(type)) {
        response.destroy();
        resolve({ ok: false, ms: 2000, reason: 'HTTP ' + response.statusCode + ' / CORS / MIME' });
        return;
      }
      const hash = createHash('sha384');
      response.on('data', (part) => hash.update(part));
      response.once('error', (error) => resolve({ ok: false, ms: 2000, reason: error.code ?? 'response' }));
      response.once('end', () => {
        const same = 'sha384-' + hash.digest('base64') === integrity;
        const ms = Math.round(performance.now() - begin);
        resolve({ ok: same && ms <= 2000, ms: same ? ms : 2000, reason: same ? undefined : 'SRI' });
      });
    });
    request.once('error', (error) => resolve({ ok: false, ms: 2000, reason: error.code ?? 'network' }));
  });
}

const [operation, ...args] = process.argv.slice(2);
if (operation === 'sample') {
  const [carrier, pagesUrl, output] = args;
  if (!carriers.includes(carrier) || !httpsUrl(pagesUrl) || !output) throw new Error('sample <telecom|unicom|mobile> <https://site> <report.json>');
  const origin = new URL(pagesUrl).origin;
  const readings = Object.fromEntries(mirrors.map((mirror) => [mirror, []]));
  for (let i = 0; i < 10; i++) {
    for (const mirror of mirrors) {
      const result = await measure(mirror, origin);
      readings[mirror].push(result);
      console.log(mirror, i + 1, result.ok ? result.ms + ' ms' : result.reason);
    }
  }
  await writeFile(output, json({ carrier, origin, version, integrity, readings }));
} else if (operation === 'select') {
  const reports = await Promise.all(args.map(readJson));
  if (reports.length !== 3 || new Set(reports.map(({ carrier }) => carrier)).size !== 3 ||
      !reports.every((report) => carriers.includes(report.carrier) && report.version === version &&
        report.integrity === integrity && report.origin === reports[0].origin && httpsUrl(report.origin))) {
    throw new Error('需要相同站点、版本和 SRI 的完整三网报告');
  }
  const ranked = [];
  for (const mirror of mirrors) {
    const readings = reports.map((report) => report.readings[mirror]);
    if (!readings.every((rows) => Array.isArray(rows) && rows.length === 10)) throw new Error('每个候选需要每网 10 次记录');
    if (!readings.every((rows) => rows.filter((sample) => sample.ok && sample.ms >= 0 && sample.ms <= 2000).length >= 9)) continue;
    const times = readings.flat().map((sample) => sample.ok ? sample.ms : 2000).sort((a, b) => a - b);
    ranked.push({ mirror, p95: times[Math.ceil(times.length * 0.95) - 1] });
  }
  ranked.sort((a, b) => a.p95 - b.p95);
  const selected = ranked[0]?.mirror ?? null;
  await writeFile('content/cdn.json', json({ selected, version, integrity, origin: reports[0].origin }));
  console.log(selected ?? '同源副本', ranked[0]?.p95 ?? '');
} else {
  throw new Error('sample <carrier> <site> <report.json> | select <report1> <report2> <report3>');
}
