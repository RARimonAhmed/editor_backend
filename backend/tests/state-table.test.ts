import mysql from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MySqlStateTable, SupersededError } from '../src/database/state-table.js';

/** Needs a real server: TEST_MYSQL_URL=mysql://root@127.0.0.1:3306/my_editor_test (its app_state table is emptied). */
const url = process.env.TEST_MYSQL_URL;

describe.skipIf(!url)('app_state in a real MySQL or MariaDB', () => {
  const pool = url ? mysql.createPool({ uri: url, charset: 'utf8mb4' }) : (undefined as any);
  const table = new MySqlStateTable(pool);
  beforeAll(async () => {
    await pool.query('DROP TABLE IF EXISTS app_state');
    await table.open('first');
  });
  afterAll(() => pool?.end());

  it('gives back exactly what was written, in the order it was made', async () => {
    const big = JSON.stringify({ text: 'বাংলা 🎬 '.repeat(150_000) }); // over the 1 MB packet of a default server
    await table.write('first', [
      { store: 's', key: 'b', text: '{"z":1,"a":1.50}' },
      { store: 's', key: 'B', text: '1' }, // not the same record as b
      { store: 's', key: 'b ', text: '2' },
      { store: 's', key: 'বড় 🎬', text: big },
      { store: 's', key: 'x'.repeat(600), text: null },
      { store: 'other', key: 'b', text: '3' },
    ]);
    await table.write('first', [{ store: 's', key: 'b', text: '{"z":2}' }]);
    expect(await table.load('s')).toEqual([
      { key: 'b', text: '{"z":2}' },
      { key: 'B', text: '1' },
      { key: 'b ', text: '2' },
      { key: 'বড় 🎬', text: big },
      { key: 'x'.repeat(600), text: null },
    ]);
    await table.write('first', [{ store: 's', key: 'বড় 🎬', text: '"small"' }]);
    expect((await table.load('s'))[3].text).toBe('"small"');
  });

  it('writes all or nothing', async () => {
    const before = await table.load('other');
    const bad = { store: 'other', key: null as any, text: '5' };
    await expect(table.write('first', [{ store: 'other', key: 'b', text: '4' }, bad])).rejects.toThrow();
    expect(await table.load('other')).toEqual(before);
  });

  it('lets only the newest server write', async () => {
    await table.open('second');
    await expect(table.write('first', [{ store: 's', key: 'late', text: '1' }])).rejects.toThrow(SupersededError);
    await table.write('second', [{ store: 's', key: 'late', text: '2' }]);
    expect((await table.load('s')).find((r) => r.key === 'late')!.text).toBe('2');
  });
});
