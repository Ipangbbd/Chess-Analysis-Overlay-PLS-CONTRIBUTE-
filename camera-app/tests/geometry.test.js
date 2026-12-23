import test from 'node:test';
import assert from 'node:assert/strict';
import { createBoardTransform, projectBoardPoint, squareCenter } from '../src/geometry.js';

function closeTo(actual, expected, tolerance = 1e-8) {
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} should be within ${tolerance} of ${expected}`);
}

test('maps canonical board corners through a perspective quadrilateral', () => {
  const corners = [
    { x: 0.12, y: 0.08 },
    { x: 0.91, y: 0.14 },
    { x: 0.84, y: 0.93 },
    { x: 0.18, y: 0.87 }
  ];
  const transform = createBoardTransform(corners);
  const expected = [[0, 0], [1, 0], [1, 1], [0, 1]];

  expected.forEach(([x, y], index) => {
    const projected = projectBoardPoint(transform, x, y);
    closeTo(projected.x, corners[index].x);
    closeTo(projected.y, corners[index].y);
  });
});

test('maps chess squares for either board orientation', () => {
  assert.deepEqual(squareCenter('a8', 'white'), { x: 0.0625, y: 0.0625 });
  assert.deepEqual(squareCenter('h1', 'white'), { x: 0.9375, y: 0.9375 });
  assert.deepEqual(squareCenter('h1', 'black'), { x: 0.0625, y: 0.0625 });
  assert.deepEqual(squareCenter('a8', 'black'), { x: 0.9375, y: 0.9375 });
});

test('rejects a degenerate board calibration', () => {
  assert.throws(() => createBoardTransform([
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 0 },
    { x: 0, y: 1 }
  ]), /usable quadrilateral/);
});
