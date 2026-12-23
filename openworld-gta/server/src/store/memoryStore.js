import crypto from 'node:crypto';

// In-memory store: used when MONGODB_URI is not set (local development). NOT persistent across restarts.
const id = () => crypto.randomBytes(8).toString('hex');

export function createMemoryStore() {
  const accounts = new Map();
  const gangs = new Map();
  const invites = new Map();
  const territory = new Map(); // `${worldId}|${districtId}` -> { worldId, districtId, gangId, capturedAt }
  const clone = (o) => (o ? structuredClone(o) : null);

  return {
    kind: 'memory',
    async close() {},

    async createAccount({ username, salt, hash }) {
      const key = username.toLowerCase();
      for (const a of accounts.values()) if (a.key === key) return null;
      const a = { id: id(), key, username, salt, hash, tokenHash: null, gangId: null, role: null, worldId: null, cash: 2500, kills: 0, deaths: 0, createdAt: Date.now() };
      accounts.set(a.id, a);
      return clone(a);
    },
    async getAccountByName(username) {
      const key = username.toLowerCase();
      for (const a of accounts.values()) if (a.key === key) return clone(a);
      return null;
    },
    async getAccountById(aid) { return clone(accounts.get(aid)); },
    async getAccountByTokenHash(h) {
      for (const a of accounts.values()) if (a.tokenHash === h) return clone(a);
      return null;
    },
    async updateAccount(aid, patch) {
      const a = accounts.get(aid);
      if (!a) return null;
      Object.assign(a, patch);
      return clone(a);
    },

    async createGang({ name, tag, bossId, worldId }) {
      for (const g of gangs.values()) {
        if (g.nameKey === name.toLowerCase() || g.tag === tag) return null;
      }
      const g = { id: id(), name, nameKey: name.toLowerCase(), tag, bossId, worldId, treasury: 0, createdAt: Date.now() };
      gangs.set(g.id, g);
      return clone(g);
    },
    async getGang(gid) { return clone(gangs.get(gid)); },
    async updateGang(gid, patch) {
      const g = gangs.get(gid);
      if (!g) return null;
      Object.assign(g, patch);
      return clone(g);
    },
    async listTerritory(worldId) { return [...territory.values()].filter((t) => t.worldId === worldId).map(clone); },
    async setTerritory(worldId, districtId, gangId) {
      const k = `${worldId}|${districtId}`;
      if (!gangId) { territory.delete(k); return; }
      territory.set(k, { worldId, districtId, gangId, capturedAt: Date.now() });
    },
    async markPaid(worldId, ids, t) { for (const id of ids) { const r = territory.get(`${worldId}|${id}`); if (r) r.paidAt = t; } },
    async setBusiness(worldId, districtId, type) { const r = territory.get(`${worldId}|${districtId}`); if (r) r.business = type; },
    async spendTreasury(gangId, amount) { const g = gangs.get(gangId); if (!g || g.treasury < amount) return false; g.treasury -= amount; return true; },
    async clearGangTerritory(gangId) { for (const [k, t] of territory) if (t.gangId === gangId) territory.delete(k); },
    async incTreasury(gangId, amount) { const g = gangs.get(gangId); if (g) g.treasury += amount; },

    async deleteGang(gid) { gangs.delete(gid); for (const [k, i] of invites) if (i.gangId === gid) invites.delete(k); },
    async countGangsInWorld(worldId) {
      let n = 0;
      for (const g of gangs.values()) if (g.worldId === worldId) n++;
      return n;
    },
    async gangWorldCounts() {
      const m = new Map();
      for (const g of gangs.values()) m.set(g.worldId, (m.get(g.worldId) || 0) + 1);
      return m;
    },
    async listMembers(gid) {
      const out = [];
      for (const a of accounts.values()) if (a.gangId === gid) out.push(clone(a));
      return out;
    },

    async createInvite({ gangId, toAccountId, fromAccountId, ttl }) {
      for (const i of invites.values()) if (i.gangId === gangId && i.toAccountId === toAccountId) return clone(i);
      const i = { id: id(), gangId, toAccountId, fromAccountId, expiresAt: Date.now() + ttl };
      invites.set(i.id, i);
      return clone(i);
    },
    async listInvitesFor(accountId) {
      const now = Date.now();
      const out = [];
      for (const [k, i] of invites) {
        if (i.expiresAt < now) { invites.delete(k); continue; }
        if (i.toAccountId === accountId) out.push(clone(i));
      }
      return out;
    },
    async getInvite(iid) { return clone(invites.get(iid)); },
    async deleteInvite(iid) { invites.delete(iid); },
    async deleteInvitesFor(accountId) { for (const [k, i] of invites) if (i.toAccountId === accountId) invites.delete(k); },
  };
}
