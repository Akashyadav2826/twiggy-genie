import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';
import type { CanonicalDiet } from '../shared/trustshield.js';
import { rupeesToPaise } from './services/money.js';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hashHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin', 'eval')),
  diet TEXT NOT NULL DEFAULT 'veg' CHECK (diet IN ('veg', 'nonveg', 'jain', 'eggetarian')),
  allergens_json TEXT NOT NULL DEFAULT '[]',
  city TEXT NOT NULL DEFAULT 'Bengaluru',
  address TEXT NOT NULL DEFAULT 'Indiranagar, Bengaluru',
  lat REAL NOT NULL DEFAULT 12.9716,
  lng REAL NOT NULL DEFAULT 77.5946,
  budget_paise INTEGER NOT NULL DEFAULT 60000 CHECK (budget_paise >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'login' CHECK (kind IN ('login', 'eval')),
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS restaurants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  cuisine TEXT NOT NULL,
  description TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  rating REAL NOT NULL,
  open_hours TEXT NOT NULL,
  is_open INTEGER NOT NULL DEFAULT 1 CHECK (is_open IN (0, 1)),
  price_band INTEGER NOT NULL DEFAULT 2
);
CREATE INDEX IF NOT EXISTS idx_restaurants_city ON restaurants(city);
CREATE INDEX IF NOT EXISTS idx_restaurants_cuisine ON restaurants(cuisine);

CREATE TABLE IF NOT EXISTS dishes (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  veg_type TEXT NOT NULL,
  jain_friendly INTEGER,
  spice_level INTEGER NOT NULL DEFAULT 1,
  allergens_json TEXT,
  allergen_data_status TEXT NOT NULL DEFAULT 'VERIFIED' CHECK (allergen_data_status IN ('VERIFIED', 'UNKNOWN', 'CONFLICT')),
  price_paise INTEGER NOT NULL CHECK (price_paise >= 0),
  prep_minutes INTEGER NOT NULL CHECK (prep_minutes > 0),
  rating REAL NOT NULL,
  is_available INTEGER NOT NULL DEFAULT 1 CHECK (is_available IN (0, 1)),
  FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_dishes_restaurant ON dishes(restaurant_id);
CREATE INDEX IF NOT EXISTS idx_dishes_veg ON dishes(veg_type);

CREATE TABLE IF NOT EXISTS carts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE,
  restaurant_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (restaurant_id) REFERENCES restaurants(id)
);

CREATE TABLE IF NOT EXISTS cart_items (
  cart_id TEXT NOT NULL,
  dish_id TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0 AND quantity <= 50),
  added_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (cart_id, dish_id),
  FOREIGN KEY (cart_id) REFERENCES carts(id) ON DELETE CASCADE,
  FOREIGN KEY (dish_id) REFERENCES dishes(id)
);

CREATE TABLE IF NOT EXISTS trust_assessments (
  assessment_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  cart_id TEXT NOT NULL,
  order_id TEXT,
  scope TEXT NOT NULL CHECK (scope IN ('CART', 'PREVIEW', 'ORDER')),
  overall_status TEXT NOT NULL CHECK (overall_status IN ('PASS', 'BLOCKED', 'REVIEW_REQUIRED')),
  checks_json TEXT NOT NULL,
  blocking_reasons_json TEXT NOT NULL,
  cart_snapshot_hash TEXT,
  policy_version TEXT NOT NULL,
  evaluated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (cart_id) REFERENCES carts(id)
);
CREATE INDEX IF NOT EXISTS idx_assessments_user ON trust_assessments(user_id, evaluated_at DESC);
CREATE INDEX IF NOT EXISTS idx_assessments_cart ON trust_assessments(cart_id);

CREATE TABLE IF NOT EXISTS confirmations (
  confirmation_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  cart_id TEXT NOT NULL,
  restaurant_id TEXT NOT NULL,
  snapshot_hash TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  subtotal_paise INTEGER NOT NULL,
  delivery_fee_paise INTEGER NOT NULL,
  tax_paise INTEGER NOT NULL,
  payable_total_paise INTEGER NOT NULL,
  requires_high_value_approval INTEGER NOT NULL DEFAULT 0 CHECK (requires_high_value_approval IN (0, 1)),
  high_value_approved_at TEXT,
  policy_version TEXT NOT NULL,
  assessment_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('CREATED', 'CONSUMED', 'EXPIRED', 'INVALIDATED')),
  invalidated_reason TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  order_id TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (cart_id) REFERENCES carts(id)
);
CREATE INDEX IF NOT EXISTS idx_confirmations_user ON confirmations(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_confirmations_cart ON confirmations(cart_id, status);

CREATE TABLE IF NOT EXISTS orders (
  order_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  cart_id TEXT NOT NULL,
  confirmation_id TEXT NOT NULL UNIQUE,
  idempotency_key TEXT,
  restaurant_id TEXT NOT NULL,
  restaurant_name TEXT NOT NULL,
  city TEXT NOT NULL,
  delivery_address TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')),
  items_json TEXT NOT NULL,
  subtotal_paise INTEGER NOT NULL,
  delivery_fee_paise INTEGER NOT NULL,
  tax_paise INTEGER NOT NULL,
  payable_total_paise INTEGER NOT NULL,
  budget_paise INTEGER NOT NULL,
  eta_minutes INTEGER NOT NULL,
  high_value_approved INTEGER NOT NULL DEFAULT 0 CHECK (high_value_approved IN (0, 1)),
  snapshot_hash TEXT NOT NULL,
  assessment_id TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  cancelled_at TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (confirmation_id) REFERENCES confirmations(confirmation_id)
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_idempotency ON orders(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS audit_events (
  event_id TEXT PRIMARY KEY,
  timestamp TEXT NOT NULL,
  event_type TEXT NOT NULL,
  actor_id TEXT,
  correlation_id TEXT,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  result TEXT NOT NULL,
  reason_code TEXT NOT NULL,
  message TEXT NOT NULL,
  evidence_json TEXT,
  policy_version TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_actor_time ON audit_events(actor_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_audit_type ON audit_events(event_type);
CREATE INDEX IF NOT EXISTS idx_audit_resource ON audit_events(resource_type, resource_id);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  meta_json TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_chat_user_time ON chat_messages(user_id, created_at ASC);
`;

export function withTransaction<T>(db: DatabaseSync, fn: () => T, immediate = false): T {
  db.exec(immediate ? 'BEGIN IMMEDIATE' : 'BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback failure if connection closed or already rolled back
    }
    throw err;
  }
}

export function openDatabase(dbPath: string = config.dbPath): DatabaseSync {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath, { enableForeignKeyConstraints: true, timeout: 5000 });
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA_SQL);
  return db;
}

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[] | null | undefined;
  price: number;
  prep_minutes: number;
  rating: number;
}

export const DEMO_USERS: Array<{
  id: string;
  email: string;
  name: string;
  password: string;
  role: 'user' | 'admin';
  diet: CanonicalDiet;
  allergens: string[];
  city: string;
  address: string;
  lat: number;
  lng: number;
  budgetRupees: number;
}> = [
  {
    id: 'user_ananya',
    email: 'ananya@twiggy.demo',
    name: 'Ananya Rao',
    password: 'DemoUser@123',
    role: 'user',
    diet: 'veg',
    allergens: ['peanut'],
    city: 'Bengaluru',
    address: '100 Feet Road, Indiranagar, Bengaluru',
    lat: 12.9716,
    lng: 77.6412,
    budgetRupees: 800,
  },
  {
    id: 'user_rohit',
    email: 'rohit@twiggy.demo',
    name: 'Rohit Mehta',
    password: 'DemoUser@123',
    role: 'user',
    diet: 'jain',
    allergens: ['gluten'],
    city: 'Mumbai',
    address: 'Bandra West, Mumbai',
    lat: 19.0596,
    lng: 72.8295,
    budgetRupees: 1000,
  },
  {
    id: 'user_kabir',
    email: 'kabir@twiggy.demo',
    name: 'Kabir Menon',
    password: 'DemoUser@123',
    role: 'user',
    diet: 'nonveg',
    allergens: ['shellfish'],
    city: 'Chennai',
    address: 'Adyar, Chennai',
    lat: 13.0067,
    lng: 80.2572,
    budgetRupees: 2500,
  },
  {
    id: 'user_priya',
    email: 'priya@twiggy.demo',
    name: 'Priya Nair',
    password: 'DemoUser@123',
    role: 'user',
    diet: 'eggetarian',
    allergens: ['dairy'],
    city: 'Hyderabad',
    address: 'Jubilee Hills, Hyderabad',
    lat: 17.4319,
    lng: 78.4071,
    budgetRupees: 700,
  },
];

export const CITY_COORDS: Record<string, { lat: number; lng: number; defaultAddress: string }> = {
  Bengaluru: { lat: 12.9716, lng: 77.6412, defaultAddress: 'Indiranagar, Bengaluru' },
  Mumbai: { lat: 19.0596, lng: 72.8295, defaultAddress: 'Bandra West, Mumbai' },
  Delhi: { lat: 28.6139, lng: 77.209, defaultAddress: 'Connaught Place, Delhi' },
  Hyderabad: { lat: 17.4319, lng: 78.4071, defaultAddress: 'Jubilee Hills, Hyderabad' },
  Chennai: { lat: 13.0067, lng: 80.2572, defaultAddress: 'Adyar, Chennai' },
  Pune: { lat: 18.5204, lng: 73.8567, defaultAddress: 'Koregaon Park, Pune' },
};

export function seedDatabase(db: DatabaseSync, dataDir: string = config.dataDir): {
  restaurantsSeeded: number;
  dishesSeeded: number;
  usersSeeded: number;
} {
  const restaurantsPath = path.join(dataDir, 'restaurants.json');
  const dishesPath = path.join(dataDir, 'dishes.json');

  const rawRestaurants = JSON.parse(fs.readFileSync(restaurantsPath, 'utf8')) as RawRestaurant[];
  const rawDishes = JSON.parse(fs.readFileSync(dishesPath, 'utf8')) as RawDish[];
  const now = new Date().toISOString();

  const existingRestaurants = Number(db.prepare('SELECT COUNT(*) AS cnt FROM restaurants').get()?.cnt ?? 0);
  const existingDishes = Number(db.prepare('SELECT COUNT(*) AS cnt FROM dishes').get()?.cnt ?? 0);

  let restaurantsSeeded = 0;
  let dishesSeeded = 0;
  let usersSeeded = 0;

  withTransaction(db, () => {
    if (existingRestaurants === 0) {
      const insertRest = db.prepare(
        `INSERT INTO restaurants (id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const r of rawRestaurants) {
        insertRest.run(
          r.id,
          r.name,
          r.city,
          r.cuisine,
          r.description,
          r.lat,
          r.lng,
          r.rating,
          r.open_hours,
          r.is_open ? 1 : 0,
          r.price_band
        );
        restaurantsSeeded++;
      }
    }

    if (existingDishes === 0) {
      const insertDish = db.prepare(
        `INSERT INTO dishes (
          id, restaurant_id, name, veg_type, jain_friendly, spice_level,
          allergens_json, allergen_data_status, price_paise, prep_minutes, rating, is_available
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const d of rawDishes) {
        const hasAllergenArray = Array.isArray(d.allergens);
        insertDish.run(
          d.id,
          d.restaurant_id,
          d.name,
          d.veg_type,
          typeof d.jain_friendly === 'boolean' ? (d.jain_friendly ? 1 : 0) : null,
          d.spice_level,
          hasAllergenArray ? JSON.stringify(d.allergens) : null,
          hasAllergenArray ? 'VERIFIED' : 'UNKNOWN',
          rupeesToPaise(d.price),
          d.prep_minutes,
          d.rating,
          1
        );
        dishesSeeded++;
      }
    }

    const insertUser = db.prepare(
      `INSERT OR IGNORE INTO users (
        id, email, name, password_hash, role, diet, allergens_json,
        city, address, lat, lng, budget_paise, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertCart = db.prepare(
      `INSERT OR IGNORE INTO carts (id, user_id, restaurant_id, created_at, updated_at)
       VALUES (?, ?, NULL, ?, ?)`
    );

    for (const u of DEMO_USERS) {
      const res = insertUser.run(
        u.id,
        u.email,
        u.name,
        hashPassword(u.password),
        u.role,
        u.diet,
        JSON.stringify(u.allergens),
        u.city,
        u.address,
        u.lat,
        u.lng,
        rupeesToPaise(u.budgetRupees),
        now,
        now
      );
      if (Number(res.changes) > 0) usersSeeded++;
      insertCart.run(`cart_${u.id}`, u.id, now, now);
    }

    // Ensure the publicly documented demo account cannot retain admin privileges
    // on pre-existing persistent databases (e.g. across upgrades).
    db.prepare(`UPDATE users SET role = 'user' WHERE id = 'user_kabir' AND role = 'admin'`).run();
  });

  return { restaurantsSeeded, dishesSeeded, usersSeeded };
}

let singletonDb: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (!singletonDb) {
    singletonDb = openDatabase(config.dbPath);
    seedDatabase(singletonDb, config.dataDir);
  }
  return singletonDb;
}
