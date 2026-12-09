import assert from 'node:assert/strict';
import { httpsUrl, readJson } from './common.mjs';

const catalog = await readJson('content/catalog.json');
assert.equal(catalog.length, 100, '100 entries are required');
assert.equal(new Set(catalog.map(({ id }) => id)).size, catalog.length, 'All IDs must be unique');
for (const kind of ['podcast', 'radio']) {
  for (const language of ['zh', 'en']) {
    assert.equal(catalog.filter((show) => show.kind === kind && show.language === language).length, 25);
  }
}
for (const [genre, expected] of Object.entries({ classical: 8, jazz: 8, pop: 14, general: 20 })) {
  assert.equal(catalog.filter((show) => show.kind === 'radio' && show.genre === genre).length, expected);
}
assert.equal(catalog.filter((show) => show.kind === 'podcast' && show.language === 'zh' && show.genre === 'comedy').length, 6);
assert.equal(catalog.filter((show) => show.kind === 'podcast' && show.language === 'zh' && show.genre === 'knowledge').length, 10);
for (const show of catalog) {
  assert.match(show.id, /^[a-z0-9-]+$/);
  assert.ok(show.name?.trim() && httpsUrl(show.website), 'Missing show/site: ' + show.id);
  if (show.kind === 'radio') {
    assert.ok(show.sources?.length && show.sources.every(({ url, format }) =>
      httpsUrl(url) && ['mp3', 'aac', 'hls'].includes(format)), 'Missing stream: ' + show.id);
    continue;
  }
  assert.ok(httpsUrl(show.rss), 'Missing RSS: ' + show.id);
  const episodes = await readJson('public/episodes/' + show.id + '.json');
  assert.ok(episodes.length > 0 && episodes.length <= 20, 'Invalid episodes: ' + show.id);
  assert.equal(new Set(episodes.map(({ id }) => id)).size, episodes.length, 'Duplicate episode: ' + show.id);
  assert.ok(episodes.every(({ id, title, audio }) =>
    /^[0-9a-f]{20}$/.test(id) && title?.trim() && httpsUrl(audio?.url) && ['mp3', 'aac', 'hls'].includes(audio?.format)),
  'Invalid enclosure: ' + show.id);
}
console.log('50 podcasts, 50 stations, language and category totals, and snapshots verified');
