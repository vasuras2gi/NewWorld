import { RULES, CAN_INVITE, CAN_KICK, ROLES, validGangName, validTag } from '../game/rules.js';
import { hashToken } from '../auth.js';
import { DISTRICTS, maxDistrictsPerGang } from './../game/territory.js';

const finite = (...v) => v.every((n) => typeof n === 'number' && Number.isFinite(n));
const clean = (s, n) => String(s).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, n);
const roleRank = (r) => ROLES.indexOf(r);

export function attachGameSocket(io, store, worlds, territory, combat) {
  const online = new Map(); // accountId -> session

  // ---------------------------------------------------------------- helpers
  async function gangState(gid) {
    const g = await store.getGang(gid);
    if (!g) return null;
    const members = (await store.listMembers(gid)).sort((a, b) => roleRank(a.role) - roleRank(b.role));
    const held = territory.ownedBy(g.worldId, g.id);
    const income = territory.incomePerInterval(g.worldId, g.id);
    return {
      id: g.id, name: g.name, tag: g.tag, treasury: g.treasury, worldId: g.worldId, max: RULES.MAX_GANG_SIZE,
      districts: held, districtCap: maxDistrictsPerGang(), income,
      members: members.map((m) => ({ id: m.id, username: m.username, role: m.role, online: online.has(m.id) })),
    };
  }
  async function pushGang(gid) {
    const st = await gangState(gid);
    io.to(`gang:${gid}`).emit('gang:state', st);
  }
  async function invitesFor(accountId) {
    const list = await store.listInvitesFor(accountId);
    const out = [];
    for (const i of list) {
      const g = await store.getGang(i.gangId);
      const from = await store.getAccountById(i.fromAccountId);
      if (g) out.push({ id: i.id, gang: g.name, tag: g.tag, from: from ? from.username : '?' });
    }
    return out;
  }

  // move a session into a world (leaving the previous one). Throws 'world_full'.
  function enterWorld(s, worldId) {
    if (s.world && s.world.id === worldId) return;
    const member = !!s.account.gangId;
    if (!worlds.hasRoom(worldId, member)) throw new Error('world_full');
    if (s.world) s.world.remove(s);
    for (const r of s.socket.rooms) if (r.startsWith('world:')) s.socket.leave(r);
    worlds.ensure(worldId).add(s);
    s.socket.join(`world:${worldId}`);
    s.account.worldId = worldId;
    store.updateAccount(s.account.id, { worldId }).catch(() => {});
  }

  function setGangRoom(s, gid) {
    for (const r of s.socket.rooms) if (r.startsWith('gang:')) s.socket.leave(r);
    if (gid) s.socket.join(`gang:${gid}`);
  }

  async function reload(s) { s.account = await store.getAccountById(s.account.id); }

  // ---------------------------------------------------------------- auth
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth && socket.handshake.auth.token;
      if (!token || typeof token !== 'string') return next(new Error('no_token'));
      const account = await store.getAccountByTokenHash(hashToken(token));
      if (!account) return next(new Error('bad_token'));
      socket.data.account = account;
      next();
    } catch (e) { next(new Error('auth_failed')); }
  });

  // ---------------------------------------------------------------- connection
  io.on('connection', async (socket) => {
    const account = socket.data.account;
    const old = online.get(account.id);
    if (old) { old.socket.emit('kicked', 'logged_in_elsewhere'); old.socket.disconnect(true); }

    const s = {
      socket, account, world: null, sid: 0, known: null, sent: null, cell: 0,
      map: socket.handshake.auth && socket.handshake.auth.map === 'bay' ? 'bay' : 'classic',
      x: 0, y: 0, z: 0, ry: 0, fl: 0, seq: 0, hasPos: false, lastMove: 0, moveWin: 0, moveCnt: 0, chatTokens: 4, chatAt: Date.now(),
      gang: null,
    };
    online.set(account.id, s);
    combat.init(s);

    try {
      let worldId = account.worldId;
      if (account.gangId) {
        const g = await store.getGang(account.gangId);
        if (g) { worldId = g.worldId; s.gang = { id: g.id, name: g.name, tag: g.tag }; }
        else { await store.updateAccount(account.id, { gangId: null, role: null }); account.gangId = null; account.role = null; worldId = null; }
      }
      if (!worldId || !worlds.hasRoom(worldId, !!account.gangId)) worldId = account.gangId ? worldId : worlds.pickFreeAgentWorld();
      enterWorld(s, worldId);
    } catch (e) {
      socket.emit('fatal', e.message === 'world_full' ? 'world_full' : 'join_failed');
      socket.disconnect(true);
      online.delete(account.id);
      return;
    }
    if (account.gangId) { setGangRoom(s, account.gangId); pushGang(account.gangId).catch(() => {}); }

    await territory.ensureLoaded(s.world.id);
    socket.emit('hello', {
      districts: DISTRICTS.map((d) => [d.id, d.name, d.region, d.value, d.x, d.z, d.size]),
      territory: territory.snapshot(s.world.id),
      cap: maxDistrictsPerGang(),
      you: { id: account.id, username: account.username, cash: account.cash, sid: s.sid },
      combat: combat.stats(s),
      world: { id: s.world.id, players: s.world.size, cap: RULES.MAX_PLAYERS_PER_WORLD },
      gang: account.gangId ? await gangState(account.gangId) : null,
      invites: await invitesFor(account.id),
    });

    // ------------------------------------------------------------ movement
    socket.on('move', (m) => {
      if (!s.world || s.dead || !Array.isArray(m) || m.length < 5) return;
      const now = Date.now();
      if (now - s.moveWin > 1000) { s.moveWin = now; s.moveCnt = 0; }
      if (++s.moveCnt > RULES.MOVE_PER_SEC) return;
      const [x, y, z, ry, fl] = m;
      if (!finite(x, y, z, ry) || Math.abs(x) > RULES.WORLD_LIMIT || Math.abs(z) > RULES.WORLD_LIMIT || Math.abs(y) > 2000) return;
      if (s.hasPos) {
        const dt = Math.max(0.02, (now - s.lastMove) / 1000);
        const dist = Math.hypot(x - s.x, z - s.z);
        if (dist > 6 && dist / dt > RULES.MAX_SPEED) { socket.emit('snapback', [s.x, s.y, s.z]); return; }
      }
      s.lastMove = now;
      s.hasPos = true;
      s.x = x; s.y = y; s.z = z; s.ry = ry; s.fl = Number.isFinite(fl) ? fl | 0 : 0;
      s.seq++;
      s.world.moved(s);
    });

    // ------------------------------------------------------------ combat
    socket.on('hit', (m, ack) => {
      const r = combat.hit(s, m);
      if (typeof ack === 'function') ack(r);
    });
    socket.on('explode', (m, ack) => {
      const r = combat.explode(s, m);
      if (typeof ack === 'function') ack(r);
    });
    socket.on('died', () => combat.localDeath(s));
    socket.on('respawned', () => combat.revive(s));

    // ------------------------------------------------------------ chat
    socket.on('chat', (msg, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      const now = Date.now();
      s.chatTokens = Math.min(4, s.chatTokens + (now - s.chatAt) / 1000);
      s.chatAt = now;
      if (s.chatTokens < 1) return reply({ ok: false, error: 'slow_down' });
      s.chatTokens -= 1;
      const text = msg && typeof msg.text === 'string' ? clean(msg.text, 200) : '';
      if (!text) return reply({ ok: false, error: 'empty' });
      const payload = { from: account.username, tag: s.gang ? s.gang.tag : null, text, t: now };
      if (msg.scope === 'gang') {
        if (!s.gang) return reply({ ok: false, error: 'no_gang' });
        io.to(`gang:${s.gang.id}`).emit('chat', { ...payload, scope: 'gang' });
      } else if (s.world) {
        io.to(`world:${s.world.id}`).emit('chat', { ...payload, scope: 'world' });
      }
      reply({ ok: true });
    });

    // ------------------------------------------------------------ gangs
    const handle = (name, fn) => socket.on(name, async (arg, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try { reply({ ok: true, ...(await fn(arg || {})) }); }
      catch (e) {
        if (e && e.code) reply({ ok: false, error: e.code });
        else { console.error(`[${name}]`, e); reply({ ok: false, error: 'server_error' }); }
      }
    });
    const fail = (code) => { const e = new Error(code); e.code = code; throw e; };

    handle('gang:create', async ({ name, tag }) => {
      if (!validGangName(name)) fail('bad_name');
      tag = String(tag || '').toUpperCase();
      if (!validTag(tag)) fail('bad_tag');
      name = name.trim();
      return worlds.exclusive(async () => {
        await reload(s);
        if (s.account.gangId) fail('already_in_gang');
        const prevWorld = s.world && s.world.id;
        const worldId = await worlds.pickGangWorld(prevWorld);
        const g = await store.createGang({ name, tag, bossId: account.id, worldId });
        if (!g) fail('name_or_tag_taken');
        try { s.account.gangId = g.id; enterWorld(s, worldId); }
        catch (e) { await store.deleteGang(g.id); s.account.gangId = null; fail('world_full'); }
        await store.updateAccount(account.id, { gangId: g.id, role: 'boss', worldId });
        await store.deleteInvitesFor(account.id);
        s.gang = { id: g.id, name: g.name, tag: g.tag };
        setGangRoom(s, g.id);
        await territory.ensureLoaded(worldId);
        if (prevWorld !== worldId) {
          socket.emit('world', { id: s.world.id, players: s.world.size, cap: RULES.MAX_PLAYERS_PER_WORLD });
          socket.emit('territory', territory.snapshot(worldId));
        }
        const state = await gangState(g.id);
        socket.emit('gang:state', state);
        return { gang: state };
      });
    });

    handle('gang:invite', async ({ username }) => {
      await reload(s);
      if (!s.account.gangId) fail('no_gang');
      if (!CAN_INVITE.has(s.account.role)) fail('no_permission');
      const target = typeof username === 'string' ? await store.getAccountByName(username) : null;
      if (!target) fail('no_such_player');
      if (target.id === account.id) fail('self');
      if (target.gangId) fail('target_in_gang');
      const members = await store.listMembers(s.account.gangId);
      if (members.length >= RULES.MAX_GANG_SIZE) fail('gang_full');
      const inv = await store.createInvite({ gangId: s.account.gangId, toAccountId: target.id, fromAccountId: account.id, ttl: RULES.INVITE_TTL_MS });
      const t = online.get(target.id);
      if (t) t.socket.emit('invites', await invitesFor(target.id));
      return { inviteId: inv.id };
    });

    handle('business:buy', async ({ district, type }) => {
      await reload(s);
      if (!s.account.gangId) fail('no_gang');
      if (s.account.role !== 'boss' && s.account.role !== 'underboss') fail('no_permission');
      const r = await territory.buyBusiness(s.world.id, s.account.gangId, district, type);
      if (!r.ok) fail(r.error);
      await pushGang(s.account.gangId);
      return {};
    });

    handle('gang:invites', async () => ({ invites: await invitesFor(account.id) }));

    handle('gang:accept', async ({ inviteId }) => {
      return worlds.exclusive(async () => {
        await reload(s);
        if (s.account.gangId) fail('already_in_gang');
        const inv = await store.getInvite(inviteId);
        if (!inv || inv.toAccountId !== account.id || inv.expiresAt < Date.now()) fail('invite_invalid');
        const g = await store.getGang(inv.gangId);
        if (!g) { await store.deleteInvite(inv.id); fail('invite_invalid'); }
        const members = await store.listMembers(g.id);
        if (members.length >= RULES.MAX_GANG_SIZE) fail('gang_full');
        const prevWorld = s.world && s.world.id;
        s.account.gangId = g.id;
        try { enterWorld(s, g.worldId); } catch (e) { s.account.gangId = null; fail('world_full'); }
        await store.updateAccount(account.id, { gangId: g.id, role: 'recruit', worldId: g.worldId });
        await store.deleteInvitesFor(account.id);
        s.gang = { id: g.id, name: g.name, tag: g.tag };
        setGangRoom(s, g.id);
        await territory.ensureLoaded(g.worldId);
        if (prevWorld !== g.worldId) {
          socket.emit('world', { id: s.world.id, players: s.world.size, cap: RULES.MAX_PLAYERS_PER_WORLD });
          socket.emit('territory', territory.snapshot(g.worldId));
        }
        pushGang(g.id).catch(() => {});
        return { gang: await gangState(g.id) };
      });
    });

    handle('gang:decline', async ({ inviteId }) => {
      const inv = await store.getInvite(inviteId);
      if (inv && inv.toAccountId === account.id) await store.deleteInvite(inv.id);
      return { invites: await invitesFor(account.id) };
    });

    async function removeFromGang(targetAccountId) {
      const target = await store.getAccountById(targetAccountId);
      if (!target || !target.gangId) return;
      const gid = target.gangId;
      await store.updateAccount(target.id, { gangId: null, role: null });
      const t = online.get(target.id);
      if (t) {
        t.account.gangId = null; t.account.role = null; t.gang = null;
        setGangRoom(t, null);
        t.socket.emit('gang:state', null);
      }
      const rest = await store.listMembers(gid);
      if (rest.length === 0) {
        const g = await store.getGang(gid);
        if (g) await territory.releaseGang(gid, g.worldId);
        await store.deleteGang(gid);
        return;
      }
      if (target.role === 'boss') { // succession: highest remaining rank, oldest account first
        rest.sort((a, b) => roleRank(a.role) - roleRank(b.role) || a.createdAt - b.createdAt);
        await store.updateAccount(rest[0].id, { role: 'boss' });
        await store.updateGang(gid, { bossId: rest[0].id });
      }
      await pushGang(gid);
    }

    handle('gang:leave', async () => {
      await reload(s);
      if (!s.account.gangId) fail('no_gang');
      await removeFromGang(account.id);
      return {};
    });

    handle('gang:kick', async ({ accountId }) => {
      await reload(s);
      if (!s.account.gangId) fail('no_gang');
      if (!CAN_KICK.has(s.account.role)) fail('no_permission');
      const t = await store.getAccountById(accountId);
      if (!t || t.gangId !== s.account.gangId) fail('not_a_member');
      if (t.role === 'boss' || roleRank(t.role) <= roleRank(s.account.role)) fail('no_permission');
      await removeFromGang(t.id);
      return {};
    });

    handle('gang:role', async ({ accountId, role }) => {
      await reload(s);
      if (s.account.role !== 'boss') fail('no_permission');
      if (!['underboss', 'captain', 'member', 'recruit'].includes(role)) fail('bad_role');
      const t = await store.getAccountById(accountId);
      if (!t || t.gangId !== s.account.gangId || t.id === account.id) fail('not_a_member');
      await store.updateAccount(t.id, { role });
      await pushGang(s.account.gangId);
      return {};
    });

    // ------------------------------------------------------------ disconnect
    socket.on('disconnect', () => {
      if (online.get(account.id) === s) online.delete(account.id);
      if (s.world) s.world.remove(s);
      if (s.account.gangId) pushGang(s.account.gangId).catch(() => {});
    });
  });

  // ---------------------------------------------------------------- snapshot tick (area of interest + deltas)
  let tick = 0;
  const buf = [];
  const timer = setInterval(() => {
    tick++;
    for (const world of worlds.worlds.values()) {
      if (world.size < 2) {
        for (const s of world.sessions) if (s.known.size) { s.socket.emit('snap', { g: [...s.known] }); s.known.clear(); s.sent.clear(); }
        continue;
      }
      for (const s of world.sessions) {
        const near = world.nearby(s, RULES.AOI_RADIUS, buf);
        const p = [], info = [], seen = new Set();
        for (let i = 0; i < near.length; i++) {
          const o = near[i];
          seen.add(o.sid);
          if (!s.known.has(o.sid)) {
            s.known.add(o.sid);
            info.push([o.sid, o.account.username, o.gang ? o.gang.tag : '']);
            p.push([o.sid, r1(o.x), r1(o.y), r1(o.z), r2(o.ry), o.dead ? o.fl | 4 : o.fl]);
            s.sent.set(o.sid, o.seq);
          } else if (s.sent.get(o.sid) !== o.seq) {
            const far = o._d2 > RULES.AOI_FAR * RULES.AOI_FAR;
            if (far && (tick & 1)) continue; // far players: half rate
            p.push([o.sid, r1(o.x), r1(o.y), r1(o.z), r2(o.ry), o.dead ? o.fl | 4 : o.fl]);
            s.sent.set(o.sid, o.seq);
          }
        }
        let gone = null;
        for (const sid of s.known) if (!seen.has(sid)) { (gone || (gone = [])).push(sid); }
        if (gone) for (const sid of gone) { s.known.delete(sid); s.sent.delete(sid); }
        if (p.length || gone) {
          const msg = {};
          if (p.length) msg.p = p;
          if (info.length) msg.i = info;
          if (gone) msg.g = gone;
          s.socket.volatile.emit('snap', msg);
        }
      }
    }
  }, 1000 / RULES.TICK_HZ);
  timer.unref();

  return { online, stop: () => clearInterval(timer) };
}

const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
