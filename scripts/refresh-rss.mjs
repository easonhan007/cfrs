import { mkdir } from 'node:fs/promises';
import { httpsUrl, readFeedText, readJson, readPublishedSnapshot, readSnapshot, writeSnapshot } from './common.mjs';
import { parseArticles, validRssSnapshot } from './rss.mjs';

const directory = 'public/rss';
const previousRoot = httpsUrl(process.env.PAGES_URL)?.replace(/\/+$/, '');
const sources = await readJson('content/rss.json');
const requested = new Set(process.argv.slice(2));
const feeds = sources.filter(({ id }) => !requested.size || requested.has(id));
const unknown = [...requested].filter((id) => !feeds.some((feed) => feed.id === id));
if (unknown.length || !feeds.length) {
  console.error('未知 RSS 订阅源', unknown.join(', '));
  process.exit(1);
}

async function refresh(feed) {
  const file = directory + '/' + feed.id + '.json';
  let articles;
  let problem;
  try {
    const response = await fetch(feed.url, {
      headers: { 'User-Agent': 'CFRS/1.0 (RSS reader)' },
      signal: AbortSignal.timeout(13000),
    });
    const xml = await readFeedText(response, 8 * 1024 * 1024);
    articles = parseArticles(xml, response.url);
    if (!validRssSnapshot(articles)) throw new Error('没有可用文章');
  } catch (error) {
    problem = error instanceof Error ? error.message : String(error);
  }

  if (problem !== undefined) {
    const published = await readPublishedSnapshot(previousRoot, '/rss/' + feed.id + '.json', validRssSnapshot);
    if (published) {
      articles = published;
      console.log('KEPT', feed.id, '线上快照', problem);
    } else if (await readSnapshot(file, validRssSnapshot)) {
      console.log('KEPT', feed.id, '本地快照', problem);
      return true;
    } else {
      console.error('MISSING', feed.id, problem);
      return false;
    }
  }
  await writeSnapshot(file, articles);
  if (problem === undefined) console.log('OK', feed.id, articles.length);
  return true;
}

await mkdir(directory, { recursive: true });
for (let index = 0; index < feeds.length; index += 6) {
  const results = await Promise.all(feeds.slice(index, index + 6).map(refresh));
  if (results.includes(false)) process.exitCode = 1;
}
