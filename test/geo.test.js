import { test } from 'node:test';
import assert from 'node:assert/strict';
import { segmentMeters, pathMeters, densify, formatDistance } from '../src/geo.js';

test('one degree of longitude on the equator', () => {
  assert.ok(Math.abs(segmentMeters([0, 0], [1, 0]) - 111319.491) < 0.01);
});
test('path length sums segments', () => {
  assert.ok(Math.abs(pathMeters([[0, 0], [1, 0], [2, 0]]) - 222638.982) < 0.02);
  assert.equal(pathMeters([[5, 5]]), 0);
});
test('densify preserves length and stays continuous over the antimeridian', () => {
  const pts = [[170, 40], [-170, 40]];
  const d = densify(pts);
  assert.ok(Math.abs(pathMeters(d) - pathMeters(pts)) < 0.01);
  for (let i = 1; i < d.length; i++) assert.ok(Math.abs(d[i][0] - d[i - 1][0]) < 5);
});
test('formatting', () => {
  assert.equal(formatDistance(1609.344, 'imperial'), '1.00 mi');
  assert.equal(formatDistance(100, 'imperial'), '328 ft');
  assert.equal(formatDistance(1500, 'metric'), '1.50 km');
});
