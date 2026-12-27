import { FastifyInstance } from 'fastify';
import { createSuccessResponse } from '../../core/response.js';
import { ValidationError } from '../../core/errors.js';
import { authenticate } from '../auth/auth.middleware.js';
import { stockQuerySchema, stockService, type StockService } from './stock.service.js';

/** Free photos and videos. Signed-in users only: every question counts against the allowance of the key. */
export async function stockRoutes(fastify: FastifyInstance, options: { service?: StockService }) {
  const service = options.service ?? stockService;

  fastify.get('/', { preHandler: [authenticate] }, async (request) => {
    const query = stockQuerySchema.safeParse(request.query);
    if (!query.success) throw new ValidationError('Invalid query parameters', query.error.format());
    return createSuccessResponse(await service.search(query.data));
  });
}
