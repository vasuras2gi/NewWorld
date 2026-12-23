// Load test: one world full of bots (default 100) moving, shooting and chatting for a while.
// Run: node src/test/load.mjs [players=100] [seconds=20]
// Reports server tick cost (event-loop lag), CPU, memory and bandwidth. In-memory store, same process as the bots,
// so the numbers are pessimistic (the bots also use the CPU).
process.env.AUTH_RATE_LIMIT = '100000';
import { io } from 'socket.io-client';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { startServer } from '../server.js';
import { RULES } from '../game/rules.js';

const N = Math.min(+process.argv[2] || 100, RULES.MAX_PLAYERS_PER_WORLD);
const SECS = +process.argv[3] || 20;
const srv = await startServer({ port: 0, quiet: true });
const base = `http://localhost:${srv.port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = async (path, body) => (await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();

const bots = [];
let snaps = 0, snapEntries = 0, bytes = 0, hurts = 0, errors = 0;
const t0 = Date.now();
for (let i = 0; i < N; i++) {
  const r = await post('/api/register', { username: 'load' + i, password: 'secret123' });
  const sock = io(base, { auth: { token: r.token }, transports: ['websocket'], forceNew: true });
  const b = { sock, x: 0, z: 0, a: Math.random() * 6, sid: null };
  sock.on('snap', (m) => { snaps++; snapEntries += (m.p ? m.p.length : 0) + (m.i ? m.i.length : 0); bytes += JSON.stringify(m).length; b.seen = (m.p || []).map((p) => p[0]); });
  sock.on('hurt', () => { hurts++; });
  sock.on('connect_error', () => { errors++; });
  b.hello = await new Promise((res) => { sock.once('hello', res); setTimeout(() => res(null), 5000); });
  if (!b.hello) { errors++; continue; }
  b.sid = b.hello.you.sid;
  // everybody spawns in a 120 m square: worst case for the area-of-interest (everyone sees everyone)
  b.x = (Math.random() - 0.5) * 120; b.z = (Math.random() - 0.5) * 120;
  sock.emit('move', [b.x, 0, b.z, 0, 0]);
  bots.push(b);
}
const connectMs = Date.now() - t0;
const lag = monitorEventLoopDelay({ resolution: 5 });
lag.enable();
const cpu0 = process.cpuUsage();
const timers = bots.map((b) => setInterval(() => {
  b.a += (Math.random() - 0.5) * 0.6;
  b.x += Math.cos(b.a) * 1.2; b.z += Math.sin(b.a) * 1.2; // ~12 m/s at 10 Hz
  b.x = Math.max(-60, Math.min(60, b.x)); b.z = Math.max(-60, Math.min(60, b.z));
  b.sock.volatile.emit('move', [b.x, 0, b.z, b.a, 0]);
  if (Math.random() < 0.05 && b.seen && b.seen.length) b.sock.emit('hit', { t: b.seen[(Math.random() * b.seen.length) | 0], w: 'smg', z: 'torso' }, () => {});
  if (Math.random() < 0.004) b.sock.emit('chat', { scope: 'world', text: 'hello' }, () => {});
}, 100));
await sleep(SECS * 1000);
timers.forEach(clearInterval);
lag.disable();
const cpu = process.cpuUsage(cpu0);
const mem = process.memoryUsage();
const online = srv.worlds.worlds.size ? [...srv.worlds.worlds.values()].map((w) => w.size) : [];
console.log(JSON.stringify({
  players: bots.length, worlds: online, connectSeconds: +(connectMs / 1000).toFixed(1), errors,
  eventLoopLagMs: { mean: +(lag.mean / 1e6).toFixed(2), p99: +(lag.percentile(99) / 1e6).toFixed(2), max: +(lag.max / 1e6).toFixed(2) },
  cpuPercentOfOneCore: +(((cpu.user + cpu.system) / 1000 / (SECS * 1000)) * 100).toFixed(0),
  rssMB: Math.round(mem.rss / 1048576), heapMB: Math.round(mem.heapUsed / 1048576),
  snapshotsPerSecPerPlayer: +(snaps / SECS / Math.max(1, bots.length)).toFixed(1),
  avgEntriesPerSnapshot: +(snapEntries / Math.max(1, snaps)).toFixed(1),
  downloadKBsPerPlayer: +(bytes / 1024 / SECS / Math.max(1, bots.length)).toFixed(1),
  hurtEvents: hurts,
}, null, 1));
for (const b of bots) b.sock.close();
await srv.stop();
process.exit(0);
