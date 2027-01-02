import crypto from 'crypto';
import { db } from './client.js';
import { logger } from '../core/logger.js';

/**
 * The services work on Maps, Sets and lists in memory. Those made here are also kept in the
 * `app_state` table: loaded at start, written before a changing request is answered.
 *
 * shortcut: everything is held in memory by ONE server process, a second one would overwrite it.
 * Move a store to its own SQL table before running several API servers, or when memory gets short.
 */

interface Row {
  key: string;
  value: unknown; // undefined = deleted
}

interface Store {
  name: string;
  /** What the code itself puts in, not written until somebody changes it. */
  seeds(): Row[];
  /** What may have changed since the last write. */
  changes(): Row[];
  /** Everything touched before `start` is now in the database. */
  saved(start: number): void;
  load(rows: Array<{ key: string; value: any }>): void;
}

const stores: Store[] = [];
const written = new Map<string, string>(); // store + key -> hash of what the database holds
let running = false;

const rowId = (store: string, key: string) => `${store}\n${key}`;
const hash = (text: string) => crypto.createHash('sha1').update(text).digest('base64');
const encode = (value: unknown) => JSON.stringify(value, (_key, v) => (v instanceof Set ? [...v] : v));

const forget = (touched: Map<string, number>, start: number) => {
  for (const [key, until] of touched) if (until < start) touched.delete(key);
};

function register(store: Store) {
  if (stores.some((s) => s.name === store.name)) throw new Error(`Store ${store.name} is registered twice`);
  if (running) throw new Error(`Store ${store.name} was made after the saved data was loaded, import its module in app.ts`);
  stores.push(store);
}

/** A record may be changed a while after it was read (password hashing, rendering), so keep looking at it. */
const WATCH_MS = 60_000;

interface MapOptions<V> {
  /** Rebuild what JSON cannot hold (Date, Set). */
  revive?: (value: any) => V;
  /** false: records are never changed while walking the whole map. For stores with big records. */
  scan?: boolean;
  /** The value is a list that only grows at its end, kept as one row per item. */
  items?: V extends Array<infer I> ? (item: I) => string : never;
}

export class PersistentMap<V> extends Map<string, V> {
  private touched?: Map<string, number>;

  constructor(name: string, entries: Iterable<[string, V]> = [], private readonly options: MapOptions<V> = {}) {
    super();
    for (const [key, value] of entries) super.set(key, value);
    this.touched = new Map();
    register({
      name,
      seeds: () => [...super.entries()].map(([key, value]) => ({ key, value })),
      changes: () => this.changes(name),
      saved: (start) => forget(this.touched!, start),
      load: (rows) => this.load(rows),
    });
  }

  private touch(key: string, watchMs = WATCH_MS) {
    const until = Date.now() + watchMs;
    if (running && this.touched && (this.touched.get(key) ?? 0) < until) this.touched.set(key, until);
  }

  override get(key: string) {
    const value = super.get(key);
    if (value !== null && typeof value === 'object') this.touch(key);
    return value;
  }

  override set(key: string, value: V) {
    this.touch(key);
    return super.set(key, value);
  }

  override delete(key: string) {
    if (super.has(key)) this.touch(key);
    return super.delete(key);
  }

  override clear() {
    for (const key of super.keys()) this.touch(key);
    super.clear();
  }

  override *entries(): Generator<[string, V], any, any> {
    for (const entry of super.entries()) {
      if (this.options?.scan !== false) this.touch(entry[0], 0);
      yield entry;
    }
  }

  override *values(): Generator<V, any, any> {
    for (const [, value] of this.entries()) yield value;
  }

  override [Symbol.iterator](): Generator<[string, V], any, any> {
    return this.entries();
  }

  override forEach(callback: (value: V, key: string, map: Map<string, V>) => void) {
    for (const [key, value] of this.entries()) callback(value, key, this);
  }

  private changes(name: string): Row[] {
    const rows: Row[] = [];
    for (const key of this.touched!.keys()) {
      const value = super.get(key);
      if (!this.options.items) {
        rows.push({ key, value });
      } else if (Array.isArray(value)) {
        const fresh: Row[] = [];
        for (let i = value.length - 1; i >= 0; i--) {
          const itemKey = `${key}\n${(this.options.items as (item: any) => string)(value[i])}`;
          if (written.has(rowId(name, itemKey))) break;
          fresh.push({ key: itemKey, value: value[i] });
        }
        rows.push(...fresh.reverse());
      } else {
        const prefix = rowId(name, `${key}\n`);
        for (const id of written.keys()) {
          if (id.startsWith(prefix)) rows.push({ key: id.slice(name.length + 1), value: undefined });
        }
      }
    }
    return rows;
  }

  private load(rows: Array<{ key: string; value: any }>) {
    for (const { key, value } of rows) {
      if (this.options.items) {
        if (value === null) continue;
        const owner = key.slice(0, key.indexOf('\n'));
        const list = super.get(owner) as any[] | undefined;
        if (list) list.push(value);
        else super.set(owner, [value] as any);
      } else if (value === null) {
        super.delete(key);
      } else {
        super.set(key, this.options.revive ? this.options.revive(value) : value);
      }
    }
  }
}

export class PersistentSet extends Set<string> {
  private touched?: Map<string, number>;

  constructor(name: string) {
    super();
    this.touched = new Map();
    register({
      name,
      seeds: () => [],
      changes: () => [...this.touched!.keys()].map((key) => ({ key, value: super.has(key) ? true : undefined })),
      saved: (start) => forget(this.touched!, start),
      load: (rows) => rows.forEach(({ key, value }) => (value === null ? super.delete(key) : super.add(key))),
    });
  }

  override add(key: string) {
    if (running) this.touched?.set(key, Date.now());
    return super.add(key);
  }

  override delete(key: string) {
    if (running) this.touched?.set(key, Date.now());
    return super.delete(key);
  }

  override clear() {
    for (const key of this) this.delete(key);
  }
}

/** A list whose items never change, new ones are added at one end. */
export function persistentList<T extends { id: string }>(name: string, newest: 'first' | 'last', initial: T[] = []): T[] {
  const list = initial;
  register({
    name,
    seeds: () => list.map((item) => ({ key: item.id, value: item })),
    saved: () => {},
    changes: () => {
      const rows: Row[] = [];
      for (let n = 0; n < list.length; n++) {
        const item = list[newest === 'first' ? n : list.length - 1 - n];
        if (written.has(rowId(name, item.id))) break;
        rows.push({ key: item.id, value: item });
      }
      return rows.reverse();
    },
    load: (rows) => {
      for (const { value } of rows) newest === 'first' ? list.unshift(value) : list.push(value);
    },
  });
  return list;
}

/** Loads everything kept. From here on changes are written. */
export async function startPersistence(): Promise<void> {
  await db.query(`CREATE TABLE IF NOT EXISTS app_state (
    seq BIGSERIAL,
    store TEXT NOT NULL,
    key TEXT NOT NULL,
    value JSON,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (store, key)
  );`);

  written.clear();
  let count = 0;
  for (const store of stores) {
    for (const { key, value } of store.seeds()) written.set(rowId(store.name, key), hash(encode(value)));
    const { rows } = await db.query<{ key: string; value: string | null }>(
      'SELECT key, value::text AS value FROM app_state WHERE store = $1 ORDER BY seq;',
      [store.name]
    );
    store.load(rows.map(({ key, value }) => ({ key, value: value === null ? null : JSON.parse(value) })));
    for (const { key, value } of rows) written.set(rowId(store.name, key), value === null ? '' : hash(value));
    count += rows.length;
  }
  running = true;
  timer = setInterval(() => flush().catch((err) => logger.error({ err }, 'Saving to the database failed, trying again')), 5000);
  timer.unref();
  logger.info({ stores: stores.length, records: count }, 'Saved data loaded from the database');
}

/** Writes what is left and stops. */
export async function stopPersistence(): Promise<void> {
  clearInterval(timer);
  try {
    await flush();
  } finally {
    running = false;
  }
}

let timer: NodeJS.Timeout | undefined;
let current: Promise<void> | undefined;
let next: Promise<void> | undefined;

/** Resolves when every change made before this call is in the database, rejects when it could not be written. */
export function flush(): Promise<void> {
  if (!running) return Promise.resolve();
  const start = () => (current = write().finally(() => (current = undefined)));
  if (next) return next;
  if (!current) return start();
  return (next = current.catch(() => {}).then(() => {
    next = undefined;
    return start();
  }));
}

async function write(): Promise<void> {
  const start = Date.now();
  const batch = new Map<string, { store: string; key: string; text: string | null; hash: string }>();
  for (const store of stores) {
    for (const { key, value } of store.changes()) {
      const id = rowId(store.name, key);
      try {
        const text = value === undefined ? null : encode(value);
        const now = text === null ? '' : hash(text);
        if ((written.get(id) ?? '') === now) continue;
        // One bad key must not stop everybody else's data: PostgreSQL takes no NUL and no very long index key
        if (key.includes('\0') || key.length > 600) throw new Error('This key cannot be stored');
        batch.set(id, { store: store.name, key, text, hash: now });
      } catch (err) {
        logger.error({ err, store: store.name, key: key.slice(0, 100) }, 'Record skipped, it is NOT saved');
      }
    }
  }

  if (batch.size > 0) {
    const rows = [...batch.values()];
    // One statement, so all of it is stored or nothing (credits and what they paid for stay together)
    await db.query(
      `INSERT INTO app_state (store, key, value)
       SELECT s, k, v::json FROM unnest($1::text[], $2::text[], $3::text[]) WITH ORDINALITY AS t(s, k, v, n) ORDER BY n
       ON CONFLICT (store, key) DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP;`,
      [rows.map((r) => r.store), rows.map((r) => r.key), rows.map((r) => r.text)]
    );
    for (const [id, row] of batch) written.set(id, row.hash);
  }
  for (const store of stores) store.saved(start);
}
