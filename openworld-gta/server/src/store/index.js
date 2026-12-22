import { createMemoryStore } from './memoryStore.js';

export async function createStore() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.warn('[store] MONGODB_URI not set -> in-memory store (data is lost on restart)');
    return createMemoryStore();
  }
  const { createMongoStore } = await import('./mongoStore.js');
  const s = await createMongoStore(uri);
  console.log('[store] connected to MongoDB');
  return s;
}
