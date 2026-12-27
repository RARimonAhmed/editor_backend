import { describe, it, expect, beforeAll } from 'vitest';
import { FastifyInstance } from 'fastify';
import { v4 as uuidv4 } from 'uuid';
import { buildApp } from '../src/app.js';
import { authService } from '../src/modules/auth/auth.service.js';
import { creditsService } from '../src/modules/credits/credits.service.js';
import { mediaCacheService } from '../src/modules/media/performance/media-cache.service.js';
import { exportService, BUILT_IN_EXPORT_PRESETS } from '../src/modules/jobs/export/export.service.js';

describe('DAY 9 BACKEND ACCEPTANCE SUITE (Commands 41 - 45)', () => {
  let app: FastifyInstance;

  // User A (Alice - Project Owner)
  let userAId: string;
  let tokenA: string;

  // User B (Bob - Attacker / Different Tenant)
  let userBId: string;
  let tokenB: string;

  // Shared test entity IDs
  let projectAId: string;
  let mediaAId: string;
  let renderJobAId: string;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();

    userAId = uuidv4();
    userBId = uuidv4();

    tokenA = authService.signAccessToken({
      userId: userAId,
      email: 'alice@creators.test',
      role: 'user',
    });

    tokenB = authService.signAccessToken({
      userId: userBId,
      email: 'bob@creators.test',
      role: 'user',
    });

    // Provide initial credits for rendering
    await creditsService.grantCredits(userAId, 1000, 'test_allowance', 'Initial test rendering credits');
  });

  // ============================================================================
  // COMMAND 41: FULL SECURITY AUDIT + HARDENING
  // ============================================================================
  describe('Command 41: Full Security Audit + Hardening', () => {
    it('Setup: User A creates a project, media asset, and render job', async () => {
      // 1. Upload Direct Media for User A
      const mediaRes = await app.inject({
        method: 'POST',
        url: '/api/v1/media/upload',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          fileName: 'alice_source_raw.mp4',
          mimeType: 'video/mp4',
          fileBase64: Buffer.from('FAKE_RAW_VIDEO_STREAM_BYTES').toString('base64'),
        },
      });
      expect(mediaRes.statusCode).toBe(201);
      mediaAId = mediaRes.json().data.id;

      // 2. Create Project for User A with a valid track and clip
      const clipId = uuidv4();
      const trackId = uuidv4();
      const projRes = await app.inject({
        method: 'POST',
        url: '/api/v1/projects',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          title: "Alice's Secret Documentary",
          description: 'Classified cut',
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
                    mediaAssetId: mediaAId,
                    start: 0,
                    duration: 10,
                  },
                ],
              },
            ],
          },
        },
      });
      expect(projRes.statusCode).toBe(201);
      projectAId = projRes.json().data.id;

      // 3. Create Render Job for User A
      const renderRes = await app.inject({
        method: 'POST',
        url: '/api/v1/jobs/render',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          projectId: projectAId,
          format: 'mp4',
          resolutionWidth: 1920,
          resolutionHeight: 1080,
        },
      });
      expect(renderRes.statusCode).toBe(202);
      renderJobAId = renderRes.json().data.id;
    });

    it('Cross-Tenant Project Isolation: User B cannot GET, PATCH, or DELETE User A\'s project', async () => {
      // Attempt GET
      const getRes = await app.inject({
        method: 'GET',
        url: `/api/v1/projects/${projectAId}`,
        headers: { authorization: `Bearer ${tokenB}` },
      });
      expect(getRes.statusCode).toBe(403);

      // Attempt PATCH
      const patchRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/projects/${projectAId}`,
        headers: { authorization: `Bearer ${tokenB}` },
        payload: { title: 'Hacked by Bob' },
      });
      expect(patchRes.statusCode).toBe(403);

      // Attempt DELETE
      const deleteRes = await app.inject({
        method: 'DELETE',
        url: `/api/v1/projects/${projectAId}`,
        headers: { authorization: `Bearer ${tokenB}` },
      });
      expect(deleteRes.statusCode).toBe(403);
    });

    it('Cross-Tenant Media Isolation: User B cannot access, download, stream, or analyze User A\'s media', async () => {
      // Attempt GET media metadata
      const getRes = await app.inject({
        method: 'GET',
        url: `/api/v1/media/${mediaAId}`,
        headers: { authorization: `Bearer ${tokenB}` },
      });
      expect(getRes.statusCode).toBe(403);

      // Attempt GET media download URL
      const dlRes = await app.inject({
        method: 'GET',
        url: `/api/v1/media/${mediaAId}/download`,
        headers: { authorization: `Bearer ${tokenB}` },
      });
      expect(dlRes.statusCode).toBe(403);

      // Attempt GET media stream URL
      const streamRes = await app.inject({
        method: 'GET',
        url: `/api/v1/media/${mediaAId}/stream`,
        headers: { authorization: `Bearer ${tokenB}` },
      });
      expect(streamRes.statusCode).toBe(403);

      // Attempt POST trigger AI analysis
      const analysisRes = await app.inject({
        method: 'POST',
        url: `/api/v1/media/${mediaAId}/analysis`,
        headers: { authorization: `Bearer ${tokenB}` },
      });
      expect(analysisRes.statusCode).toBe(403);
    });

    it('Cross-Tenant Render Isolation: User B cannot view, download, or cancel User A\'s render job', async () => {
      // Attempt GET render job
      const getRes = await app.inject({
        method: 'GET',
        url: `/api/v1/jobs/render/${renderJobAId}`,
        headers: { authorization: `Bearer ${tokenB}` },
      });
      expect(getRes.statusCode).toBe(403);

      // Attempt GET render download URL
      const dlRes = await app.inject({
        method: 'GET',
        url: `/api/v1/jobs/render/${renderJobAId}/download-url`,
        headers: { authorization: `Bearer ${tokenB}` },
      });
      expect(dlRes.statusCode).toBe(403);

      // Attempt POST cancel render job
      const cancelRes = await app.inject({
        method: 'POST',
        url: `/api/v1/jobs/render/${renderJobAId}/cancel`,
        headers: { authorization: `Bearer ${tokenB}` },
      });
      expect(cancelRes.statusCode).toBe(403);
    });

    it('Cross-Tenant Comments Isolation: User B cannot read or post review comments on User A\'s project', async () => {
      // Attempt POST comment
      const postRes = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectAId}/comments`,
        headers: { authorization: `Bearer ${tokenB}` },
        payload: {
          type: 'timeline',
          timecode: 10.5,
          text: 'Unauthorized comment attempt',
        },
      });
      expect(postRes.statusCode).toBe(403);

      // Attempt GET comments
      const getRes = await app.inject({
        method: 'GET',
        url: `/api/v1/projects/${projectAId}/comments`,
        headers: { authorization: `Bearer ${tokenB}` },
      });
      expect(getRes.statusCode).toBe(403);
    });

    it('Admin Endpoint Hardening: Standard user B is rejected with 403 Forbidden from admin endpoints', async () => {
      const adminRes = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/stats',
        headers: { authorization: `Bearer ${tokenB}` },
      });
      expect(adminRes.statusCode).toBe(403);
    });
  });

  // ============================================================================
  // COMMAND 42: MEDIA PERFORMANCE INFRASTRUCTURE
  // ============================================================================
  describe('Command 42: Media Performance Infrastructure', () => {
    it('stores and retrieves version-keyed render cache, and invalidates on project change', async () => {
      const segHash = 'hash_intro_segment_1080p';
      mediaCacheService.setRenderCache(projectAId, 1, segHash, { renderedFrameCount: 300 });

      // Cache hit for v1
      const hit = mediaCacheService.getRenderCache(projectAId, 1, segHash);
      expect(hit).not.toBeNull();
      expect(hit?.data.renderedFrameCount).toBe(300);

      // Invalidation on project version bump
      mediaCacheService.invalidateProjectCache(projectAId);
      const afterInvalidation = mediaCacheService.getRenderCache(projectAId, 1, segHash);
      expect(afterInvalidation).toBeNull();
    });

    it('generates on-demand lightweight 720p editing proxy for video asset', async () => {
      const proxyRes = await app.inject({
        method: 'POST',
        url: `/api/v1/media/${mediaAId}/proxy`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          resolution: '720p',
          codec: 'h264',
        },
      });

      expect(proxyRes.statusCode).toBe(200);
      const data = proxyRes.json().data;
      expect(data.mediaId).toBe(mediaAId);
      expect(data.resolution).toBe('720p');
      expect(data.codec).toBe('h264');
      expect(data.proxyUrl).toBeDefined();
    });

    it('generates signed CDN URL with token authentication and immutable Cache-Control header', async () => {
      const cdnRes = await app.inject({
        method: 'GET',
        url: `/api/v1/media/${mediaAId}/cdn-url?expiresIn=3600`,
        headers: { authorization: `Bearer ${tokenA}` },
      });

      expect(cdnRes.statusCode).toBe(200);
      expect(cdnRes.headers['cache-control']).toContain('public, max-age=31536000, immutable');
      const data = cdnRes.json().data;
      expect(data.cdnUrl).toContain('https://cdn.techxayan.com');
      expect(data.cdnUrl).toContain('token=');
      expect(data.cdnUrl).toContain('expires=');
    });

    it('executes storage lifecycle cleanup sweep', async () => {
      const cleanupRes = await app.inject({
        method: 'POST',
        url: '/api/v1/media/performance/cleanup',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: { retentionDays: 7 },
      });

      expect(cleanupRes.statusCode).toBe(200);
      const data = cleanupRes.json().data;
      expect(data.cleanedAt).toBeDefined();
      expect(data.scannedCount).toBeGreaterThanOrEqual(0);
    });
  });

  // ============================================================================
  // COMMAND 43: MULTICAM + RECORDING BACKEND
  // ============================================================================
  describe('Command 43: Multicam + Recording Backend', () => {
    let sessionId: string;
    let cam1StreamId: string;
    let cam2StreamId: string;

    it('creates multicam recording session and registers multiple camera sources', async () => {
      const sessionRes = await app.inject({
        method: 'POST',
        url: '/api/v1/recording/sessions',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          projectId: projectAId,
          title: 'Podcast Episode 42 Studio Multicam',
          mode: 'multicam',
          initialStreams: [
            {
              sourceType: 'front_camera',
              deviceLabel: 'Host Close-Up (Sony A7S III)',
              resolution: '1080p',
              framerate: 30,
            },
          ],
        },
      });

      expect(sessionRes.statusCode).toBe(201);
      const session = sessionRes.json().data;
      sessionId = session.id;
      cam1StreamId = session.streams[0].id;
      expect(session.status).toBe('created');
      expect(session.streams.length).toBe(1);

      // Register secondary camera stream
      const stream2Res = await app.inject({
        method: 'POST',
        url: `/api/v1/recording/sessions/${sessionId}/streams`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          sourceType: 'external_cam',
          deviceLabel: 'Guest Angle (Blackmagic Pocket 4K)',
          resolution: '1080p',
          framerate: 30,
        },
      });

      expect(stream2Res.statusCode).toBe(201);
      cam2StreamId = stream2Res.json().data.id;
    });

    it('starts, uploads stream recordings into MediaAsset pipeline, and stops session', async () => {
      // Start recording
      const startRes = await app.inject({
        method: 'POST',
        url: `/api/v1/recording/sessions/${sessionId}/start`,
        headers: { authorization: `Bearer ${tokenA}` },
      });
      expect(startRes.statusCode).toBe(200);
      expect(startRes.json().data.status).toBe('recording');

      // Upload Camera 1 recording
      const upload1Res = await app.inject({
        method: 'POST',
        url: `/api/v1/recording/sessions/${sessionId}/streams/${cam1StreamId}/upload`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          fileName: 'cam1_host_take.mp4',
          mimeType: 'video/mp4',
          fileBase64: Buffer.from('MULTICAM_STREAM_1_PAYLOAD').toString('base64'),
          fileSizeBytes: 26,
          durationSeconds: 120,
        },
      });
      expect(upload1Res.statusCode).toBe(201);
      expect(upload1Res.json().data.asset.id).toBeDefined();

      // Upload Camera 2 recording
      const upload2Res = await app.inject({
        method: 'POST',
        url: `/api/v1/recording/sessions/${sessionId}/streams/${cam2StreamId}/upload`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          fileName: 'cam2_guest_take.mp4',
          mimeType: 'video/mp4',
          fileBase64: Buffer.from('MULTICAM_STREAM_2_PAYLOAD').toString('base64'),
          fileSizeBytes: 26,
          durationSeconds: 120,
        },
      });
      expect(upload2Res.statusCode).toBe(201);

      // Stop session
      const stopRes = await app.inject({
        method: 'POST',
        url: `/api/v1/recording/sessions/${sessionId}/stop`,
        headers: { authorization: `Bearer ${tokenA}` },
      });
      expect(stopRes.statusCode).toBe(200);
      expect(stopRes.json().data.status).toBe('stopped');
    });

    it('synchronizes streams and creates multicam track sequence in project timeline', async () => {
      // Sync Streams
      const syncRes = await app.inject({
        method: 'POST',
        url: `/api/v1/recording/sessions/${sessionId}/sync`,
        headers: { authorization: `Bearer ${tokenA}` },
      });
      expect(syncRes.statusCode).toBe(200);
      const syncPlan = syncRes.json().data;
      expect(syncPlan.syncMethod).toBe('audio_waveform_correlation');
      expect(syncPlan.streamAlignments.length).toBe(2);

      // Build multicam group tracks in project timeline
      const groupRes = await app.inject({
        method: 'POST',
        url: `/api/v1/recording/sessions/${sessionId}/create-multicam-group`,
        headers: { authorization: `Bearer ${tokenA}` },
      });
      expect(groupRes.statusCode).toBe(200);
      const groupData = groupRes.json().data;
      expect(groupData.multicamGroupId).toBeDefined();
      expect(groupData.tracksCreated).toBe(2);
      expect(groupData.projectVersion).toBeGreaterThan(1);
    });
  });

  // ============================================================================
  // COMMAND 44: COLLABORATION + VERSION CONTROL
  // ============================================================================
  describe('Command 44: Collaboration + Version Control', () => {
    it('Presence tracking: heartbeats report user position, active tracks, and active roster', async () => {
      const hbRes = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectAId}/presence/heartbeat`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          name: 'Alice Director',
          cursorTimecode: 14.2,
          activeTrackId: 'track_video_1',
        },
      });

      expect(hbRes.statusCode).toBe(200);
      expect(hbRes.json().data.cursorTimecode).toBe(14.2);

      const presenceRes = await app.inject({
        method: 'GET',
        url: `/api/v1/projects/${projectAId}/presence`,
        headers: { authorization: `Bearer ${tokenA}` },
      });
      expect(presenceRes.statusCode).toBe(200);
      const active = presenceRes.json().data.activeUsers;
      expect(active.length).toBe(1);
      expect(active[0].name).toBe('Alice Director');
    });

    it('Review & Approval Workflow: transitions project through submission and reviewer approval', async () => {
      // Submit for review
      const submitRes = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectAId}/review/submit`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: { notes: 'Ready for color pass sign-off' },
      });
      expect(submitRes.statusCode).toBe(200);
      expect(submitRes.json().data.reviewStatus).toBe('IN_REVIEW');

      // Approver decision (Approved)
      const decisionRes = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectAId}/review/decision`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: { decision: 'APPROVED', feedback: 'Grade looks broadcast ready!' },
      });
      expect(decisionRes.statusCode).toBe(200);
      expect(decisionRes.json().data.reviewStatus).toBe('APPROVED');

      // Check review status
      const statusRes = await app.inject({
        method: 'GET',
        url: `/api/v1/projects/${projectAId}/review/status`,
        headers: { authorization: `Bearer ${tokenA}` },
      });
      expect(statusRes.statusCode).toBe(200);
      expect(statusRes.json().data.reviewStatus).toBe('APPROVED');
    });

    it('Optimistic Concurrency: rejects stale expectedVersion with HTTP 409 Conflict without overwriting newer work', async () => {
      // Fetch latest project to know current version
      const currentProjRes = await app.inject({
        method: 'GET',
        url: `/api/v1/projects/${projectAId}`,
        headers: { authorization: `Bearer ${tokenA}` },
      });
      const currentVersion = currentProjRes.json().data.version;
      expect(currentVersion).toBeGreaterThan(1);

      // Attempt to save with stale base version (e.g., version 1)
      const conflictRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/projects/${projectAId}`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          expectedVersion: 1, // Stale!
          title: 'Overwriting with stale client data',
        },
      });

      expect(conflictRes.statusCode).toBe(409);
      const err = conflictRes.json();
      const code = err.error?.code || err.code;
      const details = err.error?.details || err.details;
      expect(['CONCURRENT_MODIFICATION_CONFLICT', 'CONCURRENCY_CONFLICT']).toContain(code);
      expect(details.expectedVersion).toBe(1);
      expect(details.currentVersion).toBe(currentVersion);

      // Verify server title was NOT overwritten
      const checkRes = await app.inject({
        method: 'GET',
        url: `/api/v1/projects/${projectAId}`,
        headers: { authorization: `Bearer ${tokenA}` },
      });
      expect(checkRes.json().data.title).not.toBe('Overwriting with stale client data');
    });

    it('Restores project state from snapshot non-destructively to forward version', async () => {
      // Create snapshot
      const snapRes = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectAId}/snapshots`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: { name: 'Golden Master v1 Snapshot' },
      });
      expect(snapRes.statusCode).toBe(201);
      const snapVersion = snapRes.json().data.versionNumber;

      // Restore snapshot
      const restoreRes = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectAId}/versions/${snapVersion}/restore`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {},
      });
      expect(restoreRes.statusCode).toBe(200);
      const restored = restoreRes.json().data;
      expect(restored.restoredFromVersion).toBe(snapVersion);
      expect(restored.newVersion).toBeGreaterThan(snapVersion);
    });
  });

  // ============================================================================
  // COMMAND 45: PROFESSIONAL EXPORT + BATCH RENDER PLATFORM
  // ============================================================================
  describe('Command 45: Professional Export + Batch Render Platform', () => {
    let customPresetId: string;
    let batchId: string;

    it('lists built-in export presets (YouTube, TikTok, Cinema DCI ProRes, WebM)', async () => {
      const presetsRes = await app.inject({
        method: 'GET',
        url: '/api/v1/jobs/render/presets',
        headers: { authorization: `Bearer ${tokenA}` },
      });

      expect(presetsRes.statusCode).toBe(200);
      const presets = presetsRes.json().data;
      expect(presets.length).toBeGreaterThanOrEqual(BUILT_IN_EXPORT_PRESETS.length);

      const yt4k = presets.find((p: any) => p.id === 'preset_yt_4k');
      expect(yt4k).toBeDefined();
      expect(yt4k.resolutionWidth).toBe(3840);
      expect(yt4k.framerate).toBe(60);

      const tiktok = presets.find((p: any) => p.id === 'preset_tiktok_reels_9_16');
      expect(tiktok).toBeDefined();
      expect(tiktok.aspectRatio).toBe('9:16');
    });

    it('creates custom user-defined export preset', async () => {
      const customRes = await app.inject({
        method: 'POST',
        url: '/api/v1/jobs/render/presets',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          name: 'My Custom Festival 2K Scope',
          format: 'mov',
          resolutionWidth: 2048,
          resolutionHeight: 858,
          aspectRatio: '2.39:1',
          framerate: 24,
          videoCodec: 'prores',
          audioCodec: 'pcm',
          preset: 'slow',
        },
      });

      expect(customRes.statusCode).toBe(201);
      const preset = customRes.json().data;
      customPresetId = preset.id;
      expect(preset.name).toBe('My Custom Festival 2K Scope');
      expect(preset.isBuiltIn).toBe(false);
    });

    it('submits atomic batch render job across multiple presets', async () => {
      const batchRes = await app.inject({
        method: 'POST',
        url: '/api/v1/jobs/render/batch',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          title: 'Social Multi-Platform Export Batch',
          items: [
            { projectId: projectAId, presetId: 'preset_yt_1080p' },
            { projectId: projectAId, presetId: 'preset_tiktok_reels_9_16' },
            { projectId: projectAId, presetId: customPresetId },
          ],
        },
      });

      expect(batchRes.statusCode).toBe(202);
      const batch = batchRes.json().data;
      batchId = batch.id;
      expect(batch.totalJobs).toBe(3);
      expect(batch.jobIds.length).toBe(3);
      expect(batch.status).toBe('queued');
    });

    it('retrieves batch render status and cancels batch', async () => {
      // Get Batch
      const getRes = await app.inject({
        method: 'GET',
        url: `/api/v1/jobs/render/batch/${batchId}`,
        headers: { authorization: `Bearer ${tokenA}` },
      });
      expect(getRes.statusCode).toBe(200);
      expect(getRes.json().data.totalJobs).toBe(3);

      // Cancel Batch
      const cancelRes = await app.inject({
        method: 'POST',
        url: `/api/v1/jobs/render/batch/${batchId}/cancel`,
        headers: { authorization: `Bearer ${tokenA}` },
      });
      expect(cancelRes.statusCode).toBe(200);
      expect(cancelRes.json().data.status).toBe('cancelled');
    });

    it('creates complete project archive bundle', async () => {
      const archiveRes = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectAId}/archive-bundle`,
        headers: { authorization: `Bearer ${tokenA}` },
      });

      expect(archiveRes.statusCode).toBe(201);
      const bundle = archiveRes.json().data;
      expect(bundle.archiveId).toBeDefined();
      expect(bundle.downloadUrl).toBeDefined();
      expect(bundle.manifest.projectSnapshot.id).toBe(projectAId);
    });

    it('tracks export download history and validates final outputs', async () => {
      // Record download audit event directly
      exportService.recordDownload(
        userAId,
        renderJobAId,
        "Alice's Secret Documentary",
        15840200,
        'mp4',
        '192.168.1.100',
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
      );

      const historyRes = await app.inject({
        method: 'GET',
        url: '/api/v1/jobs/render/downloads/history',
        headers: { authorization: `Bearer ${tokenA}` },
      });

      expect(historyRes.statusCode).toBe(200);
      const history = historyRes.json().data;
      expect(history.length).toBeGreaterThanOrEqual(1);
      expect(history[0].renderJobId).toBe(renderJobAId);
      expect(history[0].clientIp).toBe('192.168.1.100');
    });
  });
});
