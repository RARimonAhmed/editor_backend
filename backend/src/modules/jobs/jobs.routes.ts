import { FastifyInstance } from 'fastify';
import { jobsController } from './jobs.controller.js';
import { renderJobController } from './render-job.controller.js';
import { exportController } from './export/export.controller.js';
import { authenticate } from '../auth/auth.middleware.js';

export async function jobsRoutes(fastify: FastifyInstance) {
  fastify.addHook('preHandler', authenticate);

  // ============================================================================
  // CANONICAL CLOUD RENDER JOB PIPELINE ROUTES (/api/v1/jobs/render)
  // ============================================================================

  // 1. Submit Render Job: POST /api/v1/jobs/render
  fastify.post(
    '/render',
    {
      schema: {
        description: 'Submit an asynchronous video timeline rendering export job',
        tags: ['Render Jobs'],
        security: [{ bearerAuth: [] }],
      },
    },
    renderJobController.createRenderJob.bind(renderJobController)
  );

  // 1b. Validate Render Graph: POST /api/v1/jobs/render/validate-graph
  fastify.post(
    '/render/validate-graph',
    {
      schema: {
        description: 'Validate a server render graph specification before execution',
        tags: ['Render Jobs'],
        security: [{ bearerAuth: [] }],
      },
    },
    renderJobController.validateRenderGraph.bind(renderJobController)
  );

  // 2. List Render Jobs: GET /api/v1/jobs/render
  fastify.get(
    '/render',
    {
      schema: {
        description: 'List render jobs for authenticated user with pagination and filters',
        tags: ['Render Jobs'],
        security: [{ bearerAuth: [] }],
      },
    },
    renderJobController.listRenderJobs.bind(renderJobController)
  );

  // Export Presets: GET /api/v1/jobs/render/presets
  fastify.get(
    '/render/presets',
    {
      schema: {
        description: 'List industry standard and user-defined export presets (YouTube, TikTok, Cinema DCI, ProRes, WebM, Podcast)',
        tags: ['Render Jobs', 'Export Presets'],
        security: [{ bearerAuth: [] }],
      },
    },
    exportController.listPresets.bind(exportController)
  );

  // Create Custom Preset: POST /api/v1/jobs/render/presets
  fastify.post(
    '/render/presets',
    {
      schema: {
        description: 'Save a custom user export preset',
        tags: ['Render Jobs', 'Export Presets'],
        security: [{ bearerAuth: [] }],
      },
    },
    exportController.createPreset.bind(exportController)
  );

  // Batch Render Submission: POST /api/v1/jobs/render/batch
  fastify.post(
    '/render/batch',
    {
      schema: {
        description: 'Submit an atomic batch of video render export jobs across multiple projects or formats',
        tags: ['Render Jobs', 'Batch Rendering'],
        security: [{ bearerAuth: [] }],
      },
    },
    exportController.submitBatch.bind(exportController)
  );

  // Get Batch Render Status: GET /api/v1/jobs/render/batch/:id
  fastify.get(
    '/render/batch/:id',
    {
      schema: {
        description: 'Track aggregate progress, active child jobs, and completed outputs for a batch render',
        tags: ['Render Jobs', 'Batch Rendering'],
        security: [{ bearerAuth: [] }],
      },
    },
    exportController.getBatch.bind(exportController)
  );

  // Cancel Batch Render: POST /api/v1/jobs/render/batch/:id/cancel
  fastify.post(
    '/render/batch/:id/cancel',
    {
      schema: {
        description: 'Cancel all pending and running render jobs in an active batch',
        tags: ['Render Jobs', 'Batch Rendering'],
        security: [{ bearerAuth: [] }],
      },
    },
    exportController.cancelBatch.bind(exportController)
  );

  // Download History: GET /api/v1/jobs/render/downloads/history
  fastify.get(
    '/render/downloads/history',
    {
      schema: {
        description: 'Retrieve user export download audit logs',
        tags: ['Render Jobs'],
        security: [{ bearerAuth: [] }],
      },
    },
    exportController.getDownloadHistory.bind(exportController)
  );

  // 3. Get Render Job: GET /api/v1/jobs/render/:id
  fastify.get(
    '/render/:id',
    {
      schema: {
        description: 'Get render job status, progress percentage, settings, and output details',
        tags: ['Render Jobs'],
        security: [{ bearerAuth: [] }],
      },
    },
    renderJobController.getRenderJob.bind(renderJobController)
  );

  // 4. Cancel Render Job: POST /api/v1/jobs/render/:id/cancel
  fastify.post(
    '/render/:id/cancel',
    {
      schema: {
        description: 'Cancel an ongoing or queued cloud render job',
        tags: ['Render Jobs'],
        security: [{ bearerAuth: [] }],
      },
    },
    renderJobController.cancelRenderJob.bind(renderJobController)
  );

  // 5. Retry Render Job: POST /api/v1/jobs/render/:id/retry
  fastify.post(
    '/render/:id/retry',
    {
      schema: {
        description: 'Retry a failed cloud render job',
        tags: ['Render Jobs'],
        security: [{ bearerAuth: [] }],
      },
    },
    renderJobController.retryRenderJob.bind(renderJobController)
  );

  // 6. Request Signed Download URL: GET /api/v1/jobs/render/:id/download-url
  fastify.get(
    '/render/:id/download-url',
    {
      schema: {
        description: 'Request a signed presigned download URL for a completed render output',
        tags: ['Render Jobs'],
        security: [{ bearerAuth: [] }],
      },
    },
    renderJobController.getDownloadUrl.bind(renderJobController)
  );

  // 7. Download Alias: GET /api/v1/jobs/render/:id/download
  fastify.get(
    '/render/:id/download',
    {
      schema: {
        description: 'Alias to request signed download URL for completed render output',
        tags: ['Render Jobs'],
        security: [{ bearerAuth: [] }],
      },
    },
    renderJobController.getDownloadUrl.bind(renderJobController)
  );

  // ============================================================================
  // BACKWARDS COMPATIBILITY ROUTES (/api/v1/jobs/:id)
  // ============================================================================

  fastify.get(
    '/dead-letter',
    {
      schema: {
        description: 'Get list of dead-letter jobs that have failed max attempts',
        tags: ['Render & Processing Jobs'],
        security: [{ bearerAuth: [] }],
      },
    },
    jobsController.getDeadLetterJobs.bind(jobsController)
  );

  fastify.get(
    '/:id',
    {
      schema: {
        description: 'Get background job status, progress percentage, and output download URL',
        tags: ['Render & Processing Jobs'],
        security: [{ bearerAuth: [] }],
      },
    },
    async (request, reply) => {
      // Check render jobs first for seamless backwards compatibility
      try {
        const userId = request.user?.userId;
        const userRole = request.user?.role;
        const renderJob = await (await import('./render-job.service.js')).renderJobService.getRenderJob(
          (request.params as any).id,
          userId,
          userRole
        );
        return reply.status(200).send({ success: true, data: renderJob });
      } catch {
        return jobsController.getJob(request as any, reply);
      }
    }
  );

  fastify.post(
    '/:id/cancel',
    {
      schema: {
        description: 'Cancel an ongoing or queued background job',
        tags: ['Render & Processing Jobs'],
        security: [{ bearerAuth: [] }],
      },
    },
    async (request, reply) => {
      try {
        const userId = request.user?.userId;
        const userRole = request.user?.role;
        const renderJob = await (await import('./render-job.service.js')).renderJobService.cancelRenderJob(
          (request.params as any).id,
          userId!,
          userRole
        );
        return reply.status(200).send({ success: true, data: renderJob });
      } catch {
        return jobsController.cancelJob(request as any, reply);
      }
    }
  );

  fastify.post(
    '/:id/retry',
    {
      schema: {
        description: 'Retry a failed or dead-letter background job',
        tags: ['Render & Processing Jobs'],
        security: [{ bearerAuth: [] }],
      },
    },
    async (request, reply) => {
      try {
        const userId = request.user?.userId;
        const userRole = request.user?.role;
        const renderJob = await (await import('./render-job.service.js')).renderJobService.retryRenderJob(
          (request.params as any).id,
          userId!,
          userRole
        );
        return reply.status(200).send({ success: true, data: renderJob });
      } catch {
        return jobsController.retryJob(request as any, reply);
      }
    }
  );
}
