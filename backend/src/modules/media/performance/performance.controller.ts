import { FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { proxyService } from './proxy.service.js';
import { mediaCacheService } from './media-cache.service.js';
import { cdnService } from './cdn.service.js';
import { storageLifecycleService } from './storage-lifecycle.service.js';
import { mediaService } from '../media.service.js';
import { createSuccessResponse } from '../../../core/response.js';
import { ValidationError } from '../../../core/errors.js';

const proxyRequestSchema = z.object({
  resolution: z.enum(['360p', '540p', '720p', '1080p']).optional(),
  codec: z.enum(['h264', 'prores']).optional(),
  bitrateKbps: z.number().int().positive().optional(),
});

export class PerformanceController {
  // POST /api/v1/media/:id/proxy
  async requestProxy(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const parse = proxyRequestSchema.safeParse(request.body || {});
    if (!parse.success) {
      throw new ValidationError('Invalid proxy request parameters', parse.error.format());
    }

    const userId = request.user!.userId;
    const mediaId = request.params.id;

    const result = await proxyService.generateProxy(userId, {
      mediaId,
      resolution: parse.data.resolution,
      codec: parse.data.codec,
      bitrateKbps: parse.data.bitrateKbps,
    });

    return reply.status(200).send(createSuccessResponse(result));
  }

  // GET /api/v1/media/:id/cdn-url
  async getCdnUrl(
    request: FastifyRequest<{ Params: { id: string }; Querystring: { expiresIn?: number } }>,
    reply: FastifyReply
  ) {
    const userId = request.user!.userId;
    const asset = await mediaService.getById(userId, request.params.id);
    const expiresIn = request.query?.expiresIn ? Number(request.query.expiresIn) : 86400;

    const cdnInfo = cdnService.getSignedCdnUrl(asset.fileKey, {
      expiresInSeconds: expiresIn,
      downloadFilename: asset.name,
    });

    reply.header('Cache-Control', cdnInfo.cacheControl);
    return reply.status(200).send(createSuccessResponse(cdnInfo));
  }

  // GET /api/v1/media/performance/cache-stats
  async getCacheStats(_request: FastifyRequest, reply: FastifyReply) {
    const stats = mediaCacheService.getStats();
    return reply.status(200).send(createSuccessResponse(stats));
  }

  // POST /api/v1/media/performance/cleanup
  async runCleanup(
    request: FastifyRequest<{ Body?: { retentionDays?: number } }>,
    reply: FastifyReply
  ) {
    const retentionDays = request.body?.retentionDays ?? 7;
    const result = await storageLifecycleService.runStorageCleanup(retentionDays);
    return reply.status(200).send(createSuccessResponse(result));
  }
}

export const performanceController = new PerformanceController();

