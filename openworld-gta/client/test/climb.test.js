import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { buildParkourClips } from '../src/animation/ParkourClips.js';

const pts = { pts: [0, 0, 1, 1] };
const clips = buildParkourClips({ smooth: pts, overshoot: pts, fastOut: pts, linear: pts });

test('every parkour clip the code asks for exists', () => {
  const src = fs.readFileSync(new URL('../src/entities/Parkour.js', import.meta.url), 'utf8');
  for (const [, id] of src.matchAll(/"(pk_[a-z0-9]+(?:_[rl])?)"/g)) assert.ok(clips[id] || (clips[id + '_r'] && clips[id + '_l']), id);
});

test('clips start at 0, end at 1 and have only real numbers', () => {
  for (const c of Object.values(clips)) {
    assert.equal(c.keys[0].t, 0, c.id); assert.equal(c.keys.at(-1).t, 1, c.id);
    for (const k of c.keys) for (const v of Object.values(k.pose)) for (const n of [v].flat()) assert.ok(Number.isFinite(n), c.id);
  }
});

test("a hand that takes hold moves the arm and nothing else", async () => {
  // the game's own files leave the .js away, as Vite allows
  registerHooks({ resolve: (id, ctx, next) => next(/^\.\.?\//.test(id) && !/\.\w+$/.test(id) ? id + ".js" : id, ctx) });
  const THREE = await import("three"), { Parkour } = await import("../src/entities/Parkour.js");
  const J = (p, x, y) => { const o = new THREE.Object3D(); o.position.set(x, y, 0); p.add(o); return o; };
  for (const pole of [undefined, true, "edge", "pipe"]) for (const w of [1, 0.2]) {
    const mesh = new THREE.Object3D(), r = { leftArm: J(mesh, -0.2, 1.4), rightArm: J(mesh, 0.2, 1.4), leftLeg: J(mesh, -0.1, 0.85), rightLeg: J(mesh, 0.1, 0.85) };
    r.lElbow = J(r.leftArm, 0, -0.285); r.rElbow = J(r.rightArm, 0, -0.285); r.lKnee = J(r.leftLeg, 0, -0.39); r.rKnee = J(r.rightLeg, 0, -0.39);
    const k = new Parkour({ mesh, rig: r, heading: 0 }), still = ["rightArm", "rElbow", "leftLeg", "lKnee", "rightLeg", "rKnee"];
    k.applyIK([{ arm: true, side: -1, x: -0.25, y: 1.7, z: -0.3, w, pole }], 1);
    for (const j of still) assert.ok(Math.abs(r[j].quaternion.w) > 1 - 1e-9, `${j} moved with the left hand (pole ${pole}, weight ${w})`);
    assert.ok(Math.abs(r.leftArm.quaternion.w) < 0.999);
  }
});
