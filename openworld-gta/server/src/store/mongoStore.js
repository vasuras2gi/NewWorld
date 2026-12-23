import mongoose from 'mongoose';

// MongoDB store (Atlas free tier works). Same interface as memoryStore.
const accountSchema = new mongoose.Schema({
  key: { type: String, unique: true, index: true },
  username: String, salt: String, hash: String,
  tokenHash: { type: String, index: true },
  gangId: { type: String, default: null, index: true },
  role: { type: String, default: null },
  worldId: { type: String, default: null },
  cash: { type: Number, default: 2500 },
  kills: { type: Number, default: 0 },
  deaths: { type: Number, default: 0 },
  createdAt: { type: Number, default: () => Date.now() },
});
const gangSchema = new mongoose.Schema({
  name: String,
  nameKey: { type: String, unique: true },
  tag: { type: String, unique: true },
  bossId: String, worldId: { type: String, index: true },
  treasury: { type: Number, default: 0 },
  createdAt: { type: Number, default: () => Date.now() },
});
const inviteSchema = new mongoose.Schema({
  gangId: { type: String, index: true }, toAccountId: { type: String, index: true }, fromAccountId: String,
  expiresAt: Number,
});

const territorySchema = new mongoose.Schema({
  worldId: String, districtId: String, gangId: String, capturedAt: { type: Number, default: () => Date.now() }, paidAt: { type: Number, default: 0 }, business: { type: String, default: '' },
});
territorySchema.index({ worldId: 1, districtId: 1 }, { unique: true });

const out = (doc) => {
  if (!doc) return null;
  const o = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  o.id = String(o._id);
  delete o._id; delete o.__v;
  return o;
};

export async function createMongoStore(uri) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
  const Account = mongoose.model('Account', accountSchema);
  const Gang = mongoose.model('Gang', gangSchema);
  const Invite = mongoose.model('Invite', inviteSchema);
  const Territory = mongoose.model('Territory', territorySchema);
  await Promise.all([Account.init(), Gang.init(), Invite.init(), Territory.init()]); // unique indexes must exist before the first insert
  const dupe = (e) => e && e.code === 11000;

  return {
    kind: 'mongo',
    async close() { await mongoose.disconnect(); },

    async createAccount({ username, salt, hash }) {
      try { return out(await Account.create({ key: username.toLowerCase(), username, salt, hash })); }
      catch (e) { if (dupe(e)) return null; throw e; }
    },
    async getAccountByName(username) { return out(await Account.findOne({ key: username.toLowerCase() })); },
    async getAccountById(id) { return mongoose.isValidObjectId(id) ? out(await Account.findById(id)) : null; },
    async getAccountByTokenHash(h) { return out(await Account.findOne({ tokenHash: h })); },
    async updateAccount(id, patch) { return out(await Account.findByIdAndUpdate(id, patch, { new: true })); },

    async createGang({ name, tag, bossId, worldId }) {
      try { return out(await Gang.create({ name, nameKey: name.toLowerCase(), tag, bossId, worldId })); }
      catch (e) { if (dupe(e)) return null; throw e; }
    },
    async getGang(id) { return mongoose.isValidObjectId(id) ? out(await Gang.findById(id)) : null; },
    async updateGang(id, patch) { return out(await Gang.findByIdAndUpdate(id, patch, { new: true })); },
    async listTerritory(worldId) { return (await Territory.find({ worldId })).map(out); },
    async setTerritory(worldId, districtId, gangId) {
      if (!gangId) { await Territory.deleteOne({ worldId, districtId }); return; }
      await Territory.updateOne({ worldId, districtId }, { $set: { gangId, capturedAt: Date.now() } }, { upsert: true });
    },
    async markPaid(worldId, ids, t) { if (ids.length) await Territory.updateMany({ worldId, districtId: { $in: ids } }, { $set: { paidAt: t } }); },
    async setBusiness(worldId, districtId, type) { await Territory.updateOne({ worldId, districtId }, { $set: { business: type || '' } }); },
    async spendTreasury(gangId, amount) {
      if (!mongoose.isValidObjectId(gangId)) return false;
      const r = await Gang.updateOne({ _id: gangId, treasury: { $gte: amount } }, { $inc: { treasury: -amount } });
      return r.modifiedCount === 1;
    },
    async clearGangTerritory(gangId) { await Territory.deleteMany({ gangId }); },
    async incTreasury(gangId, amount) { if (mongoose.isValidObjectId(gangId)) await Gang.updateOne({ _id: gangId }, { $inc: { treasury: amount } }); },

    async deleteGang(id) { await Gang.findByIdAndDelete(id); await Invite.deleteMany({ gangId: id }); },
    async countGangsInWorld(worldId) { return Gang.countDocuments({ worldId }); },
    async gangWorldCounts() {
      const rows = await Gang.aggregate([{ $group: { _id: '$worldId', n: { $sum: 1 } } }]);
      return new Map(rows.map((r) => [r._id, r.n]));
    },
    async listMembers(gid) { return (await Account.find({ gangId: gid })).map(out); },

    async createInvite({ gangId, toAccountId, fromAccountId, ttl }) {
      const existing = await Invite.findOne({ gangId, toAccountId });
      if (existing) return out(existing);
      return out(await Invite.create({ gangId, toAccountId, fromAccountId, expiresAt: Date.now() + ttl }));
    },
    async listInvitesFor(accountId) {
      await Invite.deleteMany({ expiresAt: { $lt: Date.now() } });
      return (await Invite.find({ toAccountId: accountId })).map(out);
    },
    async getInvite(id) { return mongoose.isValidObjectId(id) ? out(await Invite.findById(id)) : null; },
    async deleteInvite(id) { if (mongoose.isValidObjectId(id)) await Invite.findByIdAndDelete(id); },
    async deleteInvitesFor(accountId) { await Invite.deleteMany({ toAccountId: accountId }); },
  };
}
