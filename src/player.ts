import type Hls from 'hls.js';
import type { Source, Track } from './types';
import { httpsUrl } from './types';

type Status = 'loading' | 'playing' | 'paused' | 'error';
type Listener = (structural: boolean) => void;
type HlsConstructor = typeof Hls;
type WindowWithHls = Window & { Hls?: HlsConstructor };

interface Vendor {
  fallback: string;
  selected: string | null;
  integrity: string;
  origin: string | null;
}

let engine: Promise<HlsConstructor> | undefined;

function hlsScript(url: string, integrity: string, deadline: number): Promise<HlsConstructor> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const finish = (error?: Error) => {
      clearTimeout(timer);
      script.onload = null;
      script.onerror = null;
      script.remove();
      const constructor = (window as WindowWithHls).Hls;
      if (error || !constructor) reject(error ?? new Error('播放器缺少 HLS 支持'));
      else resolve(constructor);
    };
    const timer = window.setTimeout(() => finish(new Error('HLS 加载超时')), deadline);
    script.integrity = integrity;
    script.crossOrigin = 'anonymous';
    script.onload = () => finish();
    script.onerror = () => finish(new Error('HLS 加载失败'));
    script.src = url;
    document.head.append(script);
  });
}

async function loadHls(): Promise<HlsConstructor> {
  const response = await fetch('/vendor/config.json', { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('缺少 HLS 播放器文件');
  const config: Vendor = await response.json();
  const primary = config.origin === location.origin ? httpsUrl(config.selected ?? undefined) : undefined;
  if (primary) {
    try {
      return await hlsScript(primary, config.integrity, 2000);
    } catch {
      // The deployment contains the exact same version for automatic recovery.
    }
  }
  if (!/^\/vendor\/hls-[\d.]+\.min\.js$/.test(config.fallback)) throw new Error('无效的播放器文件');
  return hlsScript(config.fallback, config.integrity, 8000);
}

function getHls(): Promise<HlsConstructor> {
  engine ??= loadHls().catch((error) => {
    engine = undefined;
    throw error;
  });
  return engine;
}

function restoreProgress(): Record<string, number> {
  try {
    const stored = JSON.parse(localStorage.getItem('earwave-progress') ?? '{}');
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) return stored;
  } catch {
    // Playback is still available without storage.
  }
  return {};
}

export class Player {
  track?: Track;
  status: Status = 'paused';
  message = '';
  private audio?: HTMLAudioElement;
  private hls?: Hls;
  private generation = 0;
  private timeout?: number;
  private speed = 1;
  private checkpoints = restoreProgress();
  private persistedAt = 0;

  constructor(private host: HTMLElement, private notify: Listener) {
    window.addEventListener('pagehide', () => this.save(true));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.save(true);
    });
  }

  get time() { return this.audio?.currentTime ?? 0; }
  get duration() { return this.audio?.duration ?? 0; }
  get rate() { return this.speed; }
  get isLive() { return this.track?.show.kind === 'radio'; }
  progress(key: string): number {
    const value = this.checkpoints[key];
    return Number.isFinite(value) && value > 0 ? value : 0;
  }

  start(track: Track) {
    this.save(true);
    this.track = track;
    this.mediaSession();
    this.open(0);
  }

  retry() {
    this.save(true);
    if (this.track) this.open(0);
  }

  toggle() {
    if (this.status === 'error') return this.retry();
    if (!this.audio) return;
    if (this.status === 'loading' || !this.audio.paused) {
      if (this.status === 'loading' || this.isLive) {
        this.save(true);
        this.closeAudio();
        this.report('paused');
      } else this.audio.pause();
    } else {
      if (!this.audio.src) return this.retry();
      void this.play(this.audio, this.generation);
    }
  }

  resume() {
    if (this.audio) this.toggle();
    else this.retry();
  }

  seek(time: number) {
    if (!this.audio || this.isLive || !Number.isFinite(this.duration) || this.duration <= 0) return;
    this.audio.currentTime = Math.min(this.duration, Math.max(0, time));
    this.save(true);
    this.notify(false);
  }

  cycleRate() {
    const rates = [1, 1.25, 1.5, 1.75, 2, 0.75];
    this.speed = rates[(rates.indexOf(this.speed) + 1) % rates.length];
    if (this.audio && !this.isLive) this.audio.playbackRate = this.speed;
    this.notify(true);
  }

  stop() {
    this.save(true);
    this.closeAudio();
    this.track = undefined;
    this.mediaSession();
    this.report('paused');
  }

  private closeAudio() {
    this.generation++;
    clearTimeout(this.timeout);
    this.hls?.destroy();
    this.hls = undefined;
    const current = this.audio;
    this.audio = undefined;
    if (current) {
      current.pause();
      current.removeAttribute('src');
      current.load();
      current.remove();
    }
  }

  private report(status: Status, message = '') {
    this.status = status;
    this.message = message;
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = status === 'playing' ? 'playing' : this.track ? 'paused' : 'none';
    }
    this.notify(true);
  }

  private open(index: number, allowNative = true) {
    this.closeAudio();
    const track = this.track;
    const source = track?.sources[index];
    if (!source || !httpsUrl(source.url)) {
      this.report('error', '音频源暂时无法播放');
      return;
    }

    const audio = document.createElement('audio');
    audio.preload = 'none';
    audio.playbackRate = this.isLive ? 1 : this.speed;
    const nativeHls = allowNative && source.format === 'hls' &&
      Boolean(audio.canPlayType('application/vnd.apple.mpegurl'));
    this.audio = audio;
    this.host.append(audio);
    const token = this.generation;
    const isCurrent = () => token === this.generation;
    const fail = () => {
      if (!isCurrent()) return;
      if (nativeHls) this.open(index, false);
      else if (track.sources[index + 1]) this.open(index + 1);
      else {
        this.save(true);
        this.closeAudio();
        this.report('error', '音频源暂时无法播放');
      }
    };
    const watch = () => {
      clearTimeout(this.timeout);
      this.timeout = window.setTimeout(fail, 15000);
    };
    audio.addEventListener('loadedmetadata', () => {
      if (!isCurrent() || this.isLive) return;
      const resume = this.progress(track.key);
      if (Number.isFinite(audio.duration) && resume < audio.duration - 3) audio.currentTime = resume;
      this.notify(false);
    });
    audio.addEventListener('durationchange', () => { if (isCurrent()) this.notify(false); });
    audio.addEventListener('timeupdate', () => {
      if (!isCurrent()) return;
      this.save(false);
      this.notify(false);
    });
    audio.addEventListener('playing', () => {
      if (!isCurrent()) return;
      clearTimeout(this.timeout);
      this.report('playing');
    });
    audio.addEventListener('pause', () => {
      if (!isCurrent()) return;
      clearTimeout(this.timeout);
      this.save(true);
      this.report('paused');
    });
    audio.addEventListener('waiting', () => { if (isCurrent() && !audio.paused) watch(); });
    audio.addEventListener('ended', () => {
      if (!isCurrent()) return;
      if (this.isLive) return fail();
      delete this.checkpoints[track.key];
      this.persist();
      this.report('paused', '本集已播完');
    });
    audio.addEventListener('error', fail);
    this.report('loading');
    watch();
    void this.loadSource(source, audio, token, nativeHls, fail);
  }

  private async loadSource(source: Source, audio: HTMLAudioElement, token: number, nativeHls: boolean, fail: () => void) {
    try {
      if (source.format !== 'hls' || nativeHls) {
        audio.src = source.url;
        await this.play(audio, token, fail);
        return;
      }
      const constructor = await getHls();
      if (token !== this.generation) return;
      if (!constructor.isSupported()) return fail();
      const hls = new constructor({ lowLatencyMode: false });
      this.hls = hls;
      hls.on(constructor.Events.ERROR, (_event, data) => { if (data.fatal) fail(); });
      hls.once(constructor.Events.MANIFEST_PARSED, () => { void this.play(audio, token, fail); });
      hls.loadSource(source.url);
      hls.attachMedia(audio);
    } catch {
      fail();
    }
  }

  private async play(audio: HTMLAudioElement, token: number, fail?: () => void) {
    if (token !== this.generation) return;
    try {
      await audio.play();
    } catch (error) {
      if (token !== this.generation) return;
      if (error instanceof DOMException && error.name === 'NotAllowedError') {
        clearTimeout(this.timeout);
        this.report('paused', '轻点播放继续');
      } else if (fail) fail();
      else {
        this.closeAudio();
        this.report('error', '音频源暂时无法播放');
      }
    }
  }

  private save(force: boolean) {
    if (!this.track || !this.audio || this.isLive || !Number.isFinite(this.duration) || this.duration <= 0) return;
    if (this.audio.ended) return;
    const time = Math.floor(this.time);
    if (time >= 3 && time < this.duration - 2) this.checkpoints[this.track.key] = time;
    else delete this.checkpoints[this.track.key];
    if (force || Date.now() - this.persistedAt >= 5000) this.persist();
  }

  private persist() {
    this.persistedAt = Date.now();
    try {
      const entries = Object.entries(this.checkpoints).slice(-300);
      localStorage.setItem('earwave-progress', JSON.stringify(Object.fromEntries(entries)));
    } catch {
      // Ignore unavailable storage.
    }
  }

  private mediaSession() {
    if (!('mediaSession' in navigator)) return;
    const track = this.track;
    navigator.mediaSession.metadata = track && 'MediaMetadata' in window
      ? new MediaMetadata({ title: track.title, artist: track.show.name, album: 'CFRS' })
      : null;
    for (const action of ['play', 'pause', 'seekbackward', 'seekforward'] as const) {
      try {
        navigator.mediaSession.setActionHandler(action, track ? () => {
          if (action === 'play' && this.status !== 'playing') this.resume();
          if (action === 'pause' && this.status === 'playing') this.toggle();
          if (action === 'seekbackward') this.seek(this.time - 15);
          if (action === 'seekforward') this.seek(this.time + 15);
        } : null);
      } catch {
        // Not all media actions are implemented in mobile browsers.
      }
    }
  }
}
