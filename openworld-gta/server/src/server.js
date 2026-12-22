import 'dotenv/config';
import express from 'express';
import http from 'http';
import cors from 'cors';
import { Server } from 'socket.io';
import { createStore } from './store/index.js';
import { WorldManager } from './game/worlds.js';
import { attachGameSocket } from './sockets/gameSocket.js';
import { Territory } from './game/territory.js';
import { Combat } from './game/combat.js';
import { hashPassword, verifyPassword, newToken, hashToken } from './auth.js';
import { validUsername, validPassword, RULES } from './game/rules.js';

export async function startServer({ port = process.env.PORT || 5000, quiet = false } = {}) {
  const store = await createStore();
  const worlds = new WorldManager(store);

  const origins = (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const corsOpt = origins.length ? { origin: origins } : { origin: true }; // no list -> any origin (development)

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // Render / most hosts sit behind one proxy: without this every player shares one IP (rate limit!)
  app.use(cors(corsOpt));
  app.use(express.json({ limit: '4kb' }));

  // tiny per-IP rate limit for the auth endpoints
  const hits = new Map();
  const limited = (req) => {
    const k = req.ip;
    const now = Date.now();
    const e = hits.get(k) || { n: 0, t: now };
    if (now - e.t > 60_000) { e.n = 0; e.t = now; }
    e.n++;
    hits.set(k, e);
    if (hits.size > 5000) hits.clear();
    return e.n > (Number(process.env.AUTH_RATE_LIMIT) || 20);
  };

  app.get('/health', (_req, res) => res.json({ ok: true, store: store.kind, worlds: worlds.stats() }));

  app.post('/api/register', async (req, res) => {
    if (limited(req)) return res.status(429).json({ error: 'too_many_requests' });
    const { username, password } = req.body || {};
    if (!validUsername(username)) return res.status(400).json({ error: 'bad_username' });
    if (!validPassword(password)) return res.status(400).json({ error: 'bad_password' });
    const { salt, hash } = hashPassword(password);
    const acc = await store.createAccount({ username, salt, hash });
    if (!acc) return res.status(409).json({ error: 'username_taken' });
    const token = newToken();
    await store.updateAccount(acc.id, { tokenHash: hashToken(token) });
    res.json({ token, username: acc.username });
  });

  app.post('/api/login', async (req, res) => {
    if (limited(req)) return res.status(429).json({ error: 'too_many_requests' });
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string') return res.status(400).json({ error: 'bad_request' });
    const acc = await store.getAccountByName(username);
    if (!acc || !verifyPassword(password, acc.salt, acc.hash)) return res.status(401).json({ error: 'wrong_credentials' });
    const token = newToken();
    await store.updateAccount(acc.id, { tokenHash: hashToken(token) });
    res.json({ token, username: acc.username });
  });

  app.use((err, _req, res, _next) => { console.error(err); res.status(500).json({ error: 'server_error' }); });

  const server = http.createServer(app);
  const io = new Server(server, { cors: corsOpt, maxHttpBufferSize: 4096, pingInterval: 10_000, pingTimeout: 15_000 });
  const territory = new Territory(store, worlds, io);
  const combat = new Combat(store, worlds, io);
  const game = attachGameSocket(io, store, worlds, territory, combat);
  territory.start();
  combat.start();

  await new Promise((r) => server.listen(port, r));
  const actual = server.address().port;
  if (!quiet) console.log(`Game server on :${actual} (store=${store.kind}, worlds hold ${RULES.MAX_PLAYERS_PER_WORLD}, ${RULES.MAX_GANGS_PER_WORLD} gangs)`);
  return {
    port: actual, store, worlds, io, game, territory, combat,
    async stop() { combat.stop(); territory.stop(); game.stop(); io.close(); await new Promise((r) => server.close(r)); await store.close(); },
  };
}

// run directly: `node src/server.js`
import { pathToFileURL } from 'node:url';
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer().catch((e) => { console.error(e); process.exit(1); });
}
