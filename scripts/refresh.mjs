import { mkdir } from 'node:fs/promises';
import { XMLParser } from 'fast-xml-parser';
import { httpsUrl, readFeedText, readJson, readPublishedSnapshot, readSnapshot, sha256, writeSnapshot } from './common.mjs';

const catalog = await readJson('content/catalog.json');
const directory = 'public/episodes';
const previousRoot = httpsUrl(process.env.PAGES_URL)?.replace(/\/+$/, '');
const agent = { 'User-Agent': 'EarwaveCatalog/1.0 (public-podcast-feed-reader)' };
const xmlParser = new XMLParser({
  ignoreAttributes: false, parseTagValue: false, trimValues: true,
  isArray: (name) => name === 'item' || name === 'enclosure' || name === 'media:content',
});

function duration(value) {
  const pieces = String(value ?? '').split(':');
  if (pieces.length > 3 || pieces.some((part) => !/^\d+(?:\.\d+)?$/.test(part))) return undefined;
  return Math.floor(pieces.reduce((total, part) => total * 60 + Number(part), 0)) || undefined;
}

function firstAudio(item) {
  const media = [...item.enclosure ?? [], ...item['media:content'] ?? []];
  for (const part of media) {
    let candidate = part['@_url'];
    if (typeof candidate === 'string' && /^http:\/\/open\.live\.bbc\.co\.uk\//.test(candidate)) {
      candidate = candidate.replace(/^http:/, 'https:').replace('/proto/http/', '/proto/https/');
    }
    const url = httpsUrl(candidate);
    const type = String(part['@_type'] ?? '').toLowerCase();
    if (!url || /^(video|image)\//.test(type)) continue;
    const path = new URL(url).pathname.toLowerCase();
    if (path.endsWith('.m3u8') && type.startsWith('audio/')) return { url, format: 'hls' };
    if (type.startsWith('audio/') || /\.(mp3|m4a|aac|mp4)$/.test(path)) {
      if (/(ogg|opus|wav|flac)/.test(type) && !/\.(mp3|m4a|aac|mp4)$/.test(path)) continue;
      return { url, format: /(aac|mp4|m4a)/.test(type + path) ? 'aac' : 'mp3' };
    }
  }
}

function string(value) {
  return typeof value === 'string' ? value : typeof value?.['#text'] === 'string' ? value['#text'] : '';
}

function parse(xml) {
  if (/<\?xml[^>]*\?>\s*<!DOCTYPE/i.test(xml) || /^\s*<!DOCTYPE/i.test(xml)) {
    throw new Error('RSS with a custom DOCTYPE is unsupported');
  }
  const channel = xmlParser.parse(xml)?.rss?.channel;
  if (!Array.isArray(channel?.item)) throw new Error('Missing RSS items');
  const seen = new Set();
  const episodes = [];
  for (const item of channel.item) {
    const title = string(item.title).replace(/\s+/g, ' ').trim();
    const audio = firstAudio(item);
    if (!title || !audio || seen.has(audio.url)) continue;
    const id = sha256(string(item.guid) || audio.url).slice(0, 20);
    if (seen.has(id)) continue;
    seen.add(id);
    seen.add(audio.url);
    const timestamp = Date.parse(string(item.pubDate) || string(item['dc:date']));
    episodes.push({
      id, title, published: Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : '',
      seconds: duration(string(item['itunes:duration'])), audio, website: httpsUrl(string(item.link)),
    });
  }
  episodes.sort((a, b) => b.published.localeCompare(a.published));
  return episodes.slice(0, 20);
}

async function fetchFeed(source) {
  const response = await fetch(source, { headers: agent, signal: AbortSignal.timeout(13000) });
  return parse(await readFeedText(response, 24 * 1024 * 1024));
}

async function probeEpisode(episode) {
  try {
    const response = await fetch(episode.audio.url, {
      headers: { ...agent, Range: 'bytes=0-1023' }, signal: AbortSignal.timeout(18000),
    });
    const type = response.headers.get('content-type') ?? '';
    await response.body?.cancel();
    return response.ok && Boolean(httpsUrl(response.url)) && !/^(text\/html|application\/json)/i.test(type) &&
      (/^(audio\/|application\/(octet-stream|vnd\.apple\.mpegurl))/i.test(type) ||
        /\.(mp3|m4a|aac|m3u8)(?:[?#]|$)/i.test(response.url));
  } catch {
    return false;
  }
}

function validSnapshot(snapshot) {
  return Array.isArray(snapshot) && snapshot.length > 0 && snapshot.length <= 20 &&
    snapshot.every((episode) => /^[0-9a-f]{20}$/.test(episode?.id) &&
      typeof episode?.title === 'string' && episode.title.trim() && httpsUrl(episode?.audio?.url) &&
      ['mp3', 'aac', 'hls'].includes(episode?.audio?.format)) &&
    new Set(snapshot.map(({ id }) => id)).size === snapshot.length;
}

function readPublishedEpisodes(show) {
  return readPublishedSnapshot(previousRoot, '/episodes/' + show.id + '.json', validSnapshot);
}

async function refresh(show) {
  const file = directory + '/' + show.id + '.json';
  const sources = [show.rss, ...show.rssAlternates ?? []];
  let lastError = 'No recent playable episodes';
  for (const source of sources.filter(httpsUrl)) {
    try {
      const episodes = await fetchFeed(source);
      if (!(await Promise.all(episodes.slice(0, 4).map(probeEpisode))).some(Boolean)) {
        throw new Error('No HTTPS audio verified among first four episodes');
      }
      await writeSnapshot(file, episodes);
      console.log('OK', show.id, episodes.length);
      return true;
    } catch (error) {
      lastError = error.message;
    }
  }
  const previous = await readPublishedEpisodes(show) ?? await readSnapshot(file, validSnapshot);
  if (previous) {
    await writeSnapshot(file, previous);
    console.log('KEPT', show.id, lastError);
    return true;
  }
  console.error('MISSING', show.id, lastError);
  return false;
}

const request = new Set(process.argv.slice(2));
const publishedOnly = request.delete('--published-only');
const shows = catalog.filter((show) => show.kind === 'podcast' && (!request.size || request.has(show.id)));
await mkdir(directory, { recursive: true });

const results = [];
for (let index = 0; index < shows.length; index += 6) {
  const action = publishedOnly ? readPublishedEpisodes : refresh;
  results.push(...await Promise.all(shows.slice(index, index + 6).map(action)));
}
if (publishedOnly) {
  const missing = shows.filter((_, index) => !results[index]);
  if (!previousRoot || !shows.length || missing.length) {
    console.error('无法沿用线上播客快照，跳过本次生产发布。', missing.map(({ id }) => id).join(', '));
    process.exitCode = 1;
  } else {
    await Promise.all(shows.map(({ id }, index) => writeSnapshot(directory + '/' + id + '.json', results[index])));
    console.log('已沿用线上播客快照', shows.length);
  }
} else if (!shows.length || results.includes(false)) {
  process.exitCode = 1;
}
