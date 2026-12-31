// Models the animals' bodies off the main thread (see prepareAnimals in AnimalModels.js).
import { animalBody, KINDS } from "./AnimalModels";

for (const kind of KINDS) {
  const { geo, inv } = animalBody(kind), move = [];
  const out = geo.map((g) => { const attrs = {}; for (const k in g.attributes) { const a = g.attributes[k]; attrs[k] = [a.array, a.itemSize]; move.push(a.array.buffer); } move.push(g.index.array.buffer); return { index: g.index.array, attrs }; });
  self.postMessage({ kind, geo: out, inv: inv.map((m) => m.toArray()) }, move);
}
self.postMessage({ done: true });
