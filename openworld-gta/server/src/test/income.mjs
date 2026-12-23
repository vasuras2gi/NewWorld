// Offline income catch-up. Run: node src/test/income.mjs
import { createMemoryStore } from '../store/memoryStore.js';
import { Territory, DISTRICTS } from '../game/territory.js';
import { RULES } from '../game/rules.js';
let pass = 0, failN = 0;
const ok = (c, m) => { if (c) pass++; else { failN++; console.log('FAIL:', m); } };
const store = createMemoryStore();
const g = await store.createGang({ name: 'Sleepers', tag: 'SL', bossId: 'x', worldId: 'w1' });
const d = DISTRICTS[3];
await store.setTerritory('w1', d.id, g.id);
const rec = (await store.listTerritory('w1'))[0];
const base = (await store.getGang(g.id)).treasury;
// pretend it was captured 5.5 intervals ago -> 5 payments
const t = new Territory(store, { worlds: new Map() }, { to: () => ({ emit() {} }) });
// age the record through the store's own array copy
const live = (await store.listTerritory('w1'))[0];
await store.setTerritory('w1', d.id, g.id);
await store.markPaid('w1', [d.id], Date.now() - 5.5 * RULES.INCOME_INTERVAL_MS);
await t.ensureLoaded('w1');
const after = (await store.getGang(g.id)).treasury;
ok(after - base === 5 * d.value * RULES.INCOME_PER_VALUE, `5 intervals paid: ${after - base} vs ${5 * d.value * RULES.INCOME_PER_VALUE}`);
// a second load right away pays nothing more
const t2 = new Territory(store, { worlds: new Map() }, { to: () => ({ emit() {} }) });
await t2.ensureLoaded('w1');
ok((await store.getGang(g.id)).treasury === after, 'no double payment');
// cap
await store.markPaid('w1', [d.id], Date.now() - 100 * 24 * 3600 * 1000);
const t3 = new Territory(store, { worlds: new Map() }, { to: () => ({ emit() {} }) });
await t3.ensureLoaded('w1');
ok((await store.getGang(g.id)).treasury - after === RULES.OFFLINE_INCOME_MAX_INTERVALS * d.value * RULES.INCOME_PER_VALUE, 'offline income capped at 12 h');
console.log(`${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
