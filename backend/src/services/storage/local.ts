import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Readable, Transform } from 'stream';
import { pipeline } from 'stream/promises';
import { env } from '../../config/env.js';
import {
  ALLOWED_STORAGE_MIME_TYPES,
  type FinalizeUploadResult,
  type IStorageService,
  type MultipartPartInfo,
  type ObjectMetadataResult,
  type PresignedUrlResult,
  type StorageCleanupResult,
  type StorageHealthResult,
} from './index.js';

/** Anybody may read these, as in the MinIO bucket of docker-compose.yml. */
export const PUBLIC_PREFIX = 'assets/';

export interface FileGrant {
  op: 'get' | 'put' | 'part';
  key: string;
  exp: number; // ms
  name?: string; // download as
  uploadId?: string;
  part?: number;
}

const nonce = () => crypto.randomBytes(8).toString('hex');
const clean = (filename: string) => filename.replace(/[^a-zA-Z0-9._-]/g, '_');

function sign(grant: FileGrant): string {
  const { op, key, exp, name = '', uploadId = '', part = '' } = grant;
  return crypto
    .createHmac('sha256', env.JWT_SECRET)
    .update(JSON.stringify(['files', op, key, exp, name, uploadId, part]))
    .digest('hex');
}

/** What the signed link allows, or null when it was changed or is too old. */
export function readGrant(op: FileGrant['op'], key: string, query: Record<string, unknown>): FileGrant | null {
  const text = (name: string) => (typeof query[name] === 'string' ? (query[name] as string) : undefined);
  const part = text('part');
  const grant: FileGrant = {
    op,
    key,
    exp: Number(text('exp')),
    name: text('name'),
    uploadId: text('uploadId'),
    part: part === undefined ? undefined : Number(part),
  };
  const given = Buffer.from(text('sig') ?? '');
  const right = Buffer.from(sign(grant));
  return given.length === right.length && crypto.timingSafeEqual(given, right) && Date.now() < grant.exp ? grant : null;
}

/** Files on the server's own disk, for hosts without S3 or MinIO. local.routes.ts serves the signed links. */
export class LocalStorageService implements IStorageService {
  readonly root = path.resolve(env.STORAGE_LOCAL_DIR);
  private readonly parts = path.join(this.root, '.parts');

  /** Where a key is on the disk. Nothing that leads elsewhere: assets/../users/… would open private files. */
  pathOf(key: string): string {
    const file = path.resolve(this.root, key);
    const odd = key.includes('\0') || key.includes('\\') || key.replace(/\/$/, '').split('/').some((name) => /^(\.|$)/.test(name));
    if (odd || !file.startsWith(this.root + path.sep)) {
      throw new Error(`Invalid storage key: ${key}`);
    }
    return file;
  }

  private partsOf(uploadId: string): string {
    if (!/^[0-9a-f]{32}$/.test(uploadId)) throw new Error('Invalid upload id');
    return path.join(this.parts, uploadId);
  }

  private link(grant: FileGrant): string {
    const query = new URLSearchParams({ exp: String(grant.exp), sig: sign(grant) });
    if (grant.name) query.set('name', grant.name);
    if (grant.uploadId) query.set('uploadId', grant.uploadId);
    if (grant.part) query.set('part', String(grant.part));
    const base = env.STORAGE_PUBLIC_URL_PREFIX.replace(/\/+$/, '');
    return `${base}/${grant.key.split('/').map(encodeURIComponent).join('/')}?${query}`;
  }

  /** Writes next to the target and renames, so nobody ever sees half a file. Returns the ETag. */
  async save(target: string, source: Readable | Buffer[]): Promise<string> {
    const temp = `${target}.${nonce()}.tmp`;
    const md5 = crypto.createHash('md5');
    let size = 0;
    const check = new Transform({
      transform(chunk, _encoding, done) {
        size += chunk.length;
        md5.update(chunk);
        done(size > env.STORAGE_MAX_UPLOAD_SIZE_BYTES ? Object.assign(new Error('The file is too big for this server'), { statusCode: 413 }) : null, chunk);
      },
    });
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    try {
      await pipeline(source, check, fs.createWriteStream(temp));
      await fs.promises.rename(temp, target);
    } catch (err) {
      await fs.promises.rm(temp, { force: true });
      throw err;
    }
    return `"${md5.digest('hex')}"`;
  }

  savePart(uploadId: string, part: number, source: Readable | Buffer[]): Promise<string> {
    const folder = this.partsOf(uploadId);
    if (!fs.existsSync(folder)) throw new Error(`Multipart upload session not found: ${uploadId}`);
    return this.save(path.join(folder, String(part)), source);
  }

  validateContentType(contentType: string): boolean {
    return ALLOWED_STORAGE_MIME_TYPES.has(contentType.split(';')[0].trim().toLowerCase());
  }

  private requireContentType(contentType: string) {
    if (!this.validateContentType(contentType)) {
      throw new Error(`Invalid storage Content-Type: ${contentType}. File type not permitted.`);
    }
  }

  validateObjectSize(sizeInBytes: number): boolean {
    return sizeInBytes > 0 && sizeInBytes <= env.STORAGE_MAX_UPLOAD_SIZE_BYTES;
  }

  getTempKey(userId: string, filename: string): string {
    return `${env.STORAGE_TEMP_PREFIX.replace(/\/*$/, '/')}${userId}/${Date.now()}_${nonce()}_${clean(filename)}`;
  }

  getFinalKey(userId: string, assetType: string, filename: string): string {
    return `${env.STORAGE_FINAL_PREFIX.replace(/\/*$/, '/')}${userId}/${assetType}/${Date.now()}_${nonce()}_${clean(filename)}`;
  }

  async getUploadPresignedUrl(key: string, contentType: string, _checksum?: string, expiresIn = 3600): Promise<PresignedUrlResult> {
    this.requireContentType(contentType);
    this.pathOf(key);
    return { url: this.link({ op: 'put', key, exp: Date.now() + expiresIn * 1000 }), fileKey: key, expiresInSeconds: expiresIn };
  }

  async getDownloadPresignedUrl(key: string, expiresIn = 3600, filename?: string): Promise<string> {
    this.pathOf(key);
    return this.link({ op: 'get', key, exp: Date.now() + expiresIn * 1000, name: filename });
  }

  async downloadByPresignedUrl(url: string): Promise<Buffer> {
    const { pathname, searchParams } = new URL(url);
    const key = decodeURIComponent(pathname.slice(new URL(env.STORAGE_PUBLIC_URL_PREFIX).pathname.replace(/\/*$/, '/').length));
    if (!readGrant('get', key, Object.fromEntries(searchParams))) {
      throw new Error('Invalid download signature or unauthorized storage access');
    }
    return this.getObject(key);
  }

  async initiateMultipartUpload(key: string, contentType: string): Promise<{ uploadId: string; fileKey: string }> {
    this.requireContentType(contentType);
    this.pathOf(key);
    const uploadId = crypto.randomBytes(16).toString('hex');
    await fs.promises.mkdir(this.partsOf(uploadId), { recursive: true });
    return { uploadId, fileKey: key };
  }

  async getMultipartPartPresignedUrl(key: string, uploadId: string, partNumber: number, expiresIn = 3600): Promise<string> {
    return this.link({ op: 'part', key, uploadId, part: partNumber, exp: Date.now() + expiresIn * 1000 });
  }

  async uploadPart(_key: string, uploadId: string, partNumber: number, buffer: Buffer): Promise<string> {
    return this.savePart(uploadId, partNumber, [buffer]);
  }

  async completeMultipartUpload(key: string, uploadId: string, parts: MultipartPartInfo[]) {
    const folder = this.partsOf(uploadId);
    const files = [...parts].sort((a, b) => a.partNumber - b.partNumber).map((p) => path.join(folder, String(p.partNumber)));
    if (files.length === 0) throw new Error('No parts to put together');
    for (const file of files) await fs.promises.access(file);
    const all = Readable.from(
      (async function* () {
        for (const file of files) yield* fs.createReadStream(file);
      })()
    );
    const eTag = await this.save(this.pathOf(key), all);
    await this.abortMultipartUpload(key, uploadId);
    return { eTag };
  }

  async abortMultipartUpload(_key: string, uploadId: string): Promise<void> {
    await fs.promises.rm(this.partsOf(uploadId), { recursive: true, force: true });
  }

  async putObject(key: string, buffer: Buffer, contentType: string): Promise<{ eTag?: string }> {
    this.requireContentType(contentType);
    if (!this.validateObjectSize(buffer.length)) {
      throw new Error(`Buffer size exceeds maximum permitted limit (${env.STORAGE_MAX_UPLOAD_SIZE_BYTES} bytes).`);
    }
    return { eTag: await this.save(this.pathOf(key), [buffer]) };
  }

  async getObject(key: string): Promise<Buffer> {
    return fs.promises.readFile(this.pathOf(key)).catch((err) => {
      throw err.code === 'ENOENT' ? new Error(`Object not found in storage: ${key}`) : err;
    });
  }

  async deleteObject(key: string): Promise<void> {
    await fs.promises.rm(this.pathOf(key), { force: true });
  }

  async headObject(key: string): Promise<ObjectMetadataResult | null> {
    const stat = await fs.promises.stat(this.pathOf(key)).catch(() => null);
    if (!stat?.isFile()) return null;
    return {
      contentLength: stat.size,
      // The type is not kept on the disk: downloads get it from the file name, nobody else asks
      contentType: 'application/octet-stream',
      eTag: `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`,
      lastModified: stat.mtime,
    };
  }

  async finalizeUpload(tempKey: string, finalKey: string, expectedContentType?: string): Promise<FinalizeUploadResult> {
    const target = this.pathOf(finalKey);
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    await fs.promises.rename(this.pathOf(tempKey), target);
    const head = (await this.headObject(finalKey))!;
    return { finalKey, contentLength: head.contentLength, contentType: expectedContentType || head.contentType, eTag: head.eTag };
  }

  async cleanupTempObjects(olderThanHours = 24): Promise<StorageCleanupResult> {
    const folder = this.pathOf(env.STORAGE_TEMP_PREFIX);
    const names = await fs.promises.readdir(folder, { recursive: true }).catch(() => [] as string[]);
    let deletedCount = 0;
    for (const name of names) {
      const file = path.join(folder, name);
      const stat = await fs.promises.stat(file);
      if (!stat.isFile() || stat.mtimeMs > Date.now() - olderThanHours * 3_600_000) continue;
      await fs.promises.rm(file, { force: true });
      deletedCount++;
    }
    return { deletedCount, errors: [] };
  }

  async abortExpiredMultipartUploads(olderThanHours = 24): Promise<{ abortedCount: number; errors: string[] }> {
    const uploads = await fs.promises.readdir(this.parts).catch(() => [] as string[]);
    let abortedCount = 0;
    for (const uploadId of uploads) {
      const stat = await fs.promises.stat(path.join(this.parts, uploadId));
      if (stat.mtimeMs > Date.now() - olderThanHours * 3_600_000) continue;
      await this.abortMultipartUpload('', uploadId);
      abortedCount++;
    }
    return { abortedCount, errors: [] };
  }

  async isHealthy(): Promise<boolean> {
    return (await this.getHealthDetails()).healthy;
  }

  async getHealthDetails(): Promise<StorageHealthResult> {
    const start = Date.now();
    const result = { driver: 'local' as const, bucket: env.STORAGE_BUCKET };
    try {
      await fs.promises.mkdir(this.root, { recursive: true });
      await fs.promises.access(this.root, fs.constants.W_OK);
      return { ...result, healthy: true, latencyMs: Date.now() - start };
    } catch (err: any) {
      return { ...result, healthy: false, latencyMs: Date.now() - start, error: err.message };
    }
  }
}
