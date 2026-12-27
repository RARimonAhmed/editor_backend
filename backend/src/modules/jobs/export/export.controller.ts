import { FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { exportService } from './export.service.js';
import { createSuccessResponse } from '../../../core/response.js';
import { ValidationError, AuthenticationError } from '../../../core/errors.js';

const createPresetSchema = z.object({
  name: z.string().min(1),
  description: z.string().default(''),
  category: z.enum(['social', 'broadcast', 'web', 'audio', 'custom']).default('custom'),
  format: z.enum(['mp4', 'mov', 'webm']),
  resolutionWidth: z.number().int().min(160).max(7680),
  resolutionHeight: z.number().int().min(120).max(4320),
  aspectRatio: z.string().default('16:9'),
  framerate: z.number().positive().default(30.0),
  videoCodec: z.enum(['h264', 'hevc', 'vp9', 'prores']).optional(),
  audioCodec: z.enum(['aac', 'opus', 'pcm']).optional(),
  bitrateKbps: z.number().int().positive().optional(),
  audioBitrateKbps: z.number().int().positive().optional(),
  preset: z.enum(['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium', 'slow', 'slower', 'veryslow']).optional(),
});

const batchRenderSchema = z.object({
  title: z.string().optional(),
  items: z.array(
    z.object({
      projectId: z.string().uuid(),
      presetId: z.string().optional(),
      title: z.string().optional(),
      settings: z
        .object({
          format: z.enum(['mp4', 'mov', 'webm']).optional(),
          resolutionWidth: z.number().int().optional(),
          resolutionHeight: z.number().int().optional(),
          framerate: z.number().optional(),
          videoCodec: z.enum(['h264', 'hevc', 'vp9', 'prores']).optional(),
          audioCodec: z.enum(['aac', 'opus', 'pcm']).optional(),
          bitrateKbps: z.number().int().optional(),
        })
        .optional(),
    })
  ).min(1),
});

export class ExportController {
  async listPresets(request: FastifyRequest, reply: FastifyReply) {
    const userId = request.user?.userId;
    const presets = exportService.getPresets(userId);
    return reply.status(200).send(createSuccessResponse(presets, { total: presets.length }));
  }

  async createPreset(request: FastifyRequest, reply: FastifyReply) {
    if (!request.user?.userId) throw new AuthenticationError('Authentication required');
    const parse = createPresetSchema.safeParse(request.body);
    if (!parse.success) {
      throw new ValidationError('Invalid export preset configuration', parse.error.format());
    }
    const preset = exportService.createCustomPreset(request.user.userId, parse.data);
    return reply.status(201).send(createSuccessResponse(preset));
  }

  async submitBatch(request: FastifyRequest, reply: FastifyReply) {
    if (!request.user?.userId) throw new AuthenticationError('Authentication required');
    const parse = batchRenderSchema.safeParse(request.body);
    if (!parse.success) {
      throw new ValidationError('Invalid batch render request', parse.error.format());
    }
    const batch = await exportService.submitBatchRender(
      request.user.userId,
      parse.data,
      request.user.role
    );
    return reply.status(202).send(createSuccessResponse(batch));
  }

  async getBatch(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!request.user?.userId) throw new AuthenticationError('Authentication required');
    const batch = await exportService.getBatchJob(request.user.userId, request.params.id);
    return reply.status(200).send(createSuccessResponse(batch));
  }

  async cancelBatch(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!request.user?.userId) throw new AuthenticationError('Authentication required');
    const batch = await exportService.cancelBatchJob(request.user.userId, request.params.id);
    return reply.status(200).send(createSuccessResponse(batch));
  }

  async createArchiveBundle(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!request.user?.userId) throw new AuthenticationError('Authentication required');
    const bundle = await exportService.createProjectArchiveBundle(request.user.userId, request.params.id);
    return reply.status(201).send(createSuccessResponse(bundle));
  }

  async getDownloadHistory(request: FastifyRequest, reply: FastifyReply) {
    if (!request.user?.userId) throw new AuthenticationError('Authentication required');
    const history = exportService.getDownloadHistory(request.user.userId);
    return reply.status(200).send(createSuccessResponse(history, { total: history.length }));
  }
}

export const exportController = new ExportController();

