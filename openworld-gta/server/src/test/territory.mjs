// Territory rules, end to end. Run: node src/test/territory.mjs  (memory store, fast capture timings)
process.env.AUTH_RATE_LIMIT = '100000';
import { io } from 'socket.io-client';
import { startServer } from '../server.js';
import { RULES } from '../game/rules.js';
import { DISTRICTS, districtAt, maxDistrictsPerGang } from '../game/territory.js';

RULES.CAPTURE_SECONDS = 2; // one member captures in ~2 s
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
  const c = { name, sock, updates: [], captures: [], chats: [], invites: [] };
  sock.on('territory:update', (u) => c.updates.push(u));
  sock.on('capture', (m) => c.captures.push(m));
  sock.on('chat', (m) => c.chats.push(m));
  sock.on('invites', (i) => { c.invites = i; });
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
const byName = (n) => DISTRICTS.find((d) => d.name === n);

// ---- static map
ok(DISTRICTS.length === 64, '64 districts');
const metro = districtAt(10, 10);
ok(metro && metro.name.startsWith('Bayview Central'), 'districtAt(0,0) is Bayview Central: ' + (metro && metro.name));
ok(districtAt(99999, 0) === null, 'outside the map is no district');
ok(maxDistrictsPerGang() === 32, '50% of 64 = 32 districts');

// ---- basic capture
const A = await gang('Alpha', 'AL');
const B = await gang('Bravo', 'BR');
const free = await player('freeagent');
ok(A.hello.districts.length === 64 && Object.keys(A.hello.territory).length === 0, 'hello carries the district list and an empty territory');
const d1 = DISTRICTS[27]; // some district
const [x1, z1] = centre(d1);
free.at(x1, z1); // free agents cannot capture
A.at(x1, z1);
await sleep(1200);
ok(A.captures.some((c) => c.d === d1.id && c.p > 0 && c.c === 'AL'), 'capture progress is reported to the member standing there');
ok(!free.captures.length || free.captures.every((c) => c.c === 'AL'), 'free agent does not start a capture');
await sleep(2600);
ok(A.updates.some((u) => u.id === d1.id && u.owner && u.owner[1] === 'AL'), 'district captured by Alpha (broadcast)');
ok(B.updates.some((u) => u.id === d1.id), 'other gangs in the world see the capture');
ok(A.chats.some((c) => c.from === 'SYSTEM' && /captured/.test(c.text)), 'capture announced in chat');
const late = await player('latecomer');
ok(late.hello.territory[d1.id] && late.hello.territory[d1.id][1] === 'AL', 'a new joiner receives current ownership');

// ---- permanent: a rival standing in an owned district gets nothing
const beforeB = B.updates.length;
B.at(x1, z1);
await sleep(3500);
ok(B.updates.length === beforeB, 'owned district cannot be taken (permanent)');
ok(!B.captures.some((c) => c.d === d1.id), 'no capture progress on an owned district');

// ---- contested: two rival gangs in a neutral district freeze progress
const d2 = DISTRICTS[28];
const [x2, z2] = centre(d2);
const A2 = await member(A, 'alpha2');
const B2 = await member(B, 'bravo2');
A2.at(x2, z2); B2.at(x2, z2);
await sleep(3500);
ok(!A2.updates.some((u) => u.id === d2.id), 'contested district is not captured');
ok(A2.captures.some((c) => c.d === d2.id && c.x === true), 'players are told the district is contested');
// B leaves -> A2 captures it
B2.at(d2.x - 5, z2); // steps west into the neighbouring (already owned) district; a short hop, the server rejects teleports
await sleep(4500);
ok(A2.updates.some((u) => u.id === d2.id && u.owner && u.owner[1] === 'AL'), 'once the rival leaves, the remaining gang captures it');

// ---- more members capture faster
RULES.CAPTURE_SECONDS = 8; // 1 member ~8 s, 4 members ~4 s
const d3 = DISTRICTS[29];
const [x3, z3] = centre(d3);
const crew = [];
for (let i = 0; i < 3; i++) crew.push(await member(B, 'bravocrew' + i));
B.at(x3, z3); crew.forEach((c) => c.at(x3, z3));
await sleep(5200);
ok(B.updates.some((u) => u.id === d3.id && u.owner && u.owner[1] === 'BR'), '4 members capture an 8 s district in ~4 s');
RULES.CAPTURE_SECONDS = 2;

// ---- progress decays when the member leaves
const d4 = DISTRICTS[30];
const [x4, z4] = centre(d4);
RULES.CAPTURE_SECONDS = 20;
const lone = await member(B, 'bravolone');
lone.at(x4, z4);
await sleep(2800);
const peak = Math.max(0, ...lone.captures.filter((c) => c.d === d4.id).map((c) => c.p));
ok(peak > 0 && peak < 100, 'partial progress built up: ' + peak);
const progressBefore = srv.territory.state.get(lone.hello.world.id).prog.get(d4.id).progress; // copy the number: the object keeps mutating
lone.at(d4.x - 5, z4); // short hop into the neighbouring district (teleports are rejected)
await sleep(4000);
const after = srv.territory.state.get(lone.hello.world.id).prog.get(d4.id);
ok(!after || after.progress < progressBefore, 'progress drains when nobody is left to hold it');
RULES.CAPTURE_SECONDS = 2;

// ---- 50% cap (lowered to 3 districts for the test)
RULES.TERRITORY_CAP = 3 / 64;
ok(maxDistrictsPerGang() === 3, 'cap lowered to 3 for the test');
const C = await gang('Charlie', 'CH');
const capDistricts = [DISTRICTS[40], DISTRICTS[41], DISTRICTS[42], DISTRICTS[43]];
const capMembers = [C];
for (let i = 0; i < 3; i++) capMembers.push(await member(C, 'charlie' + i));
capMembers.forEach((m, i) => m.at(...centre(capDistricts[i])));
await sleep(4500);
const held = srv.territory.ownedBy(C.hello.world.id, C.gangId);
ok(held === 3, `Charlie holds exactly the cap (3), has ${held}`);
const blocked = capDistricts.find((d) => !srv.territory.state.get(C.hello.world.id).owners.has(d.id));
ok(!!blocked, 'the 4th district stays neutral');
ok(capMembers.some((m) => m.captures.some((c) => c.b === true)), 'members are told the cap blocks the capture');
RULES.TERRITORY_CAP = 0.5;

// ---- income
const gid = A.gangId;
const t0 = (await srv.store.getGang(gid)).treasury;
srv.territory.lastIncome = 0;
RULES.INCOME_INTERVAL_MS = 500;
await sleep(2200);
const t1 = (await srv.store.getGang(gid)).treasury;
ok(t1 > t0, `owned districts pay the gang treasury (${t0} -> ${t1})`);
RULES.INCOME_INTERVAL_MS = 60000;

// ---- disbanding releases the territory
const D = await gang('Delta', 'DL');
const d5 = DISTRICTS[50];
D.at(...centre(d5));
await sleep(3800);
ok(srv.territory.ownedBy(D.hello.world.id, D.gangId) === 1, 'Delta captured a district');
await D.emit('gang:leave', {});
await sleep(300);
ok(D.updates.some((u) => u.id === d5.id && u.owner === null), 'disbanded gang releases its district');
ok(!srv.territory.state.get(D.hello.world.id).owners.has(d5.id), 'district is neutral again');

console.log(`\n${pass} passed, ${failN} failed`);
for (const c of clients) c.sock.close();
await srv.stop();
process.exit(failN ? 1 : 0);
