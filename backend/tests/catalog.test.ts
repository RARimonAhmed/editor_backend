import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { DEV_ADMIN_API_KEY } from '../src/config/env.js';
import { AppError } from '../src/core/errors.js';
import { catalogRoutes } from '../src/modules/catalog/catalog.routes.js';
import { CATALOG_KINDS } from '../src/modules/catalog/catalog.schemas.js';
import { CatalogService, references } from '../src/modules/catalog/catalog.service.js';

const seed = join(process.cwd(), 'data', 'catalog.json');
const raw = JSON.parse(readFileSync(seed, 'utf8')).items as { id: string; kind: string }[];

describe('Creative catalog', () => {
  const folder = mkdtempSync(join(tmpdir(), 'catalog-'));
  const file = join(folder, 'catalog.json');
  const admin = { 'x-admin-key': DEV_ADMIN_API_KEY };
  const item = {
    id: 'effect.test_added', kind: 'effect', category: 'Test', name: 'Added later', description: '',
    spec: { effects: [{ type: 'glow', parameters: { amount: 0.5 } }] },
  };
  let app: FastifyInstance;

  beforeAll(async () => {
    copyFileSync(seed, file);
    app = Fastify();
    app.setErrorHandler((error, _request, reply) => reply.status(error instanceof AppError ? error.statusCode : 500).send({}));
    await app.register(catalogRoutes, { prefix: '/catalog', service: new CatalogService(file) });
  });
  afterAll(async () => {
    await app.close();
    rmSync(folder, { recursive: true, force: true });
  });

  it('ships at least 40 valid items of every kind, with no broken links', () => {
    const { items } = new CatalogService(seed).list();
    expect(items.length).toBe(raw.length);
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
    for (const kind of CATALOG_KINDS) expect(items.filter((i) => i.kind === kind).length, kind).toBeGreaterThanOrEqual(40);
    const ids = new Set(items.map((i) => i.id));
    expect(items.flatMap(references).filter((ref) => !ids.has(ref))).toEqual([]);
  });

  it('serves every sound of the library and nothing outside its folder', async () => {
    const sounds = new CatalogService(seed).list({ kind: 'sound' }).items;
    const files = sounds.map((i) => (i.spec as { file: string }).file);
    expect(files.filter((f) => !existsSync(join(process.cwd(), 'data', 'sounds', f)))).toEqual([]);
    const res = await app.inject(`/catalog/sounds/${files[0]}`);
    expect(res.statusCode).toBe(200);
    expect(res.rawPayload.subarray(4, 8).toString()).toBe('ftyp');
    for (const bad of ['nope.m4a', '..%2Fcatalog.json', 'catalog.json']) {
      expect((await app.inject(`/catalog/sounds/${bad}`)).statusCode, bad).toBe(404);
    }
  });

  it('is served by the real app and can be filtered', async () => {
    const real = await buildApp();
    const res = await real.inject({ method: 'GET', url: '/api/v1/catalog?kind=transition' });
    await real.close();
    expect(res.statusCode).toBe(200);
    expect(res.json().data.version).toMatch(/^[0-9a-f]{16}$/);
    expect(res.json().data.items.every((i: { kind: string }) => i.kind === 'transition')).toBe(true);
  });

  it('shows an item right after it is added, and only lets admins add', async () => {
    const before = (await app.inject('/catalog')).json().data;
    expect((await app.inject({ method: 'POST', url: '/catalog', payload: item })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/catalog', payload: item, headers: admin })).statusCode).toBe(201);
    const after = (await app.inject('/catalog')).json().data;
    expect(after.items.length).toBe(before.items.length + 1);
    expect(after.version).not.toBe(before.version);
    expect((await app.inject({ method: 'DELETE', url: `/catalog/${item.id}`, headers: admin })).statusCode).toBe(204);
    expect((await app.inject(`/catalog/${item.id}`)).statusCode).toBe(404);
  });

  it('rejects unknown effect types, broken links and deleting something in use', async () => {
    const post = (payload: object) => app.inject({ method: 'POST', url: '/catalog', payload, headers: admin });
    expect((await post({ ...item, spec: { effects: [{ type: 'nope', parameters: {} }] } })).statusCode).toBe(400);
    const sticker = { ...item, id: 'sticker.x', kind: 'sticker', spec: { emoji: '⭐', durationMs: 500, scale: 1, animations: { in: 'animation.missing' } } };
    expect((await post(sticker)).statusCode).toBe(400);
    expect((await app.inject({ method: 'DELETE', url: '/catalog/animation.pop_in', headers: admin })).statusCode).toBe(409);
  });

  it('picks up a hand edit of the file and survives a broken one', async () => {
    const items = JSON.parse(readFileSync(file, 'utf8')).items;
    writeFileSync(file, JSON.stringify({ items: [...items, item] }));
    expect((await app.inject(`/catalog/${item.id}`)).statusCode).toBe(200);
    writeFileSync(file, '{ "items": [');
    expect((await app.inject(`/catalog/${item.id}`)).statusCode).toBe(200);
  });
});
