import { FastifyInstance } from 'fastify';
import { performanceController } from './performance.controller.js';
import { authenticate } from '../../auth/auth.middleware.js';

export async function performanceRoutes(fastify: FastifyInstance) {
  fastify.addHook('preHandler', authenticate);

  // Cache stats
  fastify.get('/performance/cache-stats', performanceController.getCacheStats.bind(performanceController));

  // Storage lifecycle cleanup worker trigger
  fastify.post('/performance/cleanup', performanceController.runCleanup.bind(performanceController));

  // Per-asset proxy generation
  fastify.post('/:id/proxy', performanceController.requestProxy.bind(performanceController));

  // Per-asset signed CDN URL
  fastify.get('/:id/cdn-url', performanceController.getCdnUrl.bind(performanceController));
}
