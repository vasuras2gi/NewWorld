import test from 'node:test';
import assert from 'node:assert/strict';
import { isGrass, wrapCell } from '../src/world/GrassField.js';
import { smoothNormals } from '../src/engine/VehicleBatch.js';

test('every slot of the grass ring shows one cell around the camera, also left of the origin', () => {
  for (const c of [0, 7, -5, -1000, 4321]) {
    const cells = Array.from({ length: 96 }, (_, i) => wrapCell(i, c));
    assert.equal(new Set(cells).size, 96);
    assert.equal(Math.min(...cells), c - 48);
    assert.equal(Math.max(...cells), c + 47);
    const moved = Array.from({ length: 96 }, (_, i) => wrapCell(i, c + 1)).filter((v, i) => v !== cells[i]);
    assert.equal(moved.length, 1); // one step replaces one row only
  }
});

test('grass grows on lawns, not on concrete, sand or earth', () => {
  assert.equal(isGrass(0.27, 0.46, 0.15), true);
  for (const c of [[0.24, 0.25, 0.27], [0.86, 0.78, 0.56], [0.40, 0.35, 0.29]]) assert.equal(isGrass(...c), false);
});

test('smoothing car normals calms jitter and keeps a hard edge', () => {
  const oct = (x, y, z) => { const s = Math.abs(x) + Math.abs(y) + Math.abs(z); return [Math.round((x / s) * 32767), Math.round((y / s) * 32767)]; };
  const normals = [[0.1, 0, 1], [-0.1, 0, 1], [0, 0.1, 1], [1, 0, 0]];
  const V = new Int16Array(32);
  normals.forEach((n, i) => { [V[i * 8 + 4], V[i * 8 + 5]] = oct(...n); });
  const edge = V[28];
  smoothNormals(V, [0, 1, 2, 0, 1, 3]);
  assert.ok(Math.abs(V[4]) < 1000 && Math.abs(V[12]) < 1000);
  assert.equal(V[28], edge);
});
