import test from 'node:test';
import assert from 'node:assert/strict';
import { GFX } from '../src/engine/GfxShared.js';
import { LoadGovernor } from '../src/engine/LoadGovernor.js';

test('local reflections follow graphics settings, load and recovery', () => {
  const governor = new LoadGovernor({});
  for (const quality of [2, 1, 0, 2]) {
    GFX.setQuality(quality);
    for (const level of [0, 1, 2, 3, 4, 2, 1, 0]) {
      governor.set(level);
      assert.equal(GFX.localReflections, quality === 2 && level < 2);
    }
  }
  GFX.flags.reflection = false;
  assert.equal(GFX.localReflections, false);
  GFX.flags.reflection = true;
  assert.equal(GFX.localReflections, true);
});
