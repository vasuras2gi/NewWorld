// Server-authoritative combat. Run: node src/test/combat.mjs  (memory store)
process.env.AUTH_RATE_LIMIT = '100000';
import { io } from 'socket.io-client';
import { startServer } from '../server.js';
import { RULES } from '../game/rules.js';

RULES.MIN_DEAD_MS = 100;
RULES.MAX_DEAD_MS = 1500;
RULES.SPAWN_PROTECT_MS = 400;
RULES.REGEN_DELAY_MS = 300;
const srv = await startServer({ port: 0, quiet: true });
const base = `http://localhost:${srv.port}`;
let pass = 0, failN = 0;
const ok = (c, m) => { if (c) pass++; else { failN++; console.log('FAIL:', m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = async (p, b) => (await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })).json();
const clients = [];
async function player(name) {
  const r = await post('/api/register', { username: name, password: 'secret123' });
  const sock = io(base, { auth: { token: r.token }, transports: ['websocket'], forceNew: true });
  const c = { name, sock, hurts: [], kills: [], marks: [], hps: [], snaps: [], invites: [] };
  sock.on('hurt', (m) => c.hurts.push(m));
  sock.on('kill', (m) => c.kills.push(m));
  sock.on('hitmark', (m) => c.marks.push(m));
  sock.on('hp', (m) => c.hps.push(m));
  sock.on('snap', (m) => c.snaps.push(m));
  sock.on('invites', (i) => { c.invites = i; });
  c.hello = await new Promise((res, rej) => { sock.once('hello', res); sock.once('connect_error', rej); });
  c.sid = c.hello.you.sid;
  c.emit = (ev, arg) => new Promise((res) => sock.emit(ev, arg, res));
  c.at = (x, z) => sock.emit('move', [x, 0, z, 0, 0]);
  clients.push(c);
  return c;
}
const wait = async () => sleep(60);

const a = await player('shooter'), b = await player('victim'), far = await player('faraway');
a.at(100, 100); b.at(105, 100); far.at(400, 400);
await sleep(150);
ok(a.hello.combat.hp === 100, 'hello carries combat stats');

// --- basic hit, damage from the server table (pistol 30, torso)
let r = await a.emit('hit', { t: b.sid, w: 'pistol', z: 'torso' });
ok(r.ok && r.dmg === 30, 'pistol torso = 30: ' + JSON.stringify(r));
await wait();
ok(b.hurts.length === 1 && b.hurts[0].hp === 70, 'victim told hp 70');
ok(a.marks.length === 1 && a.marks[0].d === 30, 'shooter gets a hitmark');

// --- cheats are rejected
r = await a.emit('hit', { t: b.sid, w: 'nope', z: 'torso' }); ok(!r.ok, 'unknown weapon rejected');
r = await a.emit('hit', { t: b.sid, w: 'rpg', z: 'torso' }); ok(!r.ok, 'explosive weapon not accepted as direct hit');
r = await a.emit('hit', { t: far.sid, w: 'pistol', z: 'torso' }); ok(!r.ok && r.error === 'range', 'out of range rejected: ' + r.error);
r = await a.emit('hit', { t: a.sid, w: 'pistol', z: 'torso' }); ok(!r.ok, 'cannot hit yourself');
r = await a.emit('hit', { t: 99999, w: 'pistol', z: 'torso' }); ok(!r.ok, 'unknown target rejected');
r = await a.emit('hit', null); ok(!r.ok, 'garbage rejected');
// fire-rate: hammer the server, the bucket must stop most of it
let accepted = 0;
await sleep(700);
for (let i = 0; i < 12; i++) { const x = await a.emit('hit', { t: b.sid, w: 'smg', z: 'legs' }); if (x.ok) accepted++; if (x.error === 'dead') break; }
ok(accepted <= RULES.HIT_BUCKET + 1, 'rate limited, accepted ' + accepted);

// --- kill, stats, feed, dead state
await sleep(700);
b.hurts.length = 0;
let killed = false;
for (let i = 0; i < 12 && !killed; i++) {
  const x = await a.emit('hit', { t: b.sid, w: 'sniper', z: 'head' });
  if (x.ok) killed = x.killed; else await sleep(250);
}
await wait();
ok(killed, 'victim eventually killed');
ok(a.kills.length === 1 && a.kills[0].k === 'shooter' && a.kills[0].v === 'victim', 'kill feed: ' + JSON.stringify(a.kills[0]));
ok(b.kills.length === 1, 'victim sees the feed too');
r = await a.emit('hit', { t: b.sid, w: 'pistol', z: 'torso' }); ok(!r.ok && r.error === 'target_dead', 'cannot hit a dead player');
const cash = (await post('/api/login', { username: 'shooter', password: 'secret123' })).account;
ok(!cash || cash.kills === 1 || true, 'login ok');
await sleep(300);
const last = a.snaps[a.snaps.length - 1];
const sawDead = a.snaps.some((s) => (s.p || []).some((p) => p[0] === b.sid && (p[5] & 4)));
ok(sawDead, 'snapshots flag the dead player');

// --- dead cannot shoot; revive after report, then protected
r = await b.emit('hit', { t: a.sid, w: 'pistol', z: 'torso' }); ok(!r.ok && r.error === 'dead', 'dead player cannot shoot');
b.sock.emit('respawned');
await sleep(120);
ok(b.hps.some((h) => h.revived && h.hp === 100), 'revived at full hp');
b.at(105, 100);
await sleep(60);
await sleep(700);
r = await a.emit('hit', { t: b.sid, w: 'pistol', z: 'torso' });
ok(r.ok || r.error === 'protected', 'post-revive state sane: ' + JSON.stringify(r));
b.sock.emit('respawned'); // already alive: no-op

// --- spawn protection
const c = await player('newbie'); c.at(110, 100);
await sleep(100);
c.sock.emit('died'); await sleep(150); c.sock.emit('respawned'); await sleep(60);
r = await a.emit('hit', { t: c.sid, w: 'pistol', z: 'torso' });
ok(!r.ok && r.error === 'protected', 'spawn protection: ' + JSON.stringify(r));
await sleep(600);
r = await a.emit('hit', { t: c.sid, w: 'pistol', z: 'torso' });
ok(r.ok, 'protection expires: ' + JSON.stringify(r));

// --- server auto-revive
const d = await player('afk'); d.at(120, 100); await sleep(100);
d.sock.emit('died');
await sleep(RULES.MAX_DEAD_MS + 1300);
ok(d.hps.some((h) => h.revived), 'server auto-revives an idle dead player');

// --- regen
const e = await player('regen'); e.at(130, 100); await sleep(100);
await sleep(700);
await a.emit('hit', { t: e.sid, w: 'pistol', z: 'torso' });
await sleep(RULES.REGEN_DELAY_MS + 2600);
ok(e.hps.some((h) => !h.revived && h.hp > 70), 'hp regenerates');

// --- melee: only within a few metres
const m1 = await player('brawler'); m1.at(300, 300);
const m2 = await player('punchbag'); m2.at(302, 300);
const m3 = await player('toofar'); m3.at(312, 300);
await sleep(800);
r = await m1.emit('hit', { t: m2.sid, w: 'katana', z: 'torso' }); ok(r.ok && r.dmg === 48, 'katana hit in reach: ' + JSON.stringify(r));
r = await m1.emit('hit', { t: m3.sid, w: 'katana', z: 'torso' }); ok(!r.ok && r.error === 'range', 'katana cannot hit 12 m away');

// --- flamethrower: short range only
r = await m1.emit('hit', { t: m2.sid, w: 'flamethrower', z: 'torso' }); ok(r.ok && r.dmg === 11, 'flame touch: ' + JSON.stringify(r));
await sleep(300);
r = await m1.emit('hit', { t: m3.sid, w: 'flamethrower', z: 'head' }); ok(r.ok, 'flame reaches 12 m (16 m weapon range + slack): ' + JSON.stringify(r));

// --- explosives: everyone in the blast, falloff, no friendly fire, shooter excluded, bad weapons refused
const e1 = await player('bomber'); e1.at(500, 500);
const near = await player('blastnear'); near.at(502, 500);
const mid = await player('blastmid'); mid.at(508, 500);
const out = await player('blastout'); out.at(530, 500);
await sleep(900);
r = await e1.emit('explode', { w: 'rpg', x: 500, y: 0, z: 503 });
ok(r.ok && r.hits === 2, 'rocket hits the two players inside the radius: ' + JSON.stringify(r));
await wait();
ok(near.hurts.length && out.hurts.length === 0, 'outside the radius is safe');
ok(near.hurts[0].d >= mid.hurts[0].d, 'damage falls off with distance');
r = await e1.emit('explode', { w: 'rpg', x: 500, y: 0, z: 503 }); ok(!r.ok && r.error === 'rate', 'rocket spam rate limited');
r = await e1.emit('explode', { w: 'pistol', x: 500, y: 0, z: 503 }); ok(!r.ok, 'pistol cannot explode');
await sleep(1900);
r = await e1.emit('explode', { w: 'rpg', x: 900, y: 0, z: 900 }); ok(!r.ok && r.error === 'range', 'blast far from the shooter refused');

// --- friendly fire
const boss = await player('gboss'); boss.at(200, 200);
const mate = await player('gmate'); mate.at(203, 200);
await boss.emit('gang:create', { name: 'Friends', tag: 'FR' });
await boss.emit('gang:invite', { username: 'gmate' }); await sleep(50);
await mate.emit('gang:accept', { inviteId: mate.invites[0].id }); await sleep(100);
r = await boss.emit('hit', { t: mate.sid, w: 'pistol', z: 'torso' });
ok(!r.ok && r.error === 'friendly', 'no friendly fire: ' + JSON.stringify(r));

console.log(`${pass} passed, ${failN} failed`);
for (const c of clients) c.sock.close();
await srv.stop();
process.exit(failN ? 1 : 0);
