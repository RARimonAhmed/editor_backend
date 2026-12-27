import { FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { recordingService } from './recording.service.js';
import { createSuccessResponse } from '../../core/response.js';
import { ValidationError } from '../../core/errors.js';

const createSessionSchema = z.object({
  projectId: z.string().uuid(),
  title: z.string().optional(),
  mode: z.enum(['single', 'multicam', 'screen_cam', 'audio_only']).optional(),
  initialStreams: z
    .array(
      z.object({
        sourceType: z.enum([
          'front_camera',
          'back_camera',
          'screen',
          'external_cam',
          'microphone',
          'system_audio',
        ]),
        deviceLabel: z.string(),
        resolution: z.string().optional(),
        framerate: z.number().positive().optional(),
        audioChannels: z.number().int().positive().optional(),
      })
    )
    .optional(),
});

const registerStreamSchema = z.object({
  sourceType: z.enum([
    'front_camera',
    'back_camera',
    'screen',
    'external_cam',
    'microphone',
    'system_audio',
  ]),
  deviceLabel: z.string(),
  resolution: z.string().optional(),
  framerate: z.number().positive().optional(),
  audioChannels: z.number().int().positive().optional(),
  metadata: z.record(z.any()).optional(),
});

const uploadStreamSchema = z.object({
  fileName: z.string(),
  mimeType: z.string(),
  fileSizeBytes: z.number().nonnegative(),
  fileBase64: z.string().optional(),
  durationSeconds: z.number().positive().optional(),
  syncTimestampMs: z.number().optional(),
});

const createMulticamGroupSchema = z.object({
  multicamGroupName: z.string().optional(),
  insertIntoTimeline: z.boolean().optional(),
  baseTrackIndex: z.number().int().nonnegative().optional(),
});

export class RecordingController {
  async createSession(request: FastifyRequest, reply: FastifyReply) {
    const parse = createSessionSchema.safeParse(request.body);
    if (!parse.success) {
      throw new ValidationError('Invalid recording session parameters', parse.error.format());
    }
    const userId = request.user!.userId;
    const session = await recordingService.createSession(userId, parse.data);
    return reply.status(201).send(createSuccessResponse(session));
  }

  async getSession(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const userId = request.user!.userId;
    const session = await recordingService.getSession(userId, request.params.id);
    return reply.status(200).send(createSuccessResponse(session));
  }

  async startSession(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const userId = request.user!.userId;
    const session = await recordingService.startSession(userId, request.params.id);
    return reply.status(200).send(createSuccessResponse(session));
  }

  async stopSession(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const userId = request.user!.userId;
    const session = await recordingService.stopSession(userId, request.params.id);
    return reply.status(200).send(createSuccessResponse(session));
  }

  async registerStream(
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) {
    const parse = registerStreamSchema.safeParse(request.body);
    if (!parse.success) {
      throw new ValidationError('Invalid stream registration parameters', parse.error.format());
    }
    const userId = request.user!.userId;
    const stream = await recordingService.registerStream(userId, request.params.id, parse.data);
    return reply.status(201).send(createSuccessResponse(stream));
  }

  async uploadStreamRecording(
    request: FastifyRequest<{ Params: { id: string; streamId: string } }>,
    reply: FastifyReply
  ) {
    const parse = uploadStreamSchema.safeParse(request.body);
    if (!parse.success) {
      throw new ValidationError('Invalid stream recording upload payload', parse.error.format());
    }
    const userId = request.user!.userId;
    const result = await recordingService.uploadStreamRecording(
      userId,
      request.params.id,
      request.params.streamId,
      parse.data
    );
    return reply.status(201).send(createSuccessResponse(result));
  }

  async synchronizeMulticam(
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) {
    const userId = request.user!.userId;
    const syncPlan = await recordingService.synchronizeStreams(userId, request.params.id);
    return reply.status(200).send(createSuccessResponse(syncPlan));
  }

  async createMulticamGroup(
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) {
    const parse = createMulticamGroupSchema.safeParse(request.body || {});
    const userId = request.user!.userId;
    const result = await recordingService.createMulticamGroup(
      userId,
      request.params.id,
      parse.success ? parse.data : undefined
    );
    return reply.status(200).send(createSuccessResponse(result));
  }
}

export const recordingController = new RecordingController();

