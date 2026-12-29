import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeShare, decodeShare, mergeShared } from '../src/share.js';
import { pathMeters } from '../src/geo.js';

const item = { id: 'a', name: 'Río ✓', color: '#2f6fed', type: 'trace', hidden: false,
  points: Array.from({ length: 500 }, (_, k) => [-87.6 + k * 1.234567e-4, 41.8 + Math.sin(k / 20) * 0.01]) };
const state = { items: [item], units: 'metric', basemap: 'satellite', view: [-87.6, 41.8, 12] };

test('round trip keeps state and distance, in a URL-safe compact string', async () => {
  const text = await encodeShare(state);
  assert.match(text, /^[\w-]+$/);
  assert.ok(text.length < 4000, `length ${text.length}`);
  const out = await decodeShare(text);
  assert.equal(out.items[0].name, 'Río ✓');
  assert.equal(out.items[0].points.length, 500);
  assert.ok(Math.abs(pathMeters(out.items[0].points) - pathMeters(item.points)) < 20);
  assert.deepEqual([out.units, out.basemap, out.view], ['metric', 'satellite', { center: [-87.6, 41.8], zoom: 12 }]);
});
test('rejects garbage', async () => {
  for (const bad of ['', 'x', '1notdeflate', '2abc']) await assert.rejects(decodeShare(bad));
});
test('merge keeps my items, ignores repeats, copies changed ones', async () => {
  const shared = (await decodeShare(await encodeShare(state))).items;
  const once = mergeShared([], shared);
  assert.equal(mergeShared(once.items, shared).items.length, 1);
  const mine = [{ ...item, name: 'renamed' }];
  const both = mergeShared(mine, shared, () => 'b');
  assert.deepEqual(both.items.map((i) => [i.id, i.name]), [['a', 'renamed'], ['b', 'Río ✓']]);
});
test('shared items never reuse a taken name or color, and reopening adds nothing', () => {
  const mine = [{ ...item, id: 'm', name: 'Measure 1' }, { ...item, id: 'n', name: 'Home', type: 'path' }];
  const shared = [
    { ...item, id: 's', name: 'Measure 1', points: [[0, 0], [1, 1]] },
    { ...item, id: 't', name: 'Home', points: [[0, 0], [2, 2]] },
  ];
  const once = mergeShared(mine, shared).items;
  assert.deepEqual(once.map((i) => i.name), ['Measure 1', 'Home', 'Measure 2', 'Home (2)']);
  assert.equal(new Set(once.slice(1).map((i) => i.color)).size, 3);
  assert.equal(mergeShared(once, shared).items.length, 4);
});
