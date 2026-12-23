process.env.AUTH_RATE_LIMIT = '100000';
// End-to-end check of the multiplayer server rules. Run: node src/test/smoke.mjs  (memory store, random port)
import { io } from 'socket.io-client';
import { startServer } from '../server.js';
import { RULES } from '../game/rules.js';

const srv = await startServer({ port: 0, quiet: true });
const base = `http://localhost:${srv.port}`;
let pass = 0, failN = 0;
const ok = (c, m) => { if (c) pass++; else { failN++; console.log('FAIL:', m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = async (path, body) => (await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();

const clients = [];
async function player(name) {
  let r = await post('/api/register', { username: name, password: 'secret123' });
  const sock = io(base, { auth: { token: r.token }, transports: ['websocket'], forceNew: true });
  const c = { name, sock, snaps: [], chats: [], hello: null, gang: undefined, invites: [], kicked: false };
  sock.on('snap', (m) => c.snaps.push(m));
  sock.on('chat', (m) => c.chats.push(m));
  sock.on('gang:state', (g) => { c.gang = g; });
  sock.on('invites', (i) => { c.invites = i; });
  sock.on('world', (w) => { c.worldMsg = w; });
  c.hello = await new Promise((res, rej) => { sock.once('hello', res); sock.once('connect_error', rej); sock.once('fatal', (e) => rej(new Error(e))); });
  clients.push(c);
  c.emit = (ev, arg) => new Promise((res) => sock.emit(ev, arg, res));
  return c;
}

// ---- auth
ok((await post('/api/register', { username: 'ab', password: 'secret123' })).error === 'bad_username', 'short username rejected');
ok((await post('/api/register', { username: 'okname', password: '123' })).error === 'bad_password', 'short password rejected');
const dupA = await post('/api/register', { username: 'Dupe', password: 'secret123' });
ok(!!dupA.token, 'register ok');
ok((await post('/api/register', { username: 'dupe', password: 'secret123' })).error === 'username_taken', 'case-insensitive duplicate rejected');
ok((await post('/api/login', { username: 'Dupe', password: 'wrong' })).error === 'wrong_credentials', 'wrong password rejected');
ok(!!(await post('/api/login', { username: 'dupe', password: 'secret123' })).token, 'login ok');
const bad = io(base, { auth: { token: 'nope' }, transports: ['websocket'], forceNew: true, reconnection: false });
ok(await new Promise((r) => { bad.once('connect_error', () => r(true)); bad.once('connect', () => r(false)); }), 'bad token refused');
bad.close();

// ---- gangs
const boss = await player('boss1');
const mate = await player('mate1');
ok(boss.hello.world.id === 'w1' && mate.hello.world.id === 'w1', 'free agents start in w1');
let r = await boss.emit('gang:create', { name: 'Red Dragons', tag: 'RD' });
ok(r.ok && r.gang.members.length === 1 && r.gang.members[0].role === 'boss', 'gang created, creator is boss');
await sleep(50);
ok(boss.gang && boss.gang.tag === 'RD', 'creator receives gang:state');
ok(boss.worldMsg === undefined, 'no world-change event when the gang is founded in the current world');
ok((await boss.emit('gang:create', { name: 'Again', tag: 'AG' })).error === 'already_in_gang', 'cannot create a 2nd gang');
ok((await mate.emit('gang:create', { name: 'Red Dragons', tag: 'XX' })).error === 'name_or_tag_taken', 'duplicate gang name rejected');
ok((await mate.emit('gang:create', { name: 'x', tag: 'XX' })).error === 'bad_name', 'bad gang name rejected');
ok((await mate.emit('gang:invite', { username: 'boss1' })).error === 'no_gang', 'invite without a gang rejected');
r = await boss.emit('gang:invite', { username: 'mate1' });
ok(r.ok, 'boss can invite');
await sleep(100);
ok(mate.invites.length === 1, 'invitee notified live');
r = await mate.emit('gang:accept', { inviteId: mate.invites[0].id });
ok(r.ok && r.gang.members.length === 2, 'invite accepted');
await sleep(100);
ok(boss.gang && boss.gang.members.length === 2, 'boss sees roster update live');
const third = await player('third1');
ok((await mate.emit('gang:invite', { username: 'third1' })).error === 'no_permission', 'recruit cannot invite');
ok((await mate.emit('gang:kick', { accountId: boss.hello.you.id })).error === 'no_permission', 'recruit cannot kick the boss');
ok((await boss.emit('gang:role', { accountId: mate.hello.you.id, role: 'captain' })).ok, 'boss can promote');
ok((await mate.emit('gang:invite', { username: 'third1' })).ok, 'captain can invite');

// ---- gang size cap (20)
const members = [];
for (let i = 0; i < 19; i++) members.push(await player(`fill${i}`));
let accepted = 0;
for (const m of members) {
  const inv = await boss.emit('gang:invite', { username: m.name });
  if (!inv.ok) { ok(inv.error === 'gang_full', `unexpected invite error ${inv.error}`); continue; }
  await sleep(10);
  const a = await m.emit('gang:accept', { inviteId: m.invites[0].id });
  if (a.ok) accepted++; else ok(a.error === 'gang_full', `unexpected accept error ${a.error}`);
}
ok(accepted === 18, `gang stops at ${RULES.MAX_GANG_SIZE} members (accepted ${accepted} more, expected 18)`);
const sizeNow = (await boss.emit('gang:invite', { username: 'third1' }));
ok(sizeNow.error === 'gang_full', 'full gang cannot invite more');

// ---- 5 gangs per world
const founders = [];
for (let i = 0; i < 6; i++) {
  const f = await player(`found${i}`);
  const g = await f.emit('gang:create', { name: `Crew ${i}`, tag: `C${i}` });
  founders.push({ f, g });
}
const worldsOf = founders.map((x) => x.g.gang.worldId);
const w1Count = 1 + worldsOf.filter((w) => w === 'w1').length; // Red Dragons already in w1
ok(w1Count === RULES.MAX_GANGS_PER_WORLD, `w1 holds exactly ${RULES.MAX_GANGS_PER_WORLD} gangs (has ${w1Count})`);
ok(worldsOf[5] === 'w2', 'the 6th gang is founded in w2');
await sleep(100);
ok(founders[5].f.worldMsg && founders[5].f.worldMsg.id === 'w2', 'founder was told they moved world');

// ---- area of interest + deltas
const a = await player('aoiA'), b = await player('aoiB'), far = await player('aoiFar');
for (const c of [a, b, far]) { ok(!!c.hello.world.id, 'joined'); }
const sameWorld = [a, b, far].every((c) => c.hello.world.id === a.hello.world.id);
ok(sameWorld, 'aoi test clients share a world');
a.sock.emit('move', [1000, 0, 1000, 0, 0]);
b.sock.emit('move', [1050, 0, 1000, 1.5, 1]);
far.sock.emit('move', [-2000, 0, -2000, 0, 0]);
await sleep(400);
const infoA = a.snaps.flatMap((s) => s.i || []);
ok(infoA.some((i) => i[1] === 'aoiB'), 'A sees nearby B (name included on first sight)');
ok(!infoA.some((i) => i[1] === 'aoiFar'), 'A does not see the far player');
const before = a.snaps.length;
await sleep(300);
ok(a.snaps.length === before, 'no snapshot spam when nobody moves (delta)');
b.sock.emit('move', [1051, 0, 1000, 1.5, 1]);
await sleep(300);
ok(a.snaps.length > before, 'a move produces an update');
// walk out of the area in legal hops (a 450 m teleport would be rejected by the speed check)
for (let x = 1100; x <= 1300; x += 50) { b.sock.emit('move', [x, 0, 1000, 0, 0]); await sleep(700); }
await sleep(300);
ok(a.snaps.some((s) => (s.g || []).length), 'B leaving the area is reported as gone');

// ---- speed hack
let snapback = null;
a.sock.on('snapback', (p) => { snapback = p; });
a.sock.emit('move', [1000, 0, 1000, 0, 0]);
await sleep(60);
a.sock.emit('move', [5000, 0, 5000, 0, 0]);
await sleep(200);
ok(!!snapback, 'teleport is refused with a snapback');

// ---- chat scopes
boss.chats.length = 0; mate.chats.length = 0; far.chats.length = 0;
await boss.emit('chat', { scope: 'gang', text: 'hello crew' });
await sleep(150);
ok(mate.chats.some((c) => c.text === 'hello crew' && c.scope === 'gang'), 'gang chat reaches gang members');
ok(!far.chats.some((c) => c.text === 'hello crew'), 'gang chat does not leak to outsiders');
ok((await far.emit('chat', { scope: 'gang', text: 'x' })).error === 'no_gang', 'no gang chat without a gang');
let limited = 0;
for (let i = 0; i < 8; i++) if ((await third.emit('chat', { scope: 'world', text: 'spam' + i })).error === 'slow_down') limited++;
ok(limited > 0, 'chat spam is rate limited');

// ---- reconnect keeps gang + world
{
  const who = founders[2];
  const gid = who.g.gang.id, wid = who.g.gang.worldId;
  who.f.sock.close();
  await sleep(150);
  const login = await post('/api/login', { username: 'found2', password: 'secret123' });
  const s2 = io(base, { auth: { token: login.token }, transports: ['websocket'], forceNew: true });
  const h = await new Promise((res) => s2.once('hello', res));
  ok(h.gang && h.gang.id === gid && h.world.id === wid, 'reconnect restores gang and world');
  const s3 = io(base, { auth: { token: login.token }, transports: ['websocket'], forceNew: true });
  const kicked = await new Promise((res) => { s2.once('kicked', () => res(true)); setTimeout(() => res(false), 1500); });
  ok(kicked, 'second login kicks the first session');
  s2.close(); s3.close();
}

// ---- boss succession + leave
const cap = members[0];
ok((await boss.emit('gang:leave', {})).ok, 'boss can leave');
await sleep(150);
const st = mate.gang;
ok(st && st.members.some((m) => m.id === mate.hello.you.id && m.role === 'boss'), 'highest-ranked member (captain) becomes boss');
ok((await boss.emit('gang:leave', {})).error === 'no_gang', 'leaving twice rejected');

// ---- free-agent cap (80) + world cap
const crowd = [];
for (let i = 0; i < 90; i++) {
  try { crowd.push(await player(`crowd${i}`)); } catch (e) { ok(false, 'crowd join failed ' + e.message); }
}
const perWorld = {};
for (const c of clients) { if (!c.sock.connected) continue; }
for (const w of srv.worlds.worlds.values()) perWorld[w.id] = w.size;
ok(Object.values(perWorld).every((n) => n <= RULES.MAX_PLAYERS_PER_WORLD), 'no world exceeds 100 players: ' + JSON.stringify(perWorld));
const freeOnly = [...srv.worlds.worlds.values()].map((w) => w.size);
ok(freeOnly.length >= 2, 'overflow opened a second world');

console.log(`\n${pass} passed, ${failN} failed`);
for (const c of clients) c.sock.close();
await srv.stop();
process.exit(failN ? 1 : 0);
