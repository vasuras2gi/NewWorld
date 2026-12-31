import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { turbulenceMap, ScorchMarks } from '../src/entities/FirePlume.js';

test('the plume uses a reproducible wrapping single-channel noise field', () => {
  const a = turbulenceMap(), b = turbulenceMap();
  assert.equal(a.image.data.length,a.image.width*a.image.height);
  assert.equal(a.wrapS,THREE.RepeatWrapping);
  assert.equal(a.wrapT,THREE.RepeatWrapping);
  assert.deepEqual(a.image.data,b.image.data);
  assert.ok(new Set(a.image.data).size > 150);
  a.dispose();
  b.dispose();
});

test('ground marks follow a slope, reject ledges, recycle slots and expire', t => {
  const scene = new THREE.Scene();
  const flow = turbulenceMap();
  const marks = new ScorchMarks(scene,flow);
  const old = globalThis.window;
  t.after(() => {
    if (old === undefined) delete globalThis.window;
    else globalThis.window = old;
    flow.dispose();
  });
  globalThis.window = {__SURFACE_HEIGHT__:x=>x>0 ? 5 : 0};
  marks.add(0,0,0,3,0);
  assert.equal(marks.mesh.count,0);
  window.__SURFACE_HEIGHT__ = x=>x*.1;
  for (let i=0;i<30;i++) marks.add(i,.1*i,0,3,i);
  assert.equal(marks.mesh.count,12);
  const m = new THREE.Matrix4();
  marks.mesh.getMatrixAt(5,m);
  const normal = new THREE.Vector3(0,1,0).transformDirection(m);
  assert.ok(Math.abs(normal.x/normal.y+.1)<1e-5);
  marks.update(30);
  assert.equal(marks.mesh.visible,true);
  marks.update(58);
  assert.equal(marks.mesh.visible,false);
  marks.dispose();
  assert.equal(scene.children.length,0);
});
