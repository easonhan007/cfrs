import { icon } from './icons';
import { httpsUrl } from './types';

export const escape = (text: string) => text.replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]!);

export function websiteLink(url: string, title: string, className = ''): string {
  const safe = httpsUrl(url);
  return safe ? '<a class="' + className + '" href="' + escape(safe) +
    '" target="_blank" rel="noopener noreferrer">' + escape(title) + ' ' + icon('external') + '</a>' : '';
}
