import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';

// the game's own imports leave out ".js"
registerHooks({
  resolve: (id, ctx, next) => next(id.startsWith('.') && !/\.\w+$/.test(id) ? id + '.js' : id, ctx),
});
const { loadMocap } = await import('../src/animation/Mocap.js');
const { buildPremiumClips } = await import('../src/animation/PremiumClips.js');
const { duckAvoids } = await import('../src/engine/MeleeBalance.js');

test('the recorded motion file leaves the low duck in place, in both stances', async (t) => {
  const file = await readFile(new URL('../public/anims/mocap.bin', import.meta.url));
  t.mock.method(globalThis, 'fetch', async () => new Response(file));
  const clips = { idle: { id: 'idle', keys: [] }, walk: { id: 'walk', keys: [] }, ...buildPremiumClips({}, { pelvisY: 0.84 }) };
  await loadMocap({ clips });
  assert.ok(clips.dodge_back.dense, 'the recording was loaded');

  const duck = clips.dodge_duck, twin = clips['dodge_duck~m'];
  for (const c of [duck, twin]) {
    assert.equal(c.dense, undefined);
    assert.equal(c.duration, 0.46);
    // whenever a high blow misses, the keyed body is really down there
    for (const k of c.keys.filter((k) => k.t > 0 && k.t < 1)) {
      const action = { id: 'dodge_duck', playing: true, time: k.t * c.duration };
      assert.equal(duckAvoids({ layers: { action } }, 'head', 'punch_jab'), true);
      assert.ok(k.pose.pelvisY < 0.55);
    }
  }
  assert.deepEqual(twin.keys[1].pose.leftLeg[0], duck.keys[1].pose.rightLeg[0]);
});
