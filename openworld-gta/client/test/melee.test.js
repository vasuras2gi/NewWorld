import test from 'node:test';
import assert from 'node:assert/strict';
import { canGuard, countStagger, dizzyLayer, giveArmour, shrugsOff, duckAvoids, incomingHigh, meleeContact, receiveBlow, startDizzy, stumble } from '../src/engine/MeleeBalance.js';

const jab = { dirX: 0, dirZ: 1, knockback: 8, hitZone: 'torso', moveId: 'punch_jab' };
const hit = (actor, time, extra = {}, roll = () => 0.99) => receiveBlow(actor, time, 0, { ...jab, ...extra }, 4.5, roll);

test('duck evades high strikes only during the low part of the pose', () => {
  const action = { id: 'dodge_duck', time: 0, playing: true };
  const anim = { layers: { action } };
  const high = () => duckAvoids(anim, 'head', 'punch_jab');
  assert.equal(high(), false);
  action.time = 0.19;
  assert.equal(high(), true);
  assert.equal(duckAvoids(anim, 'head', 'kick_roundhouse'), true);
  assert.equal(duckAvoids(anim, 'torso', 'kick_front'), false);
  assert.equal(duckAvoids(anim, 'lLeg', 'kick_sweep'), false);
  assert.equal(duckAvoids(anim, 'head', 'punch_uppercut'), false);
  action.time = 0.41;
  assert.equal(high(), false);
});

test('NPCs read the next high blow during its wind-up', () => {
  const strike = { hi: -1, elapsed: 0.1, clip: { id: 'punch_jab' },
    blows: [{ a: 0.3, hitZone: 'head' }, { a: 0.6, hitZone: 'torso' }] };
  assert.equal(incomingHigh(strike), true);
  strike.elapsed = 0.28;
  assert.equal(incomingHigh(strike), false);
  strike.hi = 0;
  strike.elapsed = 0.4;
  assert.equal(incomingHigh(strike), false);
});

test('front arc follows the defender, rear attack hits harder', () => {
  for (const yaw of [0, 1.9, -Math.PI / 2, Math.PI]) {
    const x = Math.sin(yaw), z = Math.cos(yaw);
    assert.equal(canGuard(yaw, x, z), true);
    assert.equal(canGuard(yaw, -x, -z), false);
    assert.equal(canGuard(yaw, z, -x), false);
  }
  assert.ok(hit({}, 1, { dirZ: -1 }).duration > hit({}, 1).duration);
});

test('body blows stagger, daze, topple, then allow a recovery window', () => {
  const a = {};
  assert.equal(hit(a, 0).dazed, false);
  assert.equal(hit(a, 0.5).dazed, true);
  assert.equal(hit(a, 1).drop, false);
  assert.equal(hit(a, 1.5).drop, true);
  assert.equal(hit(a, 3, { knockdown: true }).drop, false);
  assert.equal(hit(a, 7).dazed, false);
  assert.equal(hit(a, 12).dazed, false);
});

test('sweep stays low and rising finishers launch on the final beat', () => {
  const a = {}, from = { x: 0, z: -3 }, to = { x: 0, z: 0 };
  const clip = { hits: [{ hitZone: 'torso' }, { hitZone: 'head' }], knockdown: true };
  const beat = i => meleeContact(from, to, 'punch_uppercut', clip, i);
  const sweep = hit({}, 0, { moveId: 'kick_sweep' });
  assert.ok(sweep.drop);
  assert.equal(beat(0).dirZ, 1);
  assert.equal(hit(a, 0, beat(0)).drop, false);
  const last = hit(a, 0.2, beat(1));
  assert.ok(last.drop && last.lift > sweep.lift);
});

test('a lone attacker swinging every two seconds still dazes, then drops', () => {
  const a = {};
  const hits = [0, 1.9, 3.8, 5.7, 7.6].map(t => hit(a, t, { hitZone: 'torso' }));
  assert.equal(hits[0].dazed, false);
  assert.ok(hits.slice(1, 3).some(h => h.dazed));
  assert.ok(hits.some(h => h.drop));
  const b = {};
  assert.equal([0, 5, 10, 15, 20].some(t => hit(b, t).dazed), false);
});

test('a knockdown blow either drops him or sends him reeling, and reeling can end in a fall', () => {
  const rolls = (...r) => () => r.shift() ?? 0.99;
  const ko = { knockdown: true };
  assert.equal(hit({}, 0, ko, rolls(0.99)).drop, true);
  const reel = hit({}, 0, ko, rolls(0, 0.99, 0.5));
  assert.deepEqual([reel.drop, reel.dizzy, reel.collapse], [false, true, false]);
  assert.ok(reel.duration > 1.4);
  assert.equal(hit({}, 0, ko, rolls(0, 0, 0.5)).collapse, true);
  // the next solid blow finishes a man who is still reeling; the middle of a string does not wake him up
  const a = {};
  hit(a, 0, ko, rolls(0, 0.99, 0.5));
  const mid = hit(a, 0.5, { followThrough: true }, rolls(0));
  assert.ok(!mid.drop && !mid.dizzy && mid.duration > 1);
  assert.equal(hit(a, 0.8, {}, rolls(0)).drop, true);
  assert.equal(hit({}, 0, { moveId: 'kick_sweep' }, rolls(0)).drop, true);
  // both outcomes really turn up in play
  const seen = Array.from({ length: 200 }, () => receiveBlow({}, 0, 0, { ...jab, ...ko }, 4.5));
  assert.ok(seen.some(r => r.drop) && seen.some(r => r.dizzy && r.collapse) && seen.some(r => r.dizzy && !r.collapse));
});

test('he reels the way the blow pushed him and ends where the pose began', () => {
  const pose = () => ({ pelvisY: 0.84, pelvis: [0, 0, 0], spine: [0, 0, 0], head: [0, 0, 0], leftArm: [0, 0, 0], rightArm: [0, 0, 0],
    lElbow: [0, 0, 0], rElbow: [0, 0, 0], leftLeg: [0, 0, 0], rightLeg: [0, 0, 0], lKnee: [0, 0, 0], rKnee: [0, 0, 0] });
  for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const anim = {}; let px = 0, pz = 0, tilt = 0;
    startDizzy(anim, { dirX: x, dirZ: z }, { duration: 1.8, collapse: false });
    for (let i = 0; i < 53; i++) {
      const v = stumble(anim); px += v.x / 30; pz += v.z / 30;
      const p = pose(); dizzyLayer(p, anim, 1 / 30, 0, -1);
      tilt += x ? -p.pelvis[2] * x : p.pelvis[0] * z;
    }
    assert.ok(px * x + pz * z > 0.8);
    assert.ok(tilt > 0);
    dizzyLayer(pose(), anim, 1, 0, -1);
    assert.equal(anim.dizzy, null);
    assert.equal(stumble(anim), null);
  }
});

test('just after getting up he cannot be staggered, then he can again', () => {
  const actor = {};
  hit(actor, 0, { knockdown: true });
  giveArmour(actor, 5, 3);
  assert.equal(shrugsOff(actor, 5.1), true);
  assert.equal(shrugsOff(actor, 7.9), true);
  assert.equal(shrugsOff(actor, 8.1), false);
});

test('a crowd cannot stun him forever: the second stagger in a row buys him time', () => {
  const actor = {};
  countStagger(actor, 10, 0.4);
  assert.equal(shrugsOff(actor, 10.5), false);
  countStagger(actor, 10.8, 0.4);
  assert.equal(shrugsOff(actor, 11.5), true);
  assert.equal(shrugsOff(actor, 13.5), false);
  countStagger(actor, 20, 0.4);
  countStagger(actor, 24, 0.4); // far apart: an ordinary fight
  assert.equal(shrugsOff(actor, 24.5), false);
});
