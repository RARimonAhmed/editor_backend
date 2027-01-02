import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** What PostgreSQL would hold. It stays while the "server" (all modules) is loaded anew. */
let table: Map<string, { store: string; key: string; value: string | null }>;
let broken: boolean;
let saving: NodeJS.Timeout | undefined; // of the server that "crashed", it must not go on

/** Starts the server as after a crash: nothing in memory, only the table. */
async function boot() {
  clearInterval(saving);
  vi.resetModules();
  const { db } = await import('../src/database/client.js');
  const real = db.query.bind(db);
  db.query = (async (sql: string, params: any[] = []) => {
    if (!sql.includes('app_state')) return real(sql, params);
    if (sql.startsWith('CREATE TABLE')) return { rows: [] };
    if (sql.startsWith('SELECT')) {
      const rows = [...table.values()].filter((r) => r.store === params[0] && (params[1] ?? r.key) === r.key);
      return { rows: rows.map(({ key, value }) => ({ key, text: value })) };
    }
    if (broken) throw new Error('database is down');
    const [names, keys, values] = params.map((p) => [p].flat()) as [string[], string[], Array<string | null>];
    names.forEach((store, i) => {
      const old = table.get(`${store}\n${keys[i]}`);
      if (old) old.value = values[i];
      else table.set(`${store}\n${keys[i]}`, { store, key: keys[i], value: values[i] });
    });
    return { rows: [] };
  }) as any;

  // Every module with a store has to be loaded first, like in server.ts
  const { buildApp } = await import('../src/app.js');
  const { startPersistence, flush } = await import('../src/database/persistent-store.js');
  const timers = vi.spyOn(globalThis, 'setInterval');
  await startPersistence();
  saving = timers.mock.results.at(-1)!.value;
  timers.mockRestore();
  const app = await buildApp();
  const call = async (method: any, url: string, token?: string, payload?: any) => {
    const res = await app.inject({ method, url: `/api/v1${url}`, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
    return { status: res.statusCode, body: res.body ? res.json() : null, data: res.body ? res.json().data : null };
  };
  return { call, flush };
}

const email = 'keep@example.com';
const password = 'StrongPass123!';

beforeEach(() => {
  table = new Map();
  broken = false;
});
afterEach(() => {
  clearInterval(saving);
  vi.resetModules();
});

describe('data after a server restart', () => {
  it('keeps the account, the login, the project with its versions and the credits', async () => {
    let server = await boot();
    const reg = await server.call('POST', '/auth/register', undefined, { email, password, displayName: 'Keep' });
    expect(reg.status).toBe(201);
    const { accessToken, refreshToken } = reg.data.tokens;
    const made = await server.call('POST', '/projects', accessToken, { title: 'My film' });
    expect(made.status).toBe(201);
    const id = made.data.id;
    const saved = await server.call('PATCH', `/projects/${id}`, accessToken, { title: 'My film 2', expectedVersion: 1 });
    expect(saved.status).toBe(200);
    const { creditsService } = await import('../src/modules/credits/credits.service.js');
    const left = await creditsService.deductCredits(reg.data.user.id, 7, 'test');
    await server.flush();

    server = await boot();
    const list = await server.call('GET', '/projects', accessToken);
    expect(list.status).toBe(200);
    expect(JSON.stringify(list.data)).toContain('My film 2');
    const again = await import('../src/modules/credits/credits.service.js');
    expect(again.creditsService).not.toBe(creditsService);
    expect(await again.creditsService.getBalance(reg.data.user.id)).toBe(left);
    expect(await again.creditsService.getHistory(reg.data.user.id)).toHaveLength(1);
    const { mockVersionHistory } = await import('../src/modules/projects/projects.service.js');
    expect(mockVersionHistory.get(id)!.map((v) => v.versionNumber)).toEqual([1, 2]);

    expect((await server.call('POST', '/auth/login', undefined, { email, password })).status).toBe(200);
    const fresh = await server.call('POST', '/auth/refresh', undefined, { refreshToken });
    expect(fresh.status).toBe(200);

    // The used refresh token is still known as used
    server = await boot();
    expect((await server.call('POST', '/auth/refresh', undefined, { refreshToken })).status).toBe(401);
  }, 60_000);

  it('keeps a logout and a deleted project', async () => {
    let server = await boot();
    const reg = await server.call('POST', '/auth/register', undefined, { email, password, displayName: 'Keep' });
    const token = reg.data.tokens.accessToken;
    const id = (await server.call('POST', '/projects', token, { title: 'Gone' })).data.id;
    expect((await server.call('DELETE', `/projects/${id}?permanent=true`, token)).status).toBeLessThan(300);
    expect((await server.call('POST', '/auth/logout', token, { refreshToken: reg.data.tokens.refreshToken })).status).toBeLessThan(300);

    server = await boot();
    expect((await server.call('GET', '/projects', token)).status).toBe(401);
    const login = await server.call('POST', '/auth/login', undefined, { email, password });
    expect(JSON.stringify((await server.call('GET', '/projects', login.data.tokens.accessToken)).data)).not.toContain('Gone');
  }, 60_000);

  it('does not say saved when it is not, and saves it once the database is back', async () => {
    let server = await boot();
    const reg = await server.call('POST', '/auth/register', undefined, { email, password, displayName: 'Keep' });
    const token = reg.data.tokens.accessToken;
    broken = true;
    const res = await server.call('POST', '/projects', token, { title: 'While down' });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('NOT_SAVED');
    broken = false;
    await server.flush();
    server = await boot();
    expect(JSON.stringify((await server.call('GET', '/projects', token)).data)).toContain('While down');
  }, 60_000);
});

it('every async handler returns its reply, else it is sent twice while the change is being saved', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));
  const wrong = files.filter((f) => /^\s*(await )?reply\s*\.(status|code|send)\(/m.test(readFileSync(path.join('src', f), 'utf8')));
  expect(wrong).toEqual([]);
});

describe('the store itself', () => {
  it('sees late changes, skips what cannot be stored, and leaves built-in records to the code', async () => {
    const { PersistentMap } = await boot().then(() => import('../src/database/persistent-store.js'));
    const { flush, startPersistence, stopPersistence } = await import('../src/database/persistent-store.js');
    expect(() => new PersistentMap('test.late')).toThrow('after the saved data');
    await stopPersistence();
    const map = new PersistentMap<any>('test.map', [['built-in', { a: 1 }]]);
    await startPersistence();

    map.set('x', { n: 1 });
    await flush();
    const held = map.get('x'); // read, database written in between, changed after that
    await flush();
    held.n = 2;
    map.set('bad', { at: new Date(NaN) }); // toJSON gives null, fine
    map.set('nul\0', { n: 3 });
    await flush();
    const rows = [...table.values()].filter((r) => r.store === 'test.map');
    expect(rows.find((r) => r.key === 'x')!.value).toBe('{"n":2}');
    expect(rows.map((r) => r.key).sort()).toEqual(['bad', 'x']);
    map.delete('built-in');
    await flush();
    expect(table.get('test.map\nbuilt-in')!.value).toBeNull();
  }, 60_000);
});

describe('doors that are closed in production', () => {
  it('takes no unchecked Google login, payment message or unknown session', async () => {
    vi.resetModules();
    const { authService } = await import('../src/modules/auth/auth.service.js');
    const { MockPaymentProvider, StripePaymentProvider } = await import('../src/modules/credits/payment.provider.js');
    const { WebhooksService } = await import('../src/modules/webhooks/webhooks.service.js');
    const { env } = await import('../src/config/env.js');
    env.NODE_ENV = 'production';
    try {
      await expect(authService.loginWithOAuth('google', { idToken: `mock-google-token:${email}` } as any)).rejects.toThrow('not available');
      const unknown = authService.signAccessToken({ userId: 'u', sessionId: 'nobody', email, role: 'user' });
      expect(() => authService.verifyAccessToken(unknown)).toThrow();
      expect(new MockPaymentProvider().verifyWebhookSignature('{}', 'sig_mock_valid')).toBe(false);
      expect(new StripePaymentProvider().verifyWebhookSignature('{}', 'whsec_mock_valid')).toBe(false);
      const webhooksService = new WebhooksService();
      expect(webhooksService.validateSignature('stripe', '{}', 'sig_test_valid')).toBe(false);
      expect(webhooksService.validateSignature('whatever', '{}', 'sig_test_valid')).toBe(false);
    } finally {
      env.NODE_ENV = 'test';
    }
  }, 60_000);
});
