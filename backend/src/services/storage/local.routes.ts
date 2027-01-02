import type { FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { env } from '../../config/env.js';
import { AppError, ForbiddenError, NotFoundError } from '../../core/errors.js';
import { PUBLIC_PREFIX, readGrant, type LocalStorageService } from './local.js';

/** The signed links of LocalStorageService: what S3 or MinIO would answer. */
export async function localStorageRoutes(app: FastifyInstance, { storage }: { storage: LocalStorageService }) {
  await app.register(fastifyStatic, { root: storage.root, serve: false });

  // A file is written to the disk as it comes in, whatever type it says it is
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', (_req, payload, done) => done(null, payload));

  const config = { rateLimit: false as const }; // one video is many requests, and the links are signed
  type Request = { Params: { '*': string }; Querystring: Record<string, unknown> };

  app.put<Request>('/*', { config }, async (req, reply) => {
    const key = req.params['*'];
    const part = readGrant('part', key, req.query);
    if (!part && !readGrant('put', key, req.query)) throw new ForbiddenError('This upload link is not valid any more');
    // Said before the file comes in: breaking off an upload also loses the answer
    if (Number(req.headers['content-length']) > env.STORAGE_MAX_UPLOAD_SIZE_BYTES) {
      throw new AppError('The file is too big for this server', 413, 'FILE_TOO_BIG');
    }
    const source = (req.body ?? req.raw) as NodeJS.ReadableStream as any;
    const eTag = part
      ? await storage.savePart(part.uploadId!, part.part!, source)
      : await storage.save(storage.pathOf(key), source);
    return reply.header('etag', eTag).send();
  });

  app.get<Request>('/*', { config }, async (req, reply) => {
    const key = req.params['*'];
    const grant = readGrant('get', key, req.query);
    if (!grant && !key.startsWith(PUBLIC_PREFIX)) throw new ForbiddenError('This link is not valid any more');
    if (!(await storage.headObject(key))) throw new NotFoundError('File not found');
    // Users' files come from the same domain as the admin page, none of them may run scripts there
    reply.header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    if (grant?.name) reply.header('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(grant.name)}`);
    return reply.sendFile(key);
  });
}
