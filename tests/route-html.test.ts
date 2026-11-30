import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyMetadata, resolveRoute, safeJson, fetchProduct } from '../api/route-html.ts';

const shell = readFileSync('dist/index.html', 'utf8');
const count = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].length;

test('blog article and missing article keep the built SPA document with accurate status/head', async () => {
  const found = await resolveRoute('/blog/how-to-choose-nosework-toy-dog-skill-level');
  assert.equal(found.status, 200);
  const html = applyMetadata(shell, found.meta);
  assert.equal(count(html, /<link rel="canonical"/g), 1);
  assert.match(html, /https:\/\/biteme\.one\/blog\/how-to-choose-nosework-toy-dog-skill-level/);
  assert.match(html, /"@type":"Article"/);
  assert.equal(html.slice(html.indexOf('<body')), shell.slice(shell.indexOf('<body')));
  const missing = await resolveRoute('/blog/not-a-real-article');
  assert.equal(missing.status, 404);
  assert.match(applyMetadata(shell, missing.meta), /name="robots" content="noindex"/);
});

test('known pages and unknown routes are distinguished without changing visitor body', async () => {
  for (const route of ['/','/about','/blog','/privacy','/contact','/mypage']) {
    const found = await resolveRoute(route);
    assert.equal(found.status, 200, route);
    const html = applyMetadata(shell, found.meta);
    assert.equal(count(html, /<link rel="canonical"/g), 1, route);
    assert.equal(count(html, /<meta property="og:url"/g), 1, route);
    assert.equal(html.slice(html.indexOf('<body')), shell.slice(shell.indexOf('<body')));
  }
  assert.equal((await resolveRoute('/as-is-check-404-20261125')).status, 404);
  assert.equal((await resolveRoute('/product/not_a_valid_handle')).status, 404);
});

test('unsafe content cannot close JSON-LD script', () => {
  assert.equal(safeJson({value:'</script><script>alert(1)</script>'}).includes('</script>'), false);
});

test('Shopify unavailable is not classified as deleted product', async () => {
  assert.equal(await fetchProduct('missing-credentials'), undefined);
  assert.equal((await resolveRoute('/product/missing-credentials')).status, 503);
});
