/**
 * Headers for a file served from this site: a client's upload, a filed attachment, a case document. Only types a
 * browser shows without running anything (PDF, the common photo formats, plain text) open in a tab. Other text, HTML
 * among it, is shown as plain text, so its markup is read and never run; anything else, SVG among it, is downloaded.
 * A file someone sent us never runs as a page on our domain.
 */
const VIEWABLE = /^(application\/pdf|image\/(png|jpe?g|gif|webp|heic|heif)|text\/plain)(;.*)?$/i;

export const viewable = (contentType: string | null | undefined): boolean => VIEWABLE.test((contentType ?? '').trim());

export function fileHeaders(contentType: string | null | undefined, fileName: string | null | undefined, opts: { inline?: boolean; cache?: string } = {}): Record<string, string> {
  let type = (contentType ?? '').trim() || 'application/octet-stream';
  if (/^text\//i.test(type) && !/^text\/plain\b/i.test(type)) type = 'text/plain; charset=utf-8';
  const inline = opts.inline !== false && viewable(type);
  const name = String(fileName || 'document').replace(/["\\\r\n]/g, '').slice(0, 200) || 'document';
  return {
    'content-type': inline ? type : 'application/octet-stream',
    'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="${name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    'x-content-type-options': 'nosniff',
    'cache-control': opts.cache ?? 'private, no-store',
  };
}
