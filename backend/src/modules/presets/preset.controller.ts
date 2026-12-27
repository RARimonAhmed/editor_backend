import { FastifyRequest, FastifyReply } from 'fastify';
import { presetService } from './preset.service.js';
import { listPresetsQuerySchema, getCapabilitiesQuerySchema } from './preset.schemas.js';
import { createSuccessResponse } from '../../core/response.js';
import { ValidationError } from '../../core/errors.js';
import { PlatformId } from './preset.types.js';

export class PresetController {
  /**
   * GET /api/v1/presets
   */
  async listPresets(request: FastifyRequest, reply: FastifyReply) {
    const parse = listPresetsQuerySchema.safeParse(request.query);
    if (!parse.success) {
      throw new ValidationError('Invalid query parameters', parse.error.format());
    }
    const result = presetService.listPresets(parse.data);
    return reply.status(200).send(createSuccessResponse(result.items, { pagination: result }));
  }

  /**
   * GET /api/v1/presets/capabilities
   */
  async getCapabilities(request: FastifyRequest, reply: FastifyReply) {
    const parse = getCapabilitiesQuerySchema.safeParse(request.query);
    if (!parse.success) {
      throw new ValidationError('Invalid capability query parameters', parse.error.format());
    }
    const capabilities = presetService.getPlatformCapabilities(parse.data.platform as PlatformId);
    return reply.status(200).send(createSuccessResponse(capabilities));
  }

  /**
   * GET /api/v1/presets/:id
   */
  async getPresetById(request: FastifyRequest, reply: FastifyReply) {
    const { id } = request.params as { id: string };
    const query = (request.query || {}) as { platform?: PlatformId };
    const preset = presetService.getPresetById(id, query.platform);
    return reply.status(200).send(createSuccessResponse(preset));
  }

  /**
   * POST /api/v1/presets/compile
   * Validates effect and compiles safely without allowing arbitrary executable code
   */
  async compileEffect(request: FastifyRequest, reply: FastifyReply) {
    const body = request.body as { id: string; version?: number; parameters?: Record<string, any> };
    if (!body || !body.id) {
      throw new ValidationError('Effect preset ID is required');
    }
    const compiled = presetService.validateAndCompileEffect(body);
    return reply.status(200).send(createSuccessResponse(compiled));
  }

  /**
   * POST /api/v1/presets/lut/upload
   * LUT upload -> validation -> metadata -> preview -> storage -> version -> publish
   */
  async uploadLut(request: FastifyRequest, reply: FastifyReply) {
    const userId = request.user?.userId || 'system';
    const body = request.body as any;
    if (!body || !body.name || !body.buffer) {
      throw new ValidationError('LUT name and file buffer are required');
    }

    const buffer = Buffer.isBuffer(body.buffer)
      ? body.buffer
      : Buffer.from(body.buffer, typeof body.buffer === 'string' && body.buffer.startsWith('data:') ? 'base64' : 'utf8');

    const lutPreset = await presetService.uploadLut(userId, {
      name: body.name,
      filename: body.filename || `${body.name}.cube`,
      buffer,
      category: body.category || 'cinematic',
      isPremium: Boolean(body.isPremium),
    });

    return reply.status(201).send(createSuccessResponse(lutPreset));
  }

  /**
   * GET /api/v1/presets/color
   * Expose color presets & LUTs to Flutter
   */
  async getColorPresets(request: FastifyRequest, reply: FastifyReply) {
    const query = (request.query || {}) as { platform?: PlatformId };
    const items = presetService.getColorPresets(query.platform);
    return reply.status(200).send(createSuccessResponse(items, { total: items.length }));
  }
}

export const presetController = new PresetController();
