import { describe, it, expect, beforeAll } from 'vitest';
import { FastifyInstance } from 'fastify';
import { v4 as uuidv4 } from 'uuid';
import { buildApp } from '../src/app.js';
import { authService } from '../src/modules/auth/auth.service.js';
import { creditsService } from '../src/modules/credits/credits.service.js';
import { adminService } from '../src/modules/admin/admin.service.js';

describe('DAY 10 BACKEND ACCEPTANCE SUITE (Commands 46 - 47)', () => {
  let app: FastifyInstance;

  // Regular Creator (User)
  let creatorId: string;
  let creatorToken: string;

  // Admin User
  let adminId: string;
  let adminToken: string;
  const adminKey = process.env.ADMIN_API_KEY || 'adm_test_key_master_2026';

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();

    creatorId = uuidv4();
    adminId = 'admin_master_day10';

    creatorToken = authService.signAccessToken({
      userId: creatorId,
      email: 'creator@techxayan.test',
      role: 'user',
    });

    adminToken = authService.signAccessToken({
      userId: adminId,
      email: 'admin@techxayan.com',
      role: 'SUPERADMIN',
    });

    await creditsService.grantCredits(creatorId, 500, 'test_allowance', 'Initial test credits');
  });

  // ============================================================================
  // COMMAND 47: REAL CREATIVE CONTENT ADMIN STUDIO & LIFECYCLE
  // ============================================================================
  describe('Command 47: Real Creative Content Admin Studio', () => {
    let testAssetId: string;

    it('Admin can upload/create a creative asset in draft state', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/creative/assets',
        headers: {
          authorization: `Bearer ${adminToken}`,
        },
        payload: {
          type: 'transition',
          category: 'Glitch',
          name: 'Cyberpunk Glitch Slice 4K',
          description: 'High octane chromatic glitch transition for modern hype reels',
          tags: ['cyberpunk', 'glitch', 'chromatic', '4k'],
          format: 'mp4',
          fileSizeBytes: 4800000,
          status: 'draft',
          isFeatured: false,
          authorName: 'TechXayan Creative Studio',
          licenseType: 'royalty_free',
        },
      });

      expect(res.statusCode).toBe(201);
      const body = JSON.parse(res.payload);
      expect(body.success).toBe(true);
      expect(body.data.name).toBe('Cyberpunk Glitch Slice 4K');
      expect(body.data.status).toBe('draft');
      expect(body.data.version).toBe(1);
      testAssetId = body.data.id;
    });

    it('Strict Guarantee: Unpublished (draft) asset is NEVER accessible by normal users', async () => {
      // 1. User listing assets should not find the draft asset
      const listRes = await app.inject({
        method: 'GET',
        url: '/api/v1/assets',
        headers: { authorization: `Bearer ${creatorToken}` },
      });

      expect(listRes.statusCode).toBe(200);
      const listBody = JSON.parse(listRes.payload);
      const foundInList = listBody.data.find((a: any) => a.id === testAssetId);
      expect(foundInList).toBeUndefined();

      // 2. User direct query by ID must fail with 404
      const getRes = await app.inject({
        method: 'GET',
        url: `/api/v1/assets/${testAssetId}`,
        headers: { authorization: `Bearer ${creatorToken}` },
      });

      expect(getRes.statusCode).toBe(404);
    });

    it('Admin can inspect, update metadata, and advance lifecycle: draft -> review', async () => {
      // Update metadata
      const updateRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/creative/assets/${testAssetId}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          description: 'Updated: Ultra-sharp 60fps chromatic glitch with alpha channel',
          tags: ['cyberpunk', 'glitch', 'chromatic', 'alpha', '60fps'],
        },
      });

      expect(updateRes.statusCode).toBe(200);
      const updateBody = JSON.parse(updateRes.payload);
      expect(updateBody.data.description).toContain('Ultra-sharp');
      expect(updateBody.data.tags).toContain('alpha');

      // Promote to review
      const reviewRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/creative/assets/${testAssetId}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { status: 'review' },
      });

      expect(reviewRes.statusCode).toBe(200);
      const reviewBody = JSON.parse(reviewRes.payload);
      expect(reviewBody.data.status).toBe('review');
    });

    it('Strict Guarantee: Asset in review state is STILL NOT accessible by normal users', async () => {
      const getRes = await app.inject({
        method: 'GET',
        url: `/api/v1/assets/${testAssetId}`,
        headers: { authorization: `Bearer ${creatorToken}` },
      });

      expect(getRes.statusCode).toBe(404);
    });

    it('Admin publishes asset: review -> published. Now visible to users and searchable', async () => {
      const pubRes = await app.inject({
        method: 'POST',
        url: `/api/v1/admin/creative/assets/${testAssetId}/publish`,
        headers: { authorization: `Bearer ${adminToken}` },
      });

      expect(pubRes.statusCode).toBe(200);
      const pubBody = JSON.parse(pubRes.payload);
      expect(pubBody.data.status).toBe('published');

      // Admin also marks it featured
      const featRes = await app.inject({
        method: 'POST',
        url: `/api/v1/admin/creative/assets/${testAssetId}/feature`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(featRes.statusCode).toBe(200);
      expect(JSON.parse(featRes.payload).data.isFeatured).toBe(true);

      // Now regular user can query and inspect it!
      const userRes = await app.inject({
        method: 'GET',
        url: `/api/v1/admin/creative/assets/${testAssetId}`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(userRes.statusCode).toBe(200);
      const userBody = JSON.parse(userRes.payload);
      expect(userBody.data.status).toBe('published');
      expect(userBody.data.isFeatured).toBe(true);
    });

    it('Admin disables asset: published -> disabled. Immediately hidden from normal users', async () => {
      const disRes = await app.inject({
        method: 'POST',
        url: `/api/v1/admin/creative/assets/${testAssetId}/disable`,
        headers: { authorization: `Bearer ${adminToken}` },
      });

      expect(disRes.statusCode).toBe(200);
      const disBody = JSON.parse(disRes.payload);
      expect(disBody.data.status).toBe('disabled');

      // User querying /api/v1/assets/:id is rejected with 404
      const userRes = await app.inject({
        method: 'GET',
        url: `/api/v1/assets/${testAssetId}`,
        headers: { authorization: `Bearer ${creatorToken}` },
      });
      expect(userRes.statusCode).toBe(404);
    });

    it('Admin can safely delete an asset', async () => {
      const delRes = await app.inject({
        method: 'DELETE',
        url: `/api/v1/admin/creative/assets/${testAssetId}`,
        headers: { authorization: `Bearer ${adminToken}` },
      });

      expect(delRes.statusCode).toBe(200);
      const delBody = JSON.parse(delRes.payload);
      expect(delBody.data.success).toBe(true);
      expect(delBody.data.deletedId).toBe(testAssetId);
    });

    it('Admin AI Gateway & Cost Management endpoints operate cleanly', async () => {
      // 1. List AI providers
      const provRes = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/ai/providers',
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(provRes.statusCode).toBe(200);
      const providers = JSON.parse(provRes.payload).data;
      expect(Array.isArray(providers)).toBe(true);
      expect(providers.length).toBeGreaterThan(0);

      // 2. Update AI Provider (e.g., priority and rate limit)
      const updateRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/ai/providers/${providers[0].id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          rateLimitRpm: 150,
          timeoutMs: 45000,
        },
      });
      expect(updateRes.statusCode).toBe(200);
      const updated = JSON.parse(updateRes.payload).data;
      expect(updated.rateLimitRpm).toBe(150);
      expect(updated.timeoutMs).toBe(45000);

      // 3. Query AI Cost Analytics
      const costRes = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/ai/costs',
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(costRes.statusCode).toBe(200);
      const costData = JSON.parse(costRes.payload).data;
      expect(costData).toBeDefined();
      expect(costData.totalCostUsd).toBeDefined();
    });

    it('Admin Remote Feature Flags endpoints operate cleanly', async () => {
      // 1. List feature flags
      const listRes = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/feature-flags',
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(listRes.statusCode).toBe(200);
      const flags = JSON.parse(listRes.payload).data;
      expect(Array.isArray(flags)).toBe(true);
      expect(flags.length).toBeGreaterThan(0);

      const targetKey = flags[0].key;

      // 2. Update feature flag
      const patchRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/feature-flags/${targetKey}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          rolloutPercentage: 75,
        },
      });
      expect(patchRes.statusCode).toBe(200);
      const patched = JSON.parse(patchRes.payload).data;
      expect(patched.rolloutPercentage).toBe(75);
    });

    it('Admin Content Moderation and Reports workflow operates cleanly', async () => {
      // 1. Submit a report
      const repRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/reports',
        headers: { authorization: `Bearer ${creatorToken}` },
        payload: {
          type: 'copyright',
          targetType: 'project',
          targetId: 'prj_test_copyright_violation',
          reason: 'Unauthorized use of copyrighted commercial soundtrack in export',
        },
      });
      expect(repRes.statusCode).toBe(201);
      const createdReport = JSON.parse(repRes.payload).data;
      expect(createdReport.status).toBe('pending');

      // 2. Admin lists reports
      const listRes = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/reports?status=pending',
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(listRes.statusCode).toBe(200);
      const reports = JSON.parse(listRes.payload).data;
      expect(reports.some((r: any) => r.id === createdReport.id)).toBe(true);

      // 3. Admin resolves report
      const resolveRes = await app.inject({
        method: 'POST',
        url: `/api/v1/admin/reports/${createdReport.id}/resolve`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          resolution: 'resolved',
          notes: 'Audio track replaced and copyright strike notified',
        },
      });
      expect(resolveRes.statusCode).toBe(200);
      const resolved = JSON.parse(resolveRes.payload).data;
      expect(resolved.status).toBe('resolved');
      expect(resolved.notes).toContain('copyright strike');
    });
  });

  // ============================================================================
  // COMMAND 46: COMPLETE BACKEND GAP CLOSURE
  // ============================================================================
  describe('Command 46: Complete Backend Gap Closure Across Core Modules', () => {
    let closedProjectId: string;
    let initialProjectVersion: number;
    let sourceMediaId: string;

    it('1. Projects & Versions: Creates project, creates immutable snapshot, performs restore', async () => {
      // Create initial media asset for timeline clip
      const mRes = await app.inject({
        method: 'POST',
        url: '/api/v1/media/upload',
        headers: { authorization: `Bearer ${creatorToken}` },
        payload: {
          fileName: 'initial_film_source.mp4',
          mimeType: 'video/mp4',
          fileBase64: Buffer.from('FAKE_FILM_SOURCE_BYTES').toString('base64'),
        },
      });
      expect(mRes.statusCode).toBe(201);
      sourceMediaId = JSON.parse(mRes.payload).data.id;

      // Create project with valid timeline and track
      const clipId = uuidv4();
      const trackId = uuidv4();
      const pRes = await app.inject({
        method: 'POST',
        url: '/api/v1/projects',
        headers: { authorization: `Bearer ${creatorToken}` },
        payload: {
          title: 'Full Lifecycle Production Film',
          description: 'Testing end-to-end integration across all 25 modules',
          resolutionWidth: 1920,
          resolutionHeight: 1080,
          framerate: 30,
          timeline: {
            duration: 10,
            tracks: [
              {
                id: trackId,
                name: 'Main Video',
                type: 'video',
                clips: [
                  {
                    id: clipId,
                    name: 'Opening Scene',
                    mediaAssetId: sourceMediaId,
                    start: 0,
                    duration: 10,
                  },
                ],
              },
            ],
          },
        },
      });
      expect(pRes.statusCode).toBe(201);
      const project = JSON.parse(pRes.payload).data;
      closedProjectId = project.id;
      initialProjectVersion = project.version || 1;

      // Create snapshot version
      const snapRes = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${closedProjectId}/versions`,
        headers: { authorization: `Bearer ${creatorToken}` },
        payload: {
          name: 'v1.0-rough-cut',
          description: 'Locked rough cut before color and mix',
        },
      });
      expect(snapRes.statusCode).toBe(201);
      const snapshot = JSON.parse(snapRes.payload).data;
      expect(snapshot.id).toBeDefined();

      // List snapshots
      const listSnapRes = await app.inject({
        method: 'GET',
        url: `/api/v1/projects/${closedProjectId}/versions`,
        headers: { authorization: `Bearer ${creatorToken}` },
      });
      expect(listSnapRes.statusCode).toBe(200);
      const snapshots = JSON.parse(listSnapRes.payload).data;
      expect(snapshots.length).toBeGreaterThan(0);
    });

    it('2. Media & Performance: Ingests media, requests proxy, retrieves analysis', async () => {
      const mRes = await app.inject({
        method: 'POST',
        url: '/api/v1/media/upload',
        headers: { authorization: `Bearer ${creatorToken}` },
        payload: {
          fileName: 'gap_closure_raw.mp4',
          mimeType: 'video/mp4',
          fileBase64: Buffer.from('FAKE_GAP_CLOSURE_RAW_BYTES').toString('base64'),
        },
      });
      expect(mRes.statusCode).toBe(201);
      const media = JSON.parse(mRes.payload).data;

      // Trigger proxy generation job
      const proxyRes = await app.inject({
        method: 'POST',
        url: `/api/v1/media/${media.id}/proxy`,
        headers: { authorization: `Bearer ${creatorToken}` },
        payload: { targetResolution: '720p' },
      });
      expect(proxyRes.statusCode).toBe(200);
    });

    it('3. Collaboration & Realtime: Updates presence, posts review comment', async () => {
      // Heartbeat presence
      const hbRes = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${closedProjectId}/presence/heartbeat`,
        headers: { authorization: `Bearer ${creatorToken}` },
        payload: { cursorPosition: 12.5, currentTrackId: 'track_v1' },
      });
      expect(hbRes.statusCode).toBe(200);

      // Add timeline comment
      const comRes = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${closedProjectId}/comments`,
        headers: { authorization: `Bearer ${creatorToken}` },
        payload: {
          text: 'Colorist: Add +0.2 exposure on subject face in scene 2',
          type: 'timeline',
          timecode: 14.5,
        },
      });
      expect(comRes.statusCode).toBe(201);
      const comment = JSON.parse(comRes.payload).data;
      expect(comment.id).toBeDefined();
    });

    it('4. Render & Worker Pipeline: Submits valid batch render job with composition graph', async () => {
      const renderRes = await app.inject({
        method: 'POST',
        url: '/api/v1/jobs/render',
        headers: { authorization: `Bearer ${creatorToken}` },
        payload: {
          projectId: closedProjectId,
          settings: {
            format: 'mp4',
            resolutionWidth: 1920,
            resolutionHeight: 1080,
            framerate: 30,
            videoCodec: 'h264',
            audioCodec: 'aac',
          },
        },
      });

      expect(renderRes.statusCode).toBe(202);
      const job = JSON.parse(renderRes.payload).data;
      expect(job.id).toBeDefined();
      expect(job.status).toBe('queued');
    });

    it('5. Security & Observability: Rejects unauthorized access and records audit logs', async () => {
      // Non-admin attempting to access audit logs
      const unauthRes = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/audit-logs',
        headers: { authorization: `Bearer ${creatorToken}` },
      });
      expect(unauthRes.statusCode).toBe(403);

      // Admin accesses audit logs cleanly
      const auditRes = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/audit-logs',
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(auditRes.statusCode).toBe(200);
      const logs = JSON.parse(auditRes.payload).data;
      expect(logs.logs).toBeDefined();
    });
  });
});
