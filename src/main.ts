import './style.css';
import './eink.css';
import './rss.css';
import { fetchJson } from './data';
import { icon } from './icons';
import { escape, websiteLink } from './markup';
import { Player } from './player';
import {
  copyRssUrl, loadRssArticles, renderRssArticles, renderRssDetail, renderRssFeeds,
  rssCategories, rssFavoritePrefix, rssFeeds,
} from './rss';
import type { RssFeed } from './rss';
import { genres } from './types';
import type { Episode, Kind, Show, Track } from './types';

type Tab = Kind | 'rss';
type Detail = { kind: 'podcast' | 'rss'; id: string };

const view = document.querySelector<HTMLElement>('#view')!;
const playerBar = document.querySelector<HTMLElement>('#player')!;
const themeButton = document.querySelector<HTMLButtonElement>('.theme-toggle')!;
const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!;
const catalog = new Map<string, Show>();
const episodesCache = new Map<string, Episode[]>();

function readFavorites(): Set<string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem('earwave-favorites') ?? '[]');
    if (Array.isArray(value)) return new Set(value.filter((key) => typeof key === 'string'));
  } catch {
    // Storage is optional.
  }
  return new Set();
}

const favorites = readFavorites();
const state = { kind: 'podcast' as Tab, language: '', genre: '', query: '', saved: false, detail: undefined as Detail | undefined };
let browseScroll = 0;
let catalogStatus: 'loading' | 'ready' | 'error' = 'loading';
let requestId = 0;
let currentDetail: Episode[] | undefined;
const player = new Player(document.querySelector<HTMLElement>('#audio-host')!, (structural) => {
  if (structural) renderPlayer();
  else renderClock();
});

function label(show: Show): string {
  return genres[show.kind][show.genre] ?? '';
}

themeButton.setAttribute('aria-pressed', String(document.documentElement.dataset.theme === 'eink'));

themeButton.addEventListener('click', () => {
  const root = document.documentElement;
  const eink = root.dataset.theme !== 'eink';
  if (eink) root.dataset.theme = 'eink';
  else delete root.dataset.theme;
  themeButton.setAttribute('aria-pressed', String(eink));
  themeColor.content = eink ? '#fff' : '#f7f4ed';
  try {
    localStorage.setItem('cfrs-theme', eink ? 'eink' : 'color');
  } catch {
    // The theme can still be changed for this visit.
  }
});

function artwork(show: Show, size = ''): string {
  const codes: Record<string, string> = {
    comedy: '◕', knowledge: '✦', stories: '❋', news: '╱', classical: '◈',
    jazz: '✺', pop: '♪', general: '▰',
  };
  const shortName = show.language === 'zh'
    ? (show.name.match(/[\u3400-\u9fff]/gu) ?? []).slice(0, 2).join('')
    : show.name.split(/\s+/).filter((word) => word.length > 1).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
  return '<span class="cover ' + show.genre + ' ' + size + '" aria-hidden="true"><i>' +
    (codes[show.genre] ?? '♫') + '</i><b>' + escape(shortName || show.name.slice(0, 2)) + '</b></span>';
}

function favoriteButton(id: string, name: string): string {
  const isSaved = favorites.has(id);
  return '<button class="favorite icon-button" data-action="favorite" data-id="' + escape(id) +
    '" aria-label="' + escape((isSaved ? '取消收藏 ' : '收藏 ') + name) +
    '" aria-pressed="' + isSaved + '">' + icon('heart') + '</button>';
}

function rssFavoriteButton(feed: RssFeed): string {
  return favoriteButton(rssFavoritePrefix + feed.id, feed.name);
}

function syncUi() {
  document.querySelectorAll<HTMLButtonElement>('.tabs button').forEach((button) => {
    button.setAttribute('aria-pressed', String(!state.saved && button.dataset.value === state.kind));
  });
  const saved = document.querySelector<HTMLButtonElement>('.saved')!;
  saved.setAttribute('aria-pressed', String(state.saved));
  document.querySelector('#saved-count')!.textContent = favorites.size ? ' ' + favorites.size : '';
  document.querySelector('#saved-icon')!.innerHTML = icon('heart');
}

function feature(): string {
  const isRadio = state.kind === 'radio';
  const show = catalog.get(isRadio ? 'jazz24' : 'xiexing');
  if (!show) return '';
  const title = isRadio ? '跟着爵士入夜' : '今天，听点有意思的';
  const description = isRadio ? 'Jazz24 · 来自西雅图的爵士广播' : '谐星聊天会 · 喜剧演员的现场闲聊';
  return '<section class="hero"><div class="hero-copy"><span class="hero-label"><i></i>' +
    (isRadio ? '音乐电台' : '精选播客') + '</span><h1><span class="hero-headline">' + title +
    '</span><span class="hero-show-title">' + escape(show.name) + '</span></h1><p>' + description +
    '</p><button class="hero-cta" data-action="' + (isRadio ? 'radio' : 'details') + '" data-id="' + show.id + '">' +
    icon(isRadio ? 'play' : 'mic') + (isRadio ? '收听 Jazz24' : '查看节目') +
    '</button></div><div class="record" aria-hidden="true"><div class="record-center"><i></i></div></div>' +
    '<div class="orbit orbit-one" aria-hidden="true"></div><div class="orbit orbit-two" aria-hidden="true"></div></section>';
}

function chips(): string {
  const categories = state.kind === 'rss' ? rssCategories : genres[state.kind];
  return [['', '全部'], ...Object.entries(categories)].map(([key, name]) =>
    '<button class="chip" data-action="genre" data-value="' + key + '" aria-pressed="' +
    (state.genre === key) + '">' + name + '</button>',
  ).join('');
}

function catalogStatusMarkup(): string {
  return catalogStatus === 'error'
    ? '<p class="empty" role="status">节目清单暂时无法加载。 ' +
      '<button class="text-action" data-action="catalog-retry">重试</button></p>'
    : '<p class="loading" role="status">正在加载节目清单…</p>';
}

function renderBrowse() {
  currentDetail = undefined;
  syncUi();
  const rss = state.kind === 'rss' && !state.saved;
  if (!rss && !state.saved && catalogStatus !== 'ready') {
    view.innerHTML = catalogStatusMarkup();
    return;
  }
  const heading = state.saved ? '我的收藏' : rss ? 'RSS 订阅' : state.kind === 'podcast' ? '发现播客' : '发现电台';
  const titleTag = rss ? 'h1' : 'h2';
  const searchLabel = state.saved ? '搜索收藏名称' : rss ? '搜索订阅源' : '搜索节目名称';
  view.innerHTML = (!state.saved && !rss ? feature() : '') +
    '<section class="catalog' + (rss ? ' rss-view' : '') + '" aria-labelledby="catalog-title">' +
    '<div class="catalog-intro"><' + titleTag + ' id="catalog-title">' + heading + '</' + titleTag +
    '><span id="result-count" aria-live="polite"></span></div><div class="toolbar">' +
    '<label class="search">' + icon('search') + '<input id="search" type="search" placeholder="' + searchLabel +
    '" aria-label="' + searchLabel + '" value="' + escape(state.query) + '" autocomplete="off"></label>' +
    '<label class="language"><span class="sr-only">内容语言</span><select id="language">' +
    [['', '全部语言'], ['zh', '中文'], ['en', '英文']].map(([value, display]) =>
      '<option value="' + value + '"' + (state.language === value ? ' selected' : '') + '>' + display + '</option>',
    ).join('') + '</select></label></div>' +
    (state.saved ? '' : '<div class="genres" role="group" aria-label="' + (rss ? '订阅分类' : '节目分类') + '">' + chips() + '</div>') +
    '<div id="results"></div></section>';
  renderResults();
}

function renderResults() {
  const count = view.querySelector('#result-count');
  const results = view.querySelector('#results');
  if (!count || !results) return;
  const query = state.query.trim().toLocaleLowerCase();
  const matchesFilters = (entry: { language: string; name: string }, category: string) =>
    (!state.language || entry.language === state.language) &&
    (state.saved || !state.genre || category === state.genre) && entry.name.toLocaleLowerCase().includes(query);
  const rss = state.kind === 'rss' && !state.saved;
  const feeds = rss || state.saved ? [...rssFeeds.values()].filter((feed) =>
    (!state.saved || favorites.has(rssFavoritePrefix + feed.id)) && matchesFilters(feed, feed.category),
  ) : [];
  const shows = rss ? [] : [...catalog.values()].filter((show) =>
    (state.saved ? favorites.has(show.id) : show.kind === state.kind) && matchesFilters(show, show.genre),
  );
  const total = feeds.length + shows.length;
  count.textContent = total + (rss ? ' 个订阅源' : state.saved ? ' 项收藏' : ' 个节目');
  let markup = '';
  if (feeds.length) {
    markup += (state.saved ? '<h3 class="saved-heading">RSS 订阅</h3>' : '') + renderRssFeeds(feeds, rssFavoriteButton);
  }
  if (shows.length) {
    markup += (state.saved ? '<h3 class="saved-heading">播客与电台</h3>' : '') + renderShowList(shows);
  }
  if (state.saved && catalogStatus !== 'ready') markup += catalogStatusMarkup();
  if (!markup) {
    const message = state.saved && !favorites.size ? '收藏的播客、电台和 RSS 订阅会出现在这里。'
      : '没有找到符合条件的' + (rss ? '订阅源' : state.saved ? '收藏' : '节目') + '。';
    markup = '<p class="empty">' + message + '</p>';
  }
  results.innerHTML = markup;
}

function renderShowList(shows: Show[]): string {
  return '<ul class="show-list">' + shows.map((show) => {
    const action = show.kind === 'podcast' ? 'details' : 'radio';
    return '<li class="show-row"><button class="show-main" data-action="' + action + '" data-id="' + show.id +
      '">' + artwork(show) + '<span class="show-text"><strong dir="auto">' + escape(show.name) +
      '</strong><span class="meta">' + label(show) + ' <i></i> ' +
      (show.language === 'zh' ? '中文' : '英文') +
      '</span></span><span class="row-arrow">' + icon(show.kind === 'radio' ? 'play' : 'arrow') +
      '</span></button>' + favoriteButton(show.id, show.name) + '</li>';
  }).join('') + '</ul>';
}

function updateFavorite(id: string, name: string, button: HTMLButtonElement) {
  if (favorites.has(id)) favorites.delete(id);
  else favorites.add(id);
  try {
    localStorage.setItem('earwave-favorites', JSON.stringify([...favorites]));
  } catch {
    // In the current session the favorite still works.
  }
  syncUi();
  if (state.saved && !state.detail) renderResults();
  else {
    const isSaved = favorites.has(id);
    button.setAttribute('aria-pressed', String(isSaved));
    button.setAttribute('aria-label', (isSaved ? '取消收藏 ' : '收藏 ') + name);
  }
}

function timeText(seconds: number): string {
  if (!Number.isFinite(seconds)) return '–:––';
  const whole = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const tail = (whole % 60).toString().padStart(2, '0');
  return hours ? hours + ':' + minutes.toString().padStart(2, '0') + ':' + tail : minutes + ':' + tail;
}

function renderDetail(show: Show, status: string, retry = false) {
  syncUi();
  view.innerHTML = '<section class="detail"><button class="back" data-action="back">' +
    icon('back') + ' 返回列表</button><div class="detail-hero">' + artwork(show, 'cover-large') +
    '<div><div class="meta">' + label(show) + ' <i></i> ' + (show.language === 'zh' ? '中文' : '英文') +
    '</div><h1 id="detail-title" tabindex="-1">' + escape(show.name) + '</h1>' +
    websiteLink(show.website, '节目官网', 'site-link') + '</div>' + favoriteButton(show.id, show.name) +
    '</div><div class="catalog-intro"><h2>最近单集</h2>' +
    (currentDetail ? '<span>' + currentDetail.length + ' 集</span>' : '') + '</div><div id="episodes">' +
    (status ? '<div class="empty" role="status">' + status + (retry
      ? ' <button class="text-action" data-action="details" data-id="' + show.id + '">重新加载</button>' : '') + '</div>'
      : renderEpisodes(show)) + '</div></section>';
}

function renderEpisodes(show: Show): string {
  const formatter = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', year: 'numeric' });
  return '<ul class="episodes">' + (currentDetail ?? []).map((episode) => {
    const date = new Date(episode.published);
    const pieces = [
      Number.isFinite(date.getTime()) ? formatter.format(date) : '',
      episode.seconds ? Math.max(1, Math.round(episode.seconds / 60)) + ' 分钟' : '',
      player.progress(show.id + '/' + episode.id) ? '可续听' : '',
    ].filter(Boolean).map(escape).join(' <i></i> ');
    return '<li><button class="episode-row" data-action="episode" data-id="' + show.id +
      '" data-episode="' + escape(episode.id) + '"><span class="episode-copy"><strong dir="auto">' +
      escape(episode.title) + '</strong><span class="meta">' + pieces +
      '</span></span><span class="episode-play">' + icon('play') + '</span></button></li>';
  }).join('') + '</ul>';
}

async function openDetail(show: Show, moveFocus = true) {
  if (!state.detail) browseScroll = window.scrollY;
  state.detail = { kind: 'podcast', id: show.id };
  const id = ++requestId;
  currentDetail = episodesCache.get(show.id);
  renderDetail(show, currentDetail ? '' : '正在加载节目单…');
  if (moveFocus) {
    window.scrollTo(0, 0);
    document.querySelector<HTMLElement>('#detail-title')?.focus({ preventScroll: true });
  }
  if (currentDetail) return;
  try {
    const data = await fetchJson('/episodes/' + show.id + '.json');
    if (!Array.isArray(data) || !data.length) throw new Error('节目单为空');
    const episodes = data.slice(0, 20) as Episode[];
    episodesCache.set(show.id, episodes);
    if (id !== requestId) return;
    currentDetail = episodes;
    renderDetail(show, '');
  } catch {
    if (id === requestId) renderDetail(show, '节目单暂时无法加载。', true);
  }
}

async function openRssDetail(feed: RssFeed) {
  const opening = state.detail?.kind !== 'rss' || state.detail.id !== feed.id;
  if (opening) {
    browseScroll = window.scrollY;
    state.detail = { kind: 'rss', id: feed.id };
    view.innerHTML = renderRssDetail(feed, rssFavoriteButton(feed));
    window.scrollTo(0, 0);
    view.querySelector<HTMLElement>('#detail-title')?.focus({ preventScroll: true });
  }

  const target = view.querySelector<HTMLElement>('#rss-articles')!;
  const status = view.querySelector<HTMLElement>('#rss-article-status')!;
  if (!opening) target.focus({ preventScroll: true });
  const id = ++requestId;
  target.innerHTML = '';
  status.className = 'loading';
  status.textContent = '正在加载文章…';
  try {
    const articles = await loadRssArticles(feed);
    if (id !== requestId) return;
    status.className = articles.length ? 'sr-only' : 'empty';
    status.textContent = articles.length ? '已加载 ' + articles.length + ' 篇文章。' : '这个订阅源暂无文章。';
    if (articles.length) target.innerHTML = renderRssArticles(feed, articles);
  } catch {
    if (id !== requestId) return;
    status.className = 'empty';
    status.textContent = '文章暂时无法加载。';
    target.innerHTML = '<button class="text-action" data-action="rss-retry" data-id="' + feed.id + '">重新加载</button>';
  }
}

function renderPlayer() {
  document.body.classList.toggle('has-player', Boolean(player.track));
  playerBar.hidden = !player.track;
  const track = player.track;
  if (!track) return;
  const active = player.status === 'playing' || player.status === 'loading';
  const error = player.status === 'error';
  const caption = player.status === 'loading' ? '正在连接音频…' : player.message || (player.isLive ? '直播 · ' : '') + track.show.name;
  const control = (action: string, title: string, mark: string, alternate = '') =>
    '<button class="player-control ' + alternate + '" data-action="' + action + '" aria-label="' + title + '">' + mark + '</button>';
  playerBar.innerHTML = '<div class="player-inner"><div class="player-main">' + artwork(track.show) +
    '<div class="player-info"><strong dir="auto">' + escape(track.title) + '</strong><span role="status">' +
    escape(caption) + '</span></div><div class="player-buttons">' +
    (player.isLive || error ? '' : control('rewind', '后退 15 秒', '−15', 'secondary')) +
    control('toggle', error ? '重试播放' : active ? '暂停' : '播放', icon(error ? 'retry' : active ? 'pause' : 'play'), 'main-control') +
    (player.isLive
      ? control('retry', '重新连接电台', icon('retry'), 'secondary')
      : error ? '' : control('forward', '前进 15 秒', '+15', 'secondary') +
        control('speed', '播放速度 ' + player.rate + ' 倍', player.rate + '×', 'secondary speed')) +
    control('close', '关闭播放器', icon('close'), 'close-player') + '</div></div>' +
    (error ? '<div class="player-error">' + websiteLink(track.website, '去节目官网') + '</div>' :
      player.isLive ? '' : '<div class="timebar"><span id="time-current"></span><input type="range" id="seek" ' +
      'min="0" max="1" value="0" step="0.1" aria-label="播放进度"><span id="time-duration"></span></div>') + '</div>';
  renderClock();
}

function renderClock() {
  const seek = document.querySelector<HTMLInputElement>('#seek');
  if (!seek) return;
  const duration = player.duration;
  seek.disabled = !Number.isFinite(duration) || duration <= 0;
  seek.max = seek.disabled ? '1' : String(duration);
  if (document.activeElement !== seek) seek.value = seek.disabled ? '0' : String(player.time);
  seek.setAttribute('aria-valuetext', timeText(player.time));
  document.querySelector('#time-current')!.textContent = timeText(player.time);
  document.querySelector('#time-duration')!.textContent = seek.disabled ? '–:––' : timeText(duration);
}

function showTrack(show: Show, episode?: Episode): Track {
  return {
    key: episode ? show.id + '/' + episode.id : show.id,
    show,
    title: episode?.title ?? show.name,
    website: episode?.website ?? show.website,
    sources: episode ? [episode.audio] : show.sources ?? [],
  };
}

function switchBrowse(kind: Tab, saved: boolean) {
  Object.assign(state, { kind, language: '', genre: '', query: '', detail: undefined, saved });
  requestId++;
  renderBrowse();
  window.scrollTo(0, 0);
}

document.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-action]');
  if (!button) return;
  const { action, id, value, episode } = button.dataset;
  const show = id ? catalog.get(id) : undefined;
  if (action === 'home') switchBrowse('podcast', false);
  if (action === 'saved') switchBrowse(state.kind, !state.saved);
  if (action === 'tab' && (value === 'podcast' || value === 'radio' || value === 'rss')) switchBrowse(value, false);
  if (action === 'genre' && value !== undefined) {
    state.genre = value;
    view.querySelectorAll('.chip').forEach((chip) => chip.setAttribute('aria-pressed', String(chip === button)));
    renderResults();
  }
  if (action === 'favorite' && id) {
    const entry = id.startsWith(rssFavoritePrefix) ? rssFeeds.get(id.slice(rssFavoritePrefix.length)) : show;
    if (entry) updateFavorite(id, entry.name, button);
  }
  if (action === 'details' && show) void openDetail(show, !state.detail);
  if (id && (action === 'rss-open' || action === 'rss-retry' || action === 'rss-copy')) {
    const feed = rssFeeds.get(id);
    if (feed) {
      if (action === 'rss-copy') void copyRssUrl(feed, view);
      else void openRssDetail(feed);
    }
  }
  if (action === 'back' && state.detail) {
    const { kind, id: previous } = state.detail;
    const openAction = kind === 'rss' ? 'rss-open' : 'details';
    state.detail = undefined;
    requestId++;
    renderBrowse();
    window.scrollTo(0, browseScroll);
    view.querySelector<HTMLElement>('[data-action="' + openAction + '"][data-id="' + previous + '"]')
      ?.focus({ preventScroll: true });
  }
  if (action === 'radio' && show) {
    if (player.track?.key === show.id) player.resume();
    else player.start(showTrack(show));
  }
  if (action === 'episode' && show) {
    const chosen = currentDetail?.find((item) => item.id === episode);
    if (!chosen) return;
    const track = showTrack(show, chosen);
    if (player.track?.key === track.key) player.resume();
    else player.start(track);
  }
  if (action === 'toggle') player.resume();
  if (action === 'retry') player.retry();
  if (action === 'rewind') player.seek(player.time - 15);
  if (action === 'forward') player.seek(player.time + 15);
  if (action === 'speed') player.cycleRate();
  if (action === 'close') player.stop();
  if (action === 'catalog-retry') void initialize();
});

view.addEventListener('input', (event) => {
  const element = event.target as HTMLInputElement;
  if (element.id === 'search') {
    state.query = element.value;
    renderResults();
  }
});
document.addEventListener('change', (event) => {
  const element = event.target as HTMLInputElement | HTMLSelectElement;
  if (element.id === 'language') {
    state.language = element.value;
    renderResults();
  }
  if (element.id === 'seek') player.seek(Number(element.value));
});
playerBar.addEventListener('input', (event) => {
  const element = event.target as HTMLInputElement;
  if (element.id === 'seek') {
    const time = timeText(Number(element.value));
    document.querySelector('#time-current')!.textContent = time;
    element.setAttribute('aria-valuetext', time);
  }
});

function updateCatalogView() {
  syncUi();
  if (state.detail) return;
  if (state.saved && view.querySelector('#results')) renderResults();
  else if (state.saved || state.kind !== 'rss') renderBrowse();
}

async function initialize() {
  catalogStatus = 'loading';
  updateCatalogView();
  try {
    const shows = await fetchJson('/catalog.json') as Show[];
    if (!Array.isArray(shows) || !shows.length) throw new Error('节目清单为空');
    catalog.clear();
    for (const show of shows) catalog.set(show.id, show);
    for (const id of favorites) {
      const known = id.startsWith(rssFavoritePrefix) ? rssFeeds.has(id.slice(rssFavoritePrefix.length)) : catalog.has(id);
      if (!known) favorites.delete(id);
    }
    catalogStatus = 'ready';
  } catch {
    catalogStatus = 'error';
  }
  updateCatalogView();
}

void initialize();
