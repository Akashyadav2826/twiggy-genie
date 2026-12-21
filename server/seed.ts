import { getDb, seedDatabase } from './db.js';
import { config } from './config.js';

const db = getDb();
const stats = seedDatabase(db, config.dataDir);
const restCount = Number(db.prepare('SELECT COUNT(*) AS cnt FROM restaurants').get()?.cnt ?? 0);
const dishCount = Number(db.prepare('SELECT COUNT(*) AS cnt FROM dishes').get()?.cnt ?? 0);
const userCount = Number(db.prepare('SELECT COUNT(*) AS cnt FROM users').get()?.cnt ?? 0);
console.log('Seed complete:', { ...stats, totals: { restaurants: restCount, dishes: dishCount, users: userCount } });
