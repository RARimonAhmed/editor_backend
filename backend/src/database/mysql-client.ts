import mysql from 'mysql2/promise';
import type { Pool } from 'mysql2/promise';
import { env } from '../config/env.js';
import type { DatabaseHealthResult, IDatabaseClient, ITransactionClient } from './client.js';

/**
 * MySQL / MariaDB, what shared hosting offers. Everything the server keeps is in the one `app_state` table
 * (see state-table.ts). The PostgreSQL copies the services also write have no tables here, so `query` finds nothing.
 */
export class MySqlDatabaseClient implements IDatabaseClient {
  public readonly pool: Pool;

  constructor(url = env.DATABASE_URL) {
    this.pool = mysql.createPool({
      uri: url,
      connectionLimit: 5, // shared hosts allow few
      connectTimeout: env.DATABASE_POOL_CONN_TIMEOUT_MS,
      charset: 'utf8mb4',
      ...(env.DATABASE_SSL
        ? { ssl: { rejectUnauthorized: env.DATABASE_SSL_REJECT_UNAUTHORIZED, ca: env.DATABASE_SSL_CA } }
        : {}),
    });
  }

  async query(): Promise<any> {
    return { rows: [], rowCount: 0 };
  }

  async transaction<T>(callback: (client: ITransactionClient) => Promise<T>): Promise<T> {
    return callback(this);
  }

  async isHealthy() {
    return (await this.getHealthDetails()).healthy;
  }

  async getHealthDetails(): Promise<DatabaseHealthResult> {
    const start = Date.now();
    try {
      await this.pool.query('SELECT 1');
      return { healthy: true, driver: 'mysql', latencyMs: Date.now() - start };
    } catch (err) {
      return {
        healthy: false,
        driver: 'mysql',
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message || (err as any).code : String(err),
      };
    }
  }

  async verifyMigrations() {
    return { verified: true, appliedCount: 0, pendingCount: 0, pending: [] };
  }

  async close() {
    await this.pool.end();
  }
}
