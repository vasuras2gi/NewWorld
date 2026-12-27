// Models the monster bodies off the main thread (see prepareMonsterBodies in MonsterFactory.js).
import { bodyOf, MONSTER_BODIES } from './MonsterFactory';

for (const type of MONSTER_BODIES) {
  const { geo, inv } = bodyOf(type), move = [];
  const out = geo.map((g) => { const attrs = {}; for (const k in g.attributes) { const a = g.attributes[k]; attrs[k] = [a.array, a.itemSize]; move.push(a.array.buffer); } move.push(g.index.array.buffer); return { index: g.index.array, attrs }; });
  self.postMessage({ type, geo: out, inv: inv.map((m) => m.toArray()) }, move);
}
self.postMessage({ done: true });
