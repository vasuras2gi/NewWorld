import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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
