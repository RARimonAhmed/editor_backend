import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { LocalStorageService } from '../src/services/storage/local.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'my_editor_files_'));
const BASE = 'https://api.example.com/files';
let app: FastifyInstance;
let storage: LocalStorageService;
const local = (url: string) => url.replace('https://api.example.com', '');
const files = () => fs.readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => fs.statSync(path.join(dir, f)).isFile());

beforeAll(async () => {
  vi.resetModules();
  const { env } = await import('../src/config/env.js');
  Object.assign(env, { STORAGE_DRIVER: 'local', STORAGE_LOCAL_DIR: dir, STORAGE_PUBLIC_URL_PREFIX: BASE, STORAGE_MAX_UPLOAD_SIZE_BYTES: 1000 });
  storage = (await import('../src/services/storage/index.js')).storageService as LocalStorageService;
  app = await (await import('../src/app.js')).buildApp();
}, 60_000);
afterAll(async () => {
  await app.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

it('uploads and downloads with signed links only', async () => {
  const key = 'users/u1/media/video/a b.mp4';
  const { url } = await storage.getUploadPresignedUrl(key, 'video/mp4');
  for (const type of ['video/mp4', 'application/json', 'text/plain']) {
    const put = await app.inject({ method: 'PUT', url: local(url), payload: Buffer.from('0123456789'), headers: { 'content-type': type } });
    expect(put.statusCode).toBe(200);
    expect(put.headers.etag).toBe('"781e5e245d69b566979b86e28d23f2c7"');
  }
  const link = await storage.getDownloadPresignedUrl(key, 60, 'ছবি.mp4');
  const part = await app.inject({ url: local(link), headers: { range: 'bytes=2-4' } });
  expect([part.statusCode, part.body, part.headers['content-type']]).toEqual([206, '234', 'video/mp4']);
  expect(part.headers['content-security-policy']).toContain('sandbox');
  expect((await storage.downloadByPresignedUrl(link)).toString()).toBe('0123456789');

  const refused = [
    `/files/${encodeURI(key)}`, // no signature
    local(link).replace('a%20b', 'other'),
    local(link).replace(/exp=\d+/, 'exp=99999999999999'),
    local(await storage.getDownloadPresignedUrl(key, -1)),
    local(url), // an upload link is no download link
  ];
  for (const bad of refused) expect((await app.inject({ url: bad })).statusCode).toBe(403);
  expect((await app.inject({ method: 'PUT', url: local(link), payload: 'x' })).statusCode).toBe(403);
});

it('puts the parts of a big upload together in order, and drops what is too big', async () => {
  const key = 'users/u1/media/video/big.mp4';
  const { uploadId } = await storage.initiateMultipartUpload(key, 'video/mp4');
  for (const n of [2, 1]) {
    const url = await storage.getMultipartPartPresignedUrl(key, uploadId, n);
    expect((await app.inject({ method: 'PUT', url: local(url), payload: Buffer.from(`part${n};`) })).statusCode).toBe(200);
  }
  await storage.completeMultipartUpload(key, uploadId, [{ partNumber: 2, eTag: 'x' }, { partNumber: 1, eTag: 'x' }]);
  expect((await storage.getObject(key)).toString()).toBe('part1;part2;');

  const before = files();
  const { url } = await storage.getUploadPresignedUrl('users/u1/huge.mp4', 'video/mp4');
  expect((await app.inject({ method: 'PUT', url: local(url), payload: Buffer.alloc(1001) })).statusCode).toBe(413);
  expect(files()).toEqual(before);
});

it('stays inside its folder; only assets/ is open to everybody', async () => {
  for (const key of ['../x', 'a/../../x', '.parts/x', 'assets/../users/x', 'a\\..\\b', 'a//b', '', path.resolve('/x')]) expect(() => storage.pathOf(key)).toThrow('Invalid storage key');
  await storage.putObject('assets/sticker/s.svg', Buffer.from('<svg/>'), 'image/svg+xml');
  expect((await app.inject({ url: '/files/assets/sticker/s.svg' })).statusCode).toBe(200);
  expect((await app.inject({ url: '/files/assets/..%2fusers/u1/media/video/big.mp4' })).statusCode).not.toBe(200);
});

it('runs one job of a type at a time when told so', async () => {
  const { env } = await import('../src/config/env.js');
  const { MemoryJobQueue } = await import('../src/services/queue/index.js');
  env.WORKER_CONCURRENCY = 1;
  const queue = new MemoryJobQueue();
  let now = 0;
  let most = 0;
  let done = 0;
  queue.process('t', async () => {
    most = Math.max(most, ++now);
    await new Promise((r) => setTimeout(r, 20));
    now--;
    done++;
  });
  for (let i = 0; i < 4; i++) await queue.add('t', {});
  await vi.waitFor(() => expect(done).toBe(4), 3000);
  expect(most).toBe(1);
});
