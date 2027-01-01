import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { HeadBeams } from '../src/engine/HeadBeams.js';

const car = (z, lights, lit, burnt = 0, yaw = 0) => {
  const root = new THREE.Object3D(); root.position.z = z; root.rotation.y = yaw; root.updateMatrixWorld(true);
  return { root, lights, lit, burnt, row: 0, type: { lamps: [[-0.7, 0.7, -2], [0.7, 0.7, -2]] } };
};
const camera = new THREE.PerspectiveCamera(); camera.position.set(0, 1, -30); camera.updateMatrixWorld(true);
const count = (list, extras) => { const b = new HeadBeams(new THREE.Scene(), { list }, extras); b.finish(camera); const r = [b.cars, b.lamps]; b.dispose(); return r; };

test('cars in traffic light the road at night and not by day', () => {
  assert.deepEqual(count([car(0, -1, 1), car(20, -1, 1)]), [2, 4]);
  assert.deepEqual(count([car(0, -1, 0)]), [0, 0]);
});
test('the player car keeps its real lights, parked and burnt cars stay dark', () => {
  assert.deepEqual(count([car(0, 1, 1)]), [0, 2]);
  assert.deepEqual(count([car(0, 0, 0), car(0, -1, 1, 1)]), [0, 0]);
});
test('a car driving away shows no flare but still lights the road', () => {
  assert.deepEqual(count([car(0, -1, 1, 0, Math.PI)]), [1, 0]);
});
test('rickshaws come in from outside the batch', () => {
  assert.deepEqual(count([], (o) => o.push({ root: car(0).root, lamps: [[0, 0.8, -1.1]], power: 1 })), [1, 1]);
});
