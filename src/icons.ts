const paths: Record<string, string> = {
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>',
  play: '<path d="m9 5 11 7-11 7z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M9 5v14M15 5v14" stroke-width="3"/>',
  heart: '<path d="M20.5 8.7c0 4.6-8.5 9.5-8.5 9.5S3.5 13.3 3.5 8.7c0-4.7 6-5.3 8.5-1.2 2.5-4.1 8.5-3.5 8.5 1.2Z"/>',
  arrow: '<path d="m9 6 6 6-6 6"/>',
  external: '<path d="M13 5h6v6m0-6-9 9m8-1v6H5V6h6"/>',
  back: '<path d="m11 5-7 7 7 7M4 12h16"/>',
  sound: '<path d="M3 12h2m3-4v8m4-12v16m4-12v8m3-4h2"/>',
  radio: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="m4 7 13-4m-5 9h5m-5 4h5"/><circle cx="7.5" cy="14" r="1.5"/>',
  mic: '<rect x="9" y="3" width="6" height="12" rx="3"/><path d="M6 11v1a6 6 0 0 0 12 0v-1m-6 7v3m-3 0h6"/>',
  retry: '<path d="M20 10a8 8 0 1 0-.8 6M20 4v6h-6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
};

export function icon(name: string): string {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths[name] + '</svg>';
}
