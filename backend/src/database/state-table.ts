import crypto from 'crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { IDatabaseClient } from './client.js';

/** Where persistent-store.ts keeps its records: the `app_state` table of PostgreSQL or of MySQL / MariaDB. */
export interface StateRow {
  store: string;
  key: string;
  text: string | null; // null = deleted
}

export interface StateTable {
  /** Makes the table and takes it over. Whoever had it before can no longer write. */
  open(owner: string): Promise<void>;
  load(store: string): Promise<Array<{ key: string; text: string | null }>>;
  /** Writes all rows or none. Throws SupersededError when another server took the table over. */
  write(owner: string, rows: StateRow[]): Promise<void>;
}

export class SupersededError extends Error {
  constructor() {
    super('Another server process works with this database now, this one may not write any more');
  }
}

const OWNER = { store: '_server', key: 'owner' };

export class PostgresStateTable implements StateTable {
  constructor(private readonly db: Pick<IDatabaseClient, 'query' | 'transaction'>) {}

  async open(owner: string) {
    await this.db.query(`CREATE TABLE IF NOT EXISTS app_state (
      seq BIGSERIAL,
      store TEXT NOT NULL,
      key TEXT NOT NULL,
      value JSON,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (store, key)
    );`);
    await this.db.query(
      `INSERT INTO app_state (store, key, value) VALUES ($1, $2, $3::text::json)
       ON CONFLICT (store, key) DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP;`,
      [OWNER.store, OWNER.key, JSON.stringify(owner)]
    );
  }

  async load(store: string) {
    const { rows } = await this.db.query<{ key: string; text: string | null }>(
      'SELECT key, value::text AS text FROM app_state WHERE store = $1 ORDER BY seq;',
      [store]
    );
    return rows;
  }

  async write(owner: string, rows: StateRow[]) {
    await this.db.transaction(async (client) => {
      const held = await client.query<{ text: string }>(
        'SELECT value::text AS text FROM app_state WHERE store = $1 AND key = $2 FOR UPDATE;',
        [OWNER.store, OWNER.key]
      );
      if (held.rows[0]?.text !== JSON.stringify(owner)) throw new SupersededError();
      await client.query(
        `INSERT INTO app_state (store, key, value)
         SELECT s, k, v::json FROM unnest($1::text[], $2::text[], $3::text[]) WITH ORDINALITY AS t(s, k, v, n) ORDER BY n
         ON CONFLICT (store, key) DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP;`,
        [rows.map((r) => r.store), rows.map((r) => r.key), rows.map((r) => r.text)]
      );
    });
  }
}

/** Shared hosts often take no packet over 1 MB, a big project is more. */
const PART_BYTES = 512 * 1024;
const idOf = (store: string, key: string) => crypto.createHash('sha1').update(`${store}\n${key}`).digest('hex');

export class MySqlStateTable implements StateTable {
  constructor(private readonly pool: Pool) {}

  async open(owner: string) {
    await this.pool.query(`CREATE TABLE IF NOT EXISTS app_state (
      seq BIGINT NOT NULL AUTO_INCREMENT,
      id CHAR(40) CHARACTER SET ascii NOT NULL COMMENT 'sha1 of store and name: MySQL compares text too loosely for a key',
      part INT NOT NULL DEFAULT 0,
      store VARCHAR(64) NOT NULL,
      name TEXT NOT NULL,
      value LONGBLOB NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id, part),
      UNIQUE KEY app_state_seq (seq),
      KEY app_state_store (store, part, seq)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await this.pool.execute(
      `INSERT INTO app_state (id, part, store, name, value) VALUES (?, 0, ?, ?, ?)
       ON DUPLICATE KEY UPDATE value = VALUES(value)`,
      [idOf(OWNER.store, OWNER.key), OWNER.store, OWNER.key, Buffer.from(owner)]
    );
  }

  async load(store: string) {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      'SELECT id, name, value FROM app_state WHERE store = ? ORDER BY part, seq',
      [store]
    );
    // First parts come first and in the order they were made, so the Map keeps that order
    const records = new Map<string, { key: string; parts: Buffer[] | null }>();
    for (const row of rows) {
      const known = records.get(row.id);
      if (known) known.parts?.push(row.value);
      else records.set(row.id, { key: row.name, parts: row.value === null ? null : [row.value] });
    }
    return [...records.values()].map(({ key, parts }) => ({ key, text: parts && Buffer.concat(parts).toString('utf8') }));
  }

  async write(owner: string, rows: StateRow[]) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [held] = await connection.execute<RowDataPacket[]>(
        'SELECT value FROM app_state WHERE id = ? AND part = 0 FOR UPDATE',
        [idOf(OWNER.store, OWNER.key)]
      );
      if (held[0]?.value?.toString() !== owner) throw new SupersededError();
      for (const { store, key, text } of rows) {
        const id = idOf(store, key);
        const bytes = text === null ? null : Buffer.from(text);
        const parts = bytes ? Math.ceil(bytes.length / PART_BYTES) : 1;
        for (let part = 0; part < parts; part++) {
          await connection.execute(
            `INSERT INTO app_state (id, part, store, name, value) VALUES (?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE value = VALUES(value)`,
            [id, part, store, key, bytes && bytes.subarray(part * PART_BYTES, (part + 1) * PART_BYTES)]
          );
        }
        await connection.execute('DELETE FROM app_state WHERE id = ? AND part >= ?', [id, parts]);
      }
      await connection.commit();
    } catch (err) {
      await connection.rollback().catch(() => {});
      throw err;
    } finally {
      connection.release();
    }
  }
}
