import { describe, it, expect } from 'vitest';
import { loadEnvConfig, DEV_ADMIN_API_KEY } from '../src/config/env.js';

const strongProd = {
  NODE_ENV: 'production',
  JWT_SECRET: 'p'.repeat(40),
  JWT_REFRESH_SECRET: 'r'.repeat(40),
  STORAGE_DRIVER: 's3',
  STORAGE_ACCESS_KEY: 'prod-access',
  STORAGE_SECRET_KEY: 'prod-secret',
  REDIS_ENABLE_FALLBACK: 'false',
  ALLOW_DEV_FALLBACKS: 'false',
  INTERNAL_WEBHOOK_SECRET: 'w'.repeat(40),
};

describe('Production env guards', () => {
  it('rejects the dev admin key in production', () => {
    expect(() => loadEnvConfig({ ...strongProd, ADMIN_API_KEY: DEV_ADMIN_API_KEY })).toThrow();
  });

  it('rejects the default internal webhook secret in production', () => {
    const { INTERNAL_WEBHOOK_SECRET: _omit, ...rest } = strongProd;
    expect(() => loadEnvConfig(rest)).toThrow();
  });

  it('accepts shared hosting: MySQL, no Redis, files on the disk with links that open from outside', () => {
    const shared = { ...strongProd, DATABASE_URL: 'mysql://u:p@localhost/d', REDIS_URL: 'none', STORAGE_DRIVER: 'local' };
    expect(loadEnvConfig({ ...shared, STORAGE_PUBLIC_URL_PREFIX: 'https://api.example.com/files' }).REDIS_URL).toBe('none');
    expect(() => loadEnvConfig({ ...shared, STORAGE_PUBLIC_URL_PREFIX: 'http://api.example.com/files' })).toThrow();
    expect(() => loadEnvConfig(shared)).toThrow();
  });

  it('accepts production with strong secrets and no admin key', () => {
    expect(loadEnvConfig(strongProd).ADMIN_API_KEY).toBeUndefined();
  });
});
