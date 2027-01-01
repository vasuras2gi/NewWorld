import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceClock, isDaylight } from '../src/world/DayClock.js';

test('daylight lasts twice as long as night and a full day still takes 15 minutes', () => {
  let t = 0, day = 0, night = 0, turned = 0;
  const dt = 0.05, speed = 0.0011;
  while (turned < 1) {
    const next = advanceClock(t, speed * dt);
    turned += (next - t + 1) % 1;
    if (isDaylight(t)) day += dt; else night += dt;
    t = next;
  }
  assert.ok(Math.abs(day / night - 2) < 0.01, `day ${day}s night ${night}s`);
  assert.ok(Math.abs(day + night - 1 / speed) < 1);
  assert.equal(advanceClock(0.4, 0), 0.4);
});
