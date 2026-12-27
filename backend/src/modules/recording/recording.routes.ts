import { FastifyInstance } from 'fastify';
import { recordingController } from './recording.controller.js';
import { authenticate } from '../auth/auth.middleware.js';

export async function recordingRoutes(fastify: FastifyInstance) {
  fastify.addHook('preHandler', authenticate);

  // Sessions CRUD & Lifecycle
  fastify.post('/sessions', recordingController.createSession.bind(recordingController));
  fastify.get('/sessions/:id', recordingController.getSession.bind(recordingController));
  fastify.post('/sessions/:id/start', recordingController.startSession.bind(recordingController));
  fastify.post('/sessions/:id/stop', recordingController.stopSession.bind(recordingController));

  // Camera / Source Streams
  fastify.post('/sessions/:id/streams', recordingController.registerStream.bind(recordingController));
  fastify.post('/sessions/:id/streams/:streamId/upload', recordingController.uploadStreamRecording.bind(recordingController));

  // Audio/Timecode Synchronization & Multicam Group Generation
  fastify.post('/sessions/:id/sync', recordingController.synchronizeMulticam.bind(recordingController));
  fastify.post('/sessions/:id/create-multicam-group', recordingController.createMulticamGroup.bind(recordingController));
}

