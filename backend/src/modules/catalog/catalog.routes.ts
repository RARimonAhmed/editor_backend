import { createReadStream, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FastifyInstance } from 'fastify';
import { createSuccessResponse } from '../../core/response.js';
import { NotFoundError, ValidationError } from '../../core/errors.js';
import { requireAdmin } from '../admin/admin.routes.js';
import { listCatalogQuerySchema } from './catalog.schemas.js';
import { catalogService, type CatalogService } from './catalog.service.js';

/** backend/data/sounds, made by scripts/make-sounds.mjs. */
const SOUNDS = fileURLToPath(new URL('../../../data/sounds/', import.meta.url));

/** Effects, filters, animations, transitions, titles, stickers, sounds and templates shown in the editor app. */
export async function catalogRoutes(fastify: FastifyInstance, options: { service?: CatalogService }) {
  const service = options.service ?? catalogService;

  fastify.get('/', async (request) => {
    const query = listCatalogQuerySchema.safeParse(request.query);
    if (!query.success) throw new ValidationError('Invalid query parameters', query.error.format());
    const result = service.list(query.data);
    return createSuccessResponse(result, { total: result.items.length });
  });

  fastify.get<{ Params: { file: string } }>('/sounds/:file', async (request, reply) => {
    const { file } = request.params;
    // Only plain names: the pattern also keeps the path inside the folder.
    const path = join(SOUNDS, file);
    if (!/^[a-z0-9_]{1,60}\.m4a$/.test(file) || !existsSync(path)) throw new NotFoundError(`Sound not found: ${file}`);
    return reply.type('audio/mp4').header('cache-control', 'public, max-age=86400').send(createReadStream(path));
  });

  fastify.get<{ Params: { id: string } }>('/:id', async (request) => createSuccessResponse(service.get(request.params.id)));

  fastify.post('/', { preHandler: requireAdmin }, async (request, reply) => {
    return reply.status(201).send(createSuccessResponse(service.save(request.body)));
  });

  fastify.delete<{ Params: { id: string } }>('/:id', { preHandler: requireAdmin }, async (request, reply) => {
    service.remove(request.params.id);
    return reply.status(204).send();
  });
}
