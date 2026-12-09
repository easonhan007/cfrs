export type Kind = 'podcast' | 'radio';
export type Language = 'zh' | 'en';
export type Format = 'mp3' | 'aac' | 'hls';

export interface Source {
  url: string;
  format: Format;
}

export interface Show {
  id: string;
  name: string;
  kind: Kind;
  language: Language;
  genre: string;
  website: string;
  sources?: Source[];
}

export interface Episode {
  id: string;
  title: string;
  published: string;
  seconds?: number;
  audio: Source;
  website?: string;
}

export interface Track {
  key: string;
  show: Show;
  title: string;
  website: string;
  sources: Source[];
}

export const genres: Record<Kind, Record<string, string>> = {
  podcast: { comedy: '喜剧', knowledge: '知识', stories: '访谈与故事', news: '新闻与资讯' },
  radio: { classical: '古典', jazz: '爵士', pop: '流行与独立', general: '新闻与综合' },
};

export function httpsUrl(value: string | undefined): string | undefined {
  try {
    const url = new URL(value ?? '');
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : undefined;
  } catch {
    return undefined;
  }
}
