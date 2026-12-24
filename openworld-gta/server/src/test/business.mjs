// Businesses and raids. Run: node src/test/business.mjs
process.env.AUTH_RATE_LIMIT = '100000';
import { io } from 'socket.io-client';
import { startServer } from '../server.js';
import { RULES } from '../game/rules.js';
import { DISTRICTS } from '../game/territory.js';

RULES.CAPTURE_SECONDS = 2;
RULES.RAID_SECONDS = 2;
const srv = await startServer({ port: 0, quiet: true });
const base = `http://localhost:${srv.port}`;
let pass = 0, failN = 0;
const ok = (c, m) => { if (c) pass++; else { failN++; console.log('FAIL:', m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = async (path, body) => (await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
const clients = [];

async function player(name) {
  const r = await post('/api/register', { username: name, password: 'secret123' });
  const sock = io(base, { auth: { token: r.token }, transports: ['websocket'], forceNew: true });
  const c = { name, sock, updates: [], chats: [], invites: [], gangState: null };
  sock.on('territory:update', (u) => c.updates.push(u));
  sock.on('chat', (m) => c.chats.push(m));
  sock.on('invites', (i) => { c.invites = i; });
  sock.on('gang:state', (g) => { c.gangState = g; });
  c.hello = await new Promise((res, rej) => { sock.once('hello', res); sock.once('connect_error', rej); });
  c.emit = (ev, arg) => new Promise((res) => sock.emit(ev, arg, res));
  c.at = (x, z) => sock.emit('move', [x, 0, z, 0, 0]);
  clients.push(c);
  return c;
}
async function gang(name, tag) {
  const boss = await player(name + '_boss');
  const r = await boss.emit('gang:create', { name, tag });
  boss.gangId = r.gang.id;
  return boss;
}
async function member(boss, name) {
  const m = await player(name);
  await boss.emit('gang:invite', { username: name });
  await sleep(30);
  await m.emit('gang:accept', { inviteId: m.invites[0].id });
  return m;
}
const centre = (d) => [d.x + d.size / 2, d.z + d.size / 2];

const A = await gang('Alpha', 'AL');
const B = await gang('Bravo', 'BR');
const am = await member(A, 'alphamate');
const d = DISTRICTS[27];
const [x, z] = centre(d);
A.at(x, z);
await sleep(3500);
ok(A.updates.some((u) => u.id === d.id && u.owner && u.owner[3] === ''), 'captured, no business yet');

let r = await am.emit('business:buy', { district: d.id, type: 'shop' });
ok(!r.ok && r.error === 'no_permission', 'a plain member cannot buy: ' + r.error);
r = await A.emit('business:buy', { district: d.id, type: 'shop' });
ok(!r.ok && r.error === 'not_enough_money', 'no money: ' + r.error);
await srv.store.incTreasury(A.gangId, 20000);
r = await A.emit('business:buy', { district: d.id, type: 'nope' });
ok(!r.ok && r.error === 'bad_business', 'unknown business');
r = await A.emit('business:buy', { district: DISTRICTS[3].id, type: 'club' });
ok(!r.ok && r.error === 'not_your_district', 'only on own districts');
r = await Promise.all([A.emit('business:buy', { district: d.id, type: 'club' }), A.emit('business:buy', { district: d.id, type: 'club' })]);
ok(r.filter((q) => q.ok).length === 1, 'two simultaneous buys: exactly one succeeds');
await sleep(150);
ok((await srv.store.getGang(A.gangId)).treasury === 20000 - RULES.BUSINESSES.club.cost, 'the club was paid for exactly once');
ok(A.updates.some((u) => u.id === d.id && u.owner[3] === 'club'), 'business broadcast to the world');
const want = Math.round(d.value * RULES.INCOME_PER_VALUE * (1 + RULES.BUSINESSES.club.bonus));
ok(A.gangState && A.gangState.income === want, 'income includes the business bonus: ' + (A.gangState && A.gangState.income) + ' vs ' + want);
r = await A.emit('business:buy', { district: d.id, type: 'shop' });
ok(!r.ok && r.error === 'already_has_business', 'one business per district');
const late = await player('late');
ok(late.hello.territory[d.id][3] === 'club', 'new joiners see the business');

// raid: defenders gone, a rival gang camps the district
const before = (await srv.store.getGang(A.gangId)).treasury;
const beforeB = (await srv.store.getGang(B.gangId)).treasury;
A.sock.close();
am.sock.close();
await sleep(300);
B.at(x, z);
await sleep(4000);
const afterA = (await srv.store.getGang(A.gangId)).treasury;
const afterB = (await srv.store.getGang(B.gangId)).treasury;
const steal = Math.min(RULES.RAID_STEAL_CAP, Math.floor(before * RULES.RAID_STEAL));
ok(before - afterA === steal && afterB - beforeB === steal, `raid moved $${steal}: A -${before - afterA}, B +${afterB - beforeB}`);
ok(B.chats.some((c) => c.from === 'SYSTEM' && /raided/.test(c.text)), 'raid announced');
ok(srv.territory.incomePerInterval(A.hello.world.id, A.gangId) === d.value * RULES.INCOME_PER_VALUE, 'a raided business loses its bonus for a while');
await sleep(3500);
ok((await srv.store.getGang(A.gangId)).treasury === afterA, 'cooldown: no second raid straight away');

console.log(`${pass} passed, ${failN} failed`);
for (const c of clients) c.sock.close();
await srv.stop();
process.exit(failN ? 1 : 0);
