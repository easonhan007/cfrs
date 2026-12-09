import './style.css';
import './eink.css';
import { icon } from './icons';
import { Player } from './player';
import { genres, httpsUrl } from './types';
import type { Episode, Kind, Show, Track } from './types';

const view = document.querySelector<HTMLElement>('#view')!;
const playerBar = document.querySelector<HTMLElement>('#player')!;
const listRegion = document.querySelector<HTMLElement>('#main')!;
const themeButton = document.querySelector<HTMLButtonElement>('.theme-toggle')!;
const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!;
const catalog = new Map<string, Show>();
const episodesCache = new Map<string, Episode[]>();
const escape = (text: string) => text.replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]!);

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
const state = { kind: 'podcast' as Kind, language: '', genre: '', query: '', saved: false, show: '' };
let browseScroll = 0;
let catalogLoaded = false;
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

function websiteLink(url: string, title: string, className = ''): string {
  const safe = httpsUrl(url);
  return safe ? '<a class="' + className + '" href="' + escape(safe) +
    '" target="_blank" rel="noopener noreferrer">' + escape(title) + ' ' + icon('external') + '</a>' : '';
}

function favoriteButton(show: Show): string {
  const isSaved = favorites.has(show.id);
  return '<button class="favorite icon-button" data-action="favorite" data-id="' + show.id +
    '" aria-label="' + escape((isSaved ? '取消收藏 ' : '收藏 ') + show.name) +
    '" aria-pressed="' + isSaved + '">' + icon('heart') + '</button>';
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
  return [['', '全部'], ...Object.entries(genres[state.kind])].map(([key, name]) =>
    '<button class="chip" data-action="genre" data-value="' + key + '" aria-pressed="' +
    (state.genre === key) + '">' + name + '</button>',
  ).join('');
}

function renderBrowse() {
  currentDetail = undefined;
  syncUi();
  if (!catalogLoaded) return;
  const heading = state.saved ? '我的收藏' : state.kind === 'podcast' ? '发现播客' : '发现电台';
  view.innerHTML = (!state.saved ? feature() : '') +
    '<section class="catalog" aria-labelledby="catalog-title"><div class="catalog-intro"><h2 id="catalog-title">' +
    heading + '</h2><span id="result-count" aria-live="polite"></span></div><div class="toolbar">' +
    '<label class="search">' + icon('search') + '<input id="search" type="search" placeholder="搜索节目名称" ' +
    'aria-label="搜索节目名称" value="' + escape(state.query) + '" autocomplete="off"></label>' +
    '<label class="language"><span class="sr-only">节目语言</span><select id="language">' +
    [['', '全部语言'], ['zh', '中文'], ['en', '英文']].map(([value, display]) =>
      '<option value="' + value + '"' + (state.language === value ? ' selected' : '') + '>' + display + '</option>',
    ).join('') + '</select></label></div>' +
    (state.saved ? '' : '<div class="genres" aria-label="节目分类">' + chips() + '</div>') +
    '<div id="results"></div></section>';
  renderResults();
}

function renderResults() {
  const entries = [...catalog.values()].filter((show) => {
    if (state.saved ? !favorites.has(show.id) : show.kind !== state.kind) return false;
    if (state.language && show.language !== state.language) return false;
    if (!state.saved && state.genre && show.genre !== state.genre) return false;
    return show.name.toLocaleLowerCase().includes(state.query.trim().toLocaleLowerCase());
  });
  document.querySelector('#result-count')!.textContent = entries.length + ' 个节目';
  document.querySelector('#results')!.innerHTML = entries.length
    ? '<ul class="show-list">' + entries.map((show) => {
      const action = show.kind === 'podcast' ? 'details' : 'radio';
      return '<li class="show-row"><button class="show-main" data-action="' + action + '" data-id="' + show.id +
        '">' + artwork(show) + '<span class="show-text"><strong dir="auto">' + escape(show.name) +
        '</strong><span class="meta">' + label(show) + ' <i></i> ' +
        (show.language === 'zh' ? '中文' : '英文') +
        '</span></span><span class="row-arrow">' + icon(show.kind === 'radio' ? 'play' : 'arrow') +
        '</span></button>' + favoriteButton(show) + '</li>';
    }).join('') + '</ul>'
    : '<p class="empty">' + (state.saved && !favorites.size ? '收藏的播客和电台会出现在这里。' : '没有找到符合条件的节目。') + '</p>';
}

function updateFavorite(show: Show, button: HTMLButtonElement) {
  if (favorites.has(show.id)) favorites.delete(show.id);
  else favorites.add(show.id);
  try {
    localStorage.setItem('earwave-favorites', JSON.stringify([...favorites]));
  } catch {
    // In the current session the favorite still works.
  }
  syncUi();
  if (state.saved && !state.show) renderResults();
  else {
    const isSaved = favorites.has(show.id);
    button.setAttribute('aria-pressed', String(isSaved));
    button.setAttribute('aria-label', (isSaved ? '取消收藏 ' : '收藏 ') + show.name);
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
    websiteLink(show.website, '节目官网', 'site-link') + '</div>' + favoriteButton(show) +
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
  if (!state.show) browseScroll = window.scrollY;
  state.show = show.id;
  const id = ++requestId;
  currentDetail = episodesCache.get(show.id);
  renderDetail(show, currentDetail ? '' : '正在加载节目单…');
  if (moveFocus) {
    window.scrollTo({ top: 0, behavior: 'instant' });
    document.querySelector<HTMLElement>('#detail-title')?.focus({ preventScroll: true });
  }
  if (currentDetail) return;
  try {
    const response = await fetch('/episodes/' + show.id + '.json', { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('节目单不可用');
    const data: unknown = await response.json();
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

function switchBrowse(kind: Kind, saved: boolean) {
  Object.assign(state, { kind, language: '', genre: '', query: '', show: '', saved });
  requestId++;
  renderBrowse();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

document.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-action]');
  if (!button) return;
  const { action, id, value, episode } = button.dataset;
  const show = id ? catalog.get(id) : undefined;
  if (action === 'home') switchBrowse('podcast', false);
  if (action === 'saved') switchBrowse(state.kind, !state.saved);
  if (action === 'tab' && (value === 'podcast' || value === 'radio')) switchBrowse(value, false);
  if (action === 'genre' && value !== undefined) {
    state.genre = value;
    view.querySelectorAll('.chip').forEach((chip) => chip.setAttribute('aria-pressed', String(chip === button)));
    renderResults();
  }
  if (action === 'favorite' && show) updateFavorite(show, button);
  if (action === 'details' && show) void openDetail(show, !state.show);
  if (action === 'back') {
    const prev = state.show;
    state.show = '';
    requestId++;
    renderBrowse();
    window.scrollTo({ top: browseScroll, behavior: 'instant' });
    view.querySelector<HTMLElement>('.show-main[data-id="' + prev + '"]')?.focus({ preventScroll: true });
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

async function initialize() {
  syncUi();
  view.innerHTML = '<p class="loading" role="status">正在加载节目清单…</p>';
  try {
    const response = await fetch('/catalog.json', { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('节目清单不可用');
    const shows: Show[] = await response.json();
    if (!Array.isArray(shows) || !shows.length) throw new Error('节目清单为空');
    catalog.clear();
    for (const show of shows) catalog.set(show.id, show);
    for (const id of favorites) {
      if (!catalog.has(id)) favorites.delete(id);
    }
    catalogLoaded = true;
    renderBrowse();
  } catch {
    view.innerHTML = '<p class="empty" role="status">节目清单暂时无法加载。 ' +
      '<button class="text-action" data-action="catalog-retry">重试</button></p>';
  }
}

void initialize();
