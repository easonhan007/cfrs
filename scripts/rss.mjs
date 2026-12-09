import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { compile } from 'html-to-text';
import { httpsUrl } from './common.mjs';

const maxArticles = 20;
const maxSummaryLength = 200;
const parser = new XMLParser({
  ignoreAttributes: false,
  parseTagValue: false,
  htmlEntities: true,
  isArray: (name) => ['item', 'entry', 'link'].includes(name),
});
const toText = compile({
  wordwrap: false,
  selectors: [
    { selector: 'a', options: { ignoreHref: true } },
    ...['img', 'script', 'style', 'iframe', 'video', 'audio', 'svg'].map((selector) => ({ selector, format: 'skip' })),
  ],
});

function text(value) {
  if (typeof value === 'string') return value;
  return typeof value?.['#text'] === 'string' ? value['#text'] : '';
}

function singleLine(value) {
  return value.replace(/\s+/gu, ' ').trim();
}

function resolveUrl(value, base) {
  try {
    return value?.trim() ? new URL(value, base).href : undefined;
  } catch {
    return undefined;
  }
}

function articleUrl(item, feedBase, isAtom) {
  const base = resolveUrl(item['@_xml:base'], feedBase) ?? feedBase;
  for (const link of item.link ?? []) {
    if (isAtom && link?.['@_rel'] && link['@_rel'] !== 'alternate') continue;
    const linkBase = resolveUrl(link?.['@_xml:base'], base) ?? base;
    const value = isAtom ? link?.['@_href'] : text(link);
    const url = httpsUrl(resolveUrl(value, linkBase));
    if (url) return url;
  }
}

function description(value) {
  const raw = text(value);
  const summary = singleLine(value?.['@_type'] === 'text' ? raw : toText(raw));
  const characters = Array.from(summary);
  return characters.length > maxSummaryLength
    ? characters.slice(0, maxSummaryLength - 1).join('').trimEnd() + '…'
    : summary || undefined;
}

function articleKey(url) {
  const parsed = new URL(url);
  parsed.hash = '';
  return parsed.href;
}

export function parseArticles(xml, sourceUrl) {
  // Ignore comments and CDATA when checking for a document type declaration.
  const declarations = /<!--[^]*?-->|<!\[CDATA\[[^]*?\]\]>|<!DOCTYPE\b/giu;
  for (const [match] of xml.matchAll(declarations)) {
    if (match.toUpperCase().startsWith('<!DOCTYPE')) throw new Error('RSS with a DOCTYPE is unsupported');
  }
  if (XMLValidator.validate(xml) !== true) throw new Error('Invalid feed XML');

  const document = parser.parse(xml);
  const feed = document.feed ?? document.rss?.channel;
  const entries = document.feed ? feed.entry : feed?.item;
  if (!Array.isArray(entries)) throw new Error('Missing RSS or Atom entries');

  const feedBase = resolveUrl(feed['@_xml:base'], sourceUrl) ?? sourceUrl;
  const candidates = [];
  for (const item of entries) {
    if (!item || typeof item !== 'object') continue;
    const rawTitle = text(item.title);
    const title = singleLine(item.title?.['@_type'] === 'html' ? toText(rawTitle) : rawTitle);
    const url = articleUrl(item, feedBase, Boolean(document.feed));
    if (!title || !url) continue;
    const date = Date.parse(text(item.published) || text(item.pubDate) || text(item.updated) || text(item['dc:date']));
    candidates.push({
      item, title, url, published: Number.isFinite(date) ? new Date(date).toISOString() : undefined,
    });
  }
  candidates.sort((a, b) => (b.published ?? '').localeCompare(a.published ?? ''));

  const articles = [];
  const seen = new Set();
  for (const { item, title, url, published } of candidates) {
    const key = articleKey(url);
    if (seen.has(key)) continue;
    seen.add(key);
    articles.push({ title, url, published, summary: description(item.summary ?? item.description) });
    if (articles.length === maxArticles) break;
  }
  return articles;
}

export function validRssSnapshot(articles) {
  if (!Array.isArray(articles) || !articles.length || articles.length > maxArticles) return false;
  let previous;
  const seen = new Set();
  for (const article of articles) {
    if (!article || typeof article.title !== 'string' || !article.title.trim() ||
      typeof article.url !== 'string' || !httpsUrl(article.url)) return false;
    if (article.summary !== undefined &&
      (typeof article.summary !== 'string' || !article.summary.trim() ||
        Array.from(article.summary).length > maxSummaryLength)) return false;
    const { published } = article;
    if (published !== undefined &&
      (typeof published !== 'string' || !Number.isFinite(Date.parse(published)) ||
        new Date(published).toISOString() !== published)) return false;
    const key = articleKey(article.url);
    if (seen.has(key) || (previous !== undefined && (published ?? '') > previous)) return false;
    seen.add(key);
    previous = published ?? '';
  }
  return true;
}
