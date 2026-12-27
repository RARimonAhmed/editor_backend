import { adminApiKey } from '../../config/env.js';
import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { adminController } from './admin.controller.js';
import { authService } from '../auth/auth.service.js';
import { authenticate } from '../auth/auth.middleware.js';
import { ForbiddenError } from '../../core/errors.js';

export async function requireAdmin(request: FastifyRequest, _reply: FastifyReply) {
  const adminKeyHeader = request.headers['x-admin-key'] as string;
  const configuredAdminKey = adminApiKey();

  if (configuredAdminKey && adminKeyHeader && adminKeyHeader === configuredAdminKey) {
    (request as any).user = { userId: 'admin_api_key', email: 'admin@techxayan.com', role: 'SUPERADMIN' };
    return;
  }

  const authHeader = request.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.split(' ')[1];
    try {
      const payload = authService.verifyAccessToken(token);
      const role = (payload.role || '').toUpperCase();
      if (role === 'ADMIN' || role === 'SUPERADMIN' || (payload as any).isAdmin) {
        (request as any).user = payload;
        return;
      }
    } catch {
      // invalid token
    }
  }

  throw new ForbiddenError('Forbidden: Administrative access required');
}

export async function adminRoutes(fastify: FastifyInstance) {
  // Public admin authentication endpoint
  fastify.post('/login', adminController.adminLogin.bind(adminController));

  // Content Moderation Submission (Any Authenticated User)
  fastify.post('/reports', { preHandler: [authenticate] }, adminController.createReport.bind(adminController));

  // Protected admin routes require valid ADMIN / SUPERADMIN credentials or x-admin-key
  fastify.register(async (protectedAdmin) => {
    protectedAdmin.addHook('preHandler', requireAdmin);

    // Executive overview & charts telemetry
    protectedAdmin.get('/stats', adminController.getStatsOverview.bind(adminController));
    protectedAdmin.get('/overview', adminController.getStatsOverview.bind(adminController));
    protectedAdmin.get('/charts', adminController.getCharts.bind(adminController));
    protectedAdmin.get('/health', adminController.getSystemHealth.bind(adminController));
    protectedAdmin.get('/system/health', adminController.getSystemHealth.bind(adminController));

    // Core platform resources
    protectedAdmin.get('/users', adminController.listUsers.bind(adminController));
    protectedAdmin.get('/users/:id', adminController.getUserDetails.bind(adminController));
    protectedAdmin.patch('/users/:id/role', adminController.updateUserRole.bind(adminController));
    protectedAdmin.patch('/users/:id/status', adminController.updateUserStatus.bind(adminController));
    protectedAdmin.post('/users/:id/revoke-sessions', adminController.revokeUserSessions.bind(adminController));
    protectedAdmin.get('/projects', adminController.listProjects.bind(adminController));
    protectedAdmin.get('/projects/:id', adminController.getProjectDetails.bind(adminController));
    protectedAdmin.post('/projects/:id/archive', adminController.archiveProject.bind(adminController));
    protectedAdmin.post('/projects/:id/restore', adminController.restoreProject.bind(adminController));
    protectedAdmin.post('/projects/:id/snapshots', adminController.createProjectSnapshot.bind(adminController));

    protectedAdmin.get('/media', adminController.listMedia.bind(adminController));
    protectedAdmin.get('/media/summary', adminController.getMediaSummary.bind(adminController));
    protectedAdmin.get('/media/:id', adminController.getMediaDetails.bind(adminController));
    protectedAdmin.post('/media/:id/retry', adminController.retryMediaProcessing.bind(adminController));
    protectedAdmin.post('/media/:id/archive', adminController.archiveMedia.bind(adminController));
    protectedAdmin.delete('/media/:id', adminController.deleteMedia.bind(adminController));
    protectedAdmin.post('/media/:id/cleanup-orphaned', adminController.cleanupOrphanedMedia.bind(adminController));
    protectedAdmin.get('/comments', adminController.listComments.bind(adminController));
    
    // Comprehensive Job Monitoring Center
    protectedAdmin.get('/jobs', adminController.listJobs.bind(adminController));
    protectedAdmin.get('/jobs/metrics', adminController.getJobMetrics.bind(adminController));
    protectedAdmin.get('/jobs/:id', adminController.getJobDetails.bind(adminController));
    protectedAdmin.post('/jobs/:id/cancel', adminController.cancelJob.bind(adminController));
    protectedAdmin.post('/jobs/:id/retry', adminController.retryJob.bind(adminController));
    protectedAdmin.get('/failed-jobs', adminController.listFailedJobs.bind(adminController));

    // AI Job Intelligence Center
    protectedAdmin.get('/ai/jobs', adminController.listAIJobs.bind(adminController));
    protectedAdmin.get('/ai/jobs/:id', adminController.getAIJobDetails.bind(adminController));
    protectedAdmin.get('/ai/copilot/metrics', adminController.getCopilotMetrics.bind(adminController));

    // Cloud Render & Export Monitoring Center
    protectedAdmin.get('/render/jobs', adminController.listRenderJobs.bind(adminController));
    protectedAdmin.get('/render/jobs/:id', adminController.getRenderJobDetails.bind(adminController));

    // Telemetry & Billing
    protectedAdmin.get('/usage', adminController.getUsage.bind(adminController));
    protectedAdmin.get('/subscriptions', adminController.getSubscriptions.bind(adminController));
    protectedAdmin.get('/credits', adminController.getCredits.bind(adminController));
    protectedAdmin.post('/credits/grant', adminController.grantCredits.bind(adminController));
    protectedAdmin.post('/users/:id/credits/grant', adminController.grantCredits.bind(adminController));
    protectedAdmin.get('/audit-logs', adminController.listAuditLogs.bind(adminController));

    // Safe Operational Settings
    protectedAdmin.get('/settings', adminController.getSettings.bind(adminController));
    protectedAdmin.patch('/settings', adminController.updateSettings.bind(adminController));

    // Creative Content Studio (Day 10 - Command 47)
    protectedAdmin.get('/creative/assets', adminController.listCreativeAssets.bind(adminController));
    protectedAdmin.post('/creative/assets', adminController.createCreativeAsset.bind(adminController));
    protectedAdmin.get('/creative/assets/:id', adminController.getCreativeAsset.bind(adminController));
    protectedAdmin.patch('/creative/assets/:id', adminController.updateCreativeAsset.bind(adminController));
    protectedAdmin.post('/creative/assets/:id/publish', adminController.publishCreativeAsset.bind(adminController));
    protectedAdmin.post('/creative/assets/:id/disable', adminController.disableCreativeAsset.bind(adminController));
    protectedAdmin.post('/creative/assets/:id/feature', adminController.toggleFeatureCreativeAsset.bind(adminController));
    protectedAdmin.delete('/creative/assets/:id', adminController.deleteCreativeAsset.bind(adminController));

    // AI Providers & Cost Controls (Day 10 - Command 47)
    protectedAdmin.get('/ai/providers', adminController.listAiProviders.bind(adminController));
    protectedAdmin.patch('/ai/providers/:id', adminController.updateAiProvider.bind(adminController));
    protectedAdmin.get('/ai/costs', adminController.getAiCostAnalytics.bind(adminController));

    // Feature Flags & Remote Configuration (Day 10 - Command 47)
    protectedAdmin.get('/feature-flags', adminController.listFeatureFlags.bind(adminController));
    protectedAdmin.patch('/feature-flags/:key', adminController.updateFeatureFlag.bind(adminController));

    // Content Moderation & Reports (Day 10 - Command 47)
    protectedAdmin.get('/reports', adminController.listReports.bind(adminController));
    protectedAdmin.post('/reports/:id/resolve', adminController.resolveReport.bind(adminController));
  });
}
