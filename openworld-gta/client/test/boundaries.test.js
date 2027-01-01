import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBoundaries, addCityPlot } from '../src/world/Boundaries.js';

function render(lot = {}, overrides = {}, spots = [], clearings = []) {
  const ctx = {
    worldX: 72, worldZ: -144, height: () => 2, clear: () => true,
    arch: [], detail: [], p: { box: {} }, colliders: [], parkingBounds: [],
    ...overrides,
  };
  const job = buildBoundaries(ctx, [{ x: 0, z: 0, style: 'park', ...lot }], spots, clearings);
  let step;
  do { step = job.next(); } while (!step.done);
  const walls = ctx.colliders.filter(b => b.boundary);
  assert.equal(step.value, walls.length);
  for (const part of [...ctx.arch, ...ctx.detail]) {
    assert.ok(part.scale.every(s => s > 0));
    const [x, y, z] = part.pos;
    assert.ok(walls.some(b => x + ctx.worldX >= b.minX && x + ctx.worldX <= b.maxX &&
      z + ctx.worldZ >= b.minZ && z + ctx.worldZ <= b.maxZ && y + part.scale[1] / 2 <= b.top + 1e-6));
  }
  return walls;
}

test('walkable wall tops, four clear gates and deterministic reloads', () => {
  const walls = render();
  assert.equal(walls.length, 8);
  assert.deepEqual(walls, render());
  for (const b of walls) {
    assert.equal(b.top, b.maxY);
    assert.ok(b.maxX <= 69.5 || b.minX >= 74.5);
    assert.ok(b.maxZ <= -146.5 || b.minZ >= -141.5);
  }
});

test('city plot has a clear gate, solid stacks, and rejects reserved ground', () => {
  const ctx = { worldX: 0, worldZ: 0, height: () => 2, clear: () => true,
    lots: [], arch: [], detail: [], p: {box:{}}, colliders: [], parkingBounds: [] };
  const reserved = [{minX: 1, maxX: 2, minZ: -1, maxZ: 1}];
  assert.equal(addCityPlot(ctx, 0, 0, 'S', 1, reserved), false);
  assert.equal(addCityPlot(ctx, 0, 0, 'S', 1), true);
  assert.equal(ctx.colliders.length, 2);
  assert.equal(addCityPlot(ctx, 0, 0, 'S', 1), false);
  for (const _ of buildBoundaries(ctx, ctx.lots, [])) { /* finish generation */ }
  assert.equal(ctx.colliders.filter(b => b.boundary === 'plot').length, 11);
  const opening = 1.9 - 1e-6;
  assert.ok(!ctx.colliders.some(b => b.maxZ > 0 && b.minX < opening && b.maxX > -opening));
  assert.ok(ctx.colliders.some(b => b.maxZ < 0 && b.minX < 0 && b.maxX > 0));
});

test('station forecourt stays open for police cars', () => {
  const walls = render({ style: 'police', openSouth: true, gap: 6.4 });
  assert.equal(walls.length, 6);
  for (const b of walls) assert.ok(b.maxZ < -144 || b.minX > 79 || b.maxX < 65);
});

test('skip roads, steep drops and occupied corners', () => {
  assert.equal(render({}, { clear: () => false }).length, 0);
  assert.equal(render({}, { height: x => 10 + x }).length, 0);
  const corner = { minX: 78, maxX: 80, minZ: -138, maxZ: -136 };
  assert.equal(render({}, { parkingBounds: [corner] }).length, 6);
  assert.equal(render({}, { colliders: [{ ...corner, maxY: 5 }] }).length, 6);
  assert.equal(render({}, {}, [{ x:79, z:-137 }]).length, 6);
  assert.equal(render({}, {}, [], [corner]).length, 6);
});
