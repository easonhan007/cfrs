import sourceList from '../content/rss.json';
import { fetchJson } from './data';
import { icon } from './icons';
import { escape, websiteLink } from './markup';
import { httpsUrl } from './types';
import type { Language } from './types';

export const rssCategories = { technology: '科技', news: '新闻', gadgets: '数码', ai: 'AI' };
export const rssFavoritePrefix = 'rss:';

export interface RssFeed {
  id: string;
  name: string;
  category: keyof typeof rssCategories;
  language: Language;
  website: string;
  url: string;
}

interface Article {
  title: string;
  url: string;
  published?: string;
  summary?: string;
}

export const rssFeeds = new Map((sourceList as RssFeed[]).map((source) => [source.id, source]));

function sourceMeta(feed: RssFeed): string {
  return rssCategories[feed.category] + ' · ' + (feed.language === 'zh' ? '中文' : '英文');
}

export function renderRssFeeds(feeds: RssFeed[], favorite: (feed: RssFeed) => string): string {
  return '<ul class="rss-list">' + feeds.map((feed) =>
    '<li class="rss-row"><button class="show-main rss-source" data-action="rss-open" data-id="' + feed.id +
    '"><span class="rss-source-text"><strong lang="' + feed.language + '" dir="auto">' + escape(feed.name) +
    '</strong><span class="rss-meta">' + sourceMeta(feed) + '</span></span>' +
    '<span class="row-arrow">' + icon('arrow') + '</span></button>' + favorite(feed) + '</li>',
  ).join('') + '</ul>';
}

export function renderRssDetail(feed: RssFeed, favorite: string): string {
  return '<section class="detail rss-view" aria-labelledby="detail-title"><button class="back" data-action="back">' +
    icon('back') + ' 返回列表</button><header class="rss-header"><div class="rss-heading">' +
    '<div class="rss-meta">' + sourceMeta(feed) + '</div><h1 id="detail-title" tabindex="-1" lang="' + feed.language +
    '" dir="auto">' + escape(feed.name) + '</h1></div>' + favorite + '</header>' +
    '<div class="rss-actions"><button class="rss-copy" data-action="rss-copy" data-id="' + feed.id +
    '">复制订阅地址</button>' + websiteLink(feed.website, '来源官网', 'site-link') + '</div>' +
    '<div class="rss-copy-status" role="status"></div>' +
    '<label class="rss-copy-fallback" hidden>订阅地址<input type="text" readonly value="' + escape(feed.url) +
    '"></label><h2 class="rss-articles-heading">最近文章</h2><p id="rss-article-status" role="status"></p>' +
    '<div id="rss-articles" tabindex="-1"></div></section>';
}

export function renderRssArticles(feed: RssFeed, articles: Article[]): string {
  const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium' });
  return '<ul class="rss-list rss-articles">' + articles.map((article) => {
    const date = article.published ? new Date(article.published) : undefined;
    const dateMarkup = date && Number.isFinite(date.getTime())
      ? ' · <time datetime="' + escape(date.toISOString()) + '">' + dateFormat.format(date) + '</time>' : '';
    return '<li><article><h3 lang="' + feed.language + '" dir="auto">' + websiteLink(article.url, article.title, 'rss-article-link') +
      '</h3><p class="rss-meta"><span lang="' + feed.language + '">' + escape(feed.name) + '</span>' + dateMarkup + '</p>' +
      (article.summary ? '<p class="rss-summary" lang="' + feed.language + '" dir="auto">' +
        escape(article.summary) + '</p>' : '') + '</article></li>';
  }).join('') + '</ul>';
}

export async function loadRssArticles(feed: RssFeed): Promise<Article[]> {
  const data = await fetchJson('/rss/' + feed.id + '.json');
  if (!Array.isArray(data)) throw new Error('文章快照无效');
  return data.slice(0, 20).filter((item): item is Article =>
    typeof item?.title === 'string' && item.title.trim() && typeof item.url === 'string' && Boolean(httpsUrl(item.url)) &&
    (item.published === undefined || typeof item.published === 'string') &&
    (item.summary === undefined || typeof item.summary === 'string'),
  );
}

export async function copyRssUrl(feed: RssFeed, view: HTMLElement) {
  const status = view.querySelector<HTMLElement>('.rss-copy-status');
  const fallback = view.querySelector<HTMLElement>('.rss-copy-fallback');
  const input = fallback?.querySelector('input');
  if (!status || !fallback || !input) return;
  try {
    await navigator.clipboard.writeText(feed.url);
    fallback.hidden = true;
    status.textContent = '已复制订阅地址。';
  } catch {
    if (!status.isConnected) return;
    status.textContent = '请手动复制下方订阅地址。';
    fallback.hidden = false;
    input.focus();
    input.select();
  }
}
