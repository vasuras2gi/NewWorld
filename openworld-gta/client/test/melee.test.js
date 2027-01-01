import test from 'node:test';
import assert from 'node:assert/strict';
import { canGuard, duckAvoids, incomingHigh, meleeContact, receiveBlow } from '../src/engine/MeleeBalance.js';

const jab = { dirX: 0, dirZ: 1, knockback: 8, hitZone: 'torso', moveId: 'punch_jab' };
const hit = (actor, time, extra = {}) => receiveBlow(actor, time, 0, { ...jab, ...extra }, 4.5);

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
