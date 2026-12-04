import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileHeaders } from '../../../lib/server/file-headers';
import { safeNextPath } from '../../../lib/paths';

test('a PDF or a photo opens in a tab', () => {
  assert.match(fileHeaders('application/pdf', 'contract.pdf')['content-disposition'], /^inline;/);
  assert.equal(fileHeaders('image/jpeg', 'passport.jpg')['content-type'], 'image/jpeg');
});

test('an HTML file is shown as text, never run', () => {
  const h = fileHeaders('text/html', 'invoice.html');
  assert.equal(h['content-type'], 'text/plain; charset=utf-8');
  assert.equal(h['x-content-type-options'], 'nosniff');
});

test('an SVG or anything unknown is downloaded', () => {
  for (const t of ['image/svg+xml', 'application/xhtml+xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', null]) {
    const h = fileHeaders(t, 'x');
    assert.match(h['content-disposition'], /^attachment;/);
    assert.equal(h['content-type'], 'application/octet-stream');
  }
});

test('asked to download, even a PDF downloads', () => {
  assert.match(fileHeaders('application/pdf', 'a.pdf', { inline: false })['content-disposition'], /^attachment;/);
});

test('a file name cannot break the header', () => {
  const h = fileHeaders('application/pdf', 'a"\r\nSet-Cookie: x=1.pdf');
  assert.doesNotMatch(h['content-disposition'], /[\r\n]/);
  assert.match(h['content-disposition'], /filename\*=UTF-8''/);
});

test('sign-in only ever returns to a path on this site', () => {
  assert.equal(safeNextPath('/conveyi/matters'), '/conveyi/matters');
  for (const bad of ['//evil.com', '/\\evil.com', '/\\/evil.com', 'https://evil.com', '/a\nb', '', null, undefined]) assert.equal(safeNextPath(bad as string), null, String(bad));
});
