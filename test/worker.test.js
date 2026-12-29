import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';

const env = { ASSETS: { fetch: () => new Response('asset') } };
const get = (url) => worker.fetch(new Request(url), env);

test('redirects only http on the custom domain', async () => {
  const res = get('http://maptape.stevenconaway.me/a?b=1');
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), 'https://maptape.stevenconaway.me/a?b=1');
  for (const url of ['https://maptape.stevenconaway.me/', 'http://localhost:8787/']) {
    assert.equal(await get(url).text(), 'asset');
  }
});
