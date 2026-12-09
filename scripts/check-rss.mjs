import assert from 'node:assert/strict';
import { httpsUrl, readJson } from './common.mjs';
import { validRssSnapshot } from './rss.mjs';

const feeds = await readJson('content/rss.json');
assert.equal(feeds.length, 16);
assert.equal(new Set(feeds.map(({ id }) => id)).size, feeds.length, 'Duplicate RSS source ID');
assert.equal(new Set(feeds.map(({ url }) => httpsUrl(url))).size, feeds.length, 'Duplicate RSS source URL');
for (const category of ['technology', 'news', 'gadgets', 'ai']) {
  for (const language of ['zh', 'en']) {
    assert.equal(feeds.filter((feed) => feed.category === category && feed.language === language).length, 2,
      'RSS category and language coverage: ' + category + '/' + language);
  }
}
for (const feed of feeds) {
  assert.match(feed.id, /^[a-z0-9-]+$/);
  assert.ok(feed.name?.trim() && httpsUrl(feed.url) && httpsUrl(feed.website), 'Invalid RSS source: ' + feed.id);
  assert.ok(validRssSnapshot(await readJson('public/rss/' + feed.id + '.json')), 'Invalid RSS snapshot: ' + feed.id);
}
console.log('16 RSS feeds, category and language coverage, and article snapshots verified');
