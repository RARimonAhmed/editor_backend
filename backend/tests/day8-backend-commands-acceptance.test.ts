import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { FastifyInstance } from 'fastify';
import { v4 as uuidv4 } from 'uuid';
import { buildApp } from '../src/app.js';
import { renderJobService } from '../src/modules/jobs/render-job.service.js';
import { RenderGraphSpec } from '../src/modules/jobs/render-job.types.js';
import { aiJobService } from '../src/modules/ai/jobs/ai-job.service.js';
import { aiJobWorker, audioAnalysisCache } from '../src/modules/ai/jobs/ai-job.worker.js';
import { presetService } from '../src/modules/presets/preset.service.js';
import { creditsService } from '../src/modules/credits/credits.service.js';
import { projectsService } from '../src/modules/projects/projects.service.js';
import { mediaService } from '../src/modules/media/media.service.js';
import { authService } from '../src/modules/auth/auth.service.js';
import { aiJobNotificationHub } from '../src/modules/ai/jobs/ai-job.ws.js';

describe('DAY 8 BACKEND ACCEPTANCE TEST SUITE (Commands 36 — 40)', () => {
  let app: FastifyInstance;
  let testUser: { id: string; email: string; token: string };
  let authHeaders: { authorization: string };
  let testProject: { id: string; title: string };
  let testMediaAsset: { id: string; name: string };

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();

    // 1. Create authenticated test user & grant credits
    const email = `day8_backend_${Date.now()}@techxayan.com`;
    const regResult = await authService.register({
      email,
      password: 'Password123!',
      displayName: 'Day 8 Backend Lead',
    });
    testUser = { id: regResult.user.id, email, token: regResult.tokens.accessToken };
    authHeaders = { authorization: `Bearer ${testUser.token}` };

    await creditsService.grantCredits(testUser.id, 500, 'test_grant', 'Day 8 test budget');

    // 2. Create target test project
    testProject = await projectsService.create(testUser.id, {
      title: 'Day 8 Backend Verification Project',
      aspectRatio: '16:9',
    });

    // 3. Create sample media asset
    testMediaAsset = await mediaService.createGeneratedAsset({
      userId: testUser.id,
      projectId: testProject.id,
      name: 'actor_take_one.mp4',
      category: 'video',
      mimeType: 'video/mp4',
      buffer: Buffer.from('TEST_VIDEO_SAMPLE_BYTES'),
      width: 1920,
      height: 1080,
      durationSeconds: 15.0,
    });
  });

  afterAll(async () => {
    await app.close();
  });

  // ============================================================================
  // COMMAND 36: SERVER RENDER GRAPH SUPPORT
  // ============================================================================
  describe('COMMAND 36: Server Render Graph Support', () => {
    it('1. Validates and accepts a compliant multi-layer graph with transforms, blend modes, adjustment layers, and masks', async () => {
      const compliantGraph: RenderGraphSpec = {
        schemaVersion: 2,
        width: 1920,
        height: 1080,
        framerate: 30,
        backgroundColor: '#000000',
        layers: [
          {
            id: 'layer-base-video',
            name: 'Base Video Track',
            zIndex: 0,
            opacity: 1.0,
            blendMode: 'normal',
            isAdjustmentLayer: false,
            clips: [
              {
                id: 'clip-1',
                mediaAssetId: testMediaAsset.id,
                start: 0,
                duration: 5,
                transform: {
                  scaleX: 1.0,
                  scaleY: 1.0,
                  positionX: 0,
                  positionY: 0,
                  rotationDegrees: 0,
                  opacity: 1.0,
                },
                masks: [
                  {
                    id: 'mask-ellipse-1',
                    type: 'ellipse',
                    feather: 15.0,
                    opacity: 1.0,
                    inverted: false,
                  },
                ],
              },
            ],
          },
          {
            id: 'layer-adjustment-grade',
            name: 'Adjustment Layer Color Grade',
            zIndex: 1,
            opacity: 0.85,
            blendMode: 'overlay',
            isAdjustmentLayer: true,
            layerEffects: [
              {
                id: 'fx-contrast',
                type: 'contrast',
                version: 1,
                parameters: { contrast: 1.25 },
              },
            ],
          },
        ],
      };

      // Call validation API
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/jobs/render/validate-graph',
        headers: authHeaders,
        payload: compliantGraph,
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().success).toBe(true);
      expect(res.json().data.valid).toBe(true);

      // Also verify direct service call passes without throwing
      expect(() => renderJobService.validateRenderGraph(compliantGraph)).not.toThrow();
    });

    it('2. Rejects non-even resolution dimensions for video encoding (e.g. 1921x1080)', async () => {
      const nonEvenGraph: RenderGraphSpec = {
        schemaVersion: 2,
        width: 1921, // Odd width
        height: 1080,
        layers: [
          {
            id: 'layer-1',
            name: 'Track',
            zIndex: 0,
            blendMode: 'normal',
          },
        ],
      };

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/jobs/render/validate-graph',
        headers: authHeaders,
        payload: nonEvenGraph,
      });

      expect(res.statusCode).toBe(400);
      expect(res.json().error?.code || res.json().code).toBe('VALIDATION_ERROR');
      expect(res.json().error.message).toContain('even dimensions');
    });

    it('3. Rejects circular nested graph definitions', async () => {
      const circularGraph: RenderGraphSpec = {
        schemaVersion: 2,
        width: 1920,
        height: 1080,
        layers: [
          {
            id: 'layer-main',
            name: 'Main Track',
            zIndex: 0,
            clips: [
              {
                id: 'clip-nested-a',
                start: 0,
                duration: 5,
                nestedGraphId: 'comp_A',
              },
            ],
          },
        ],
        nestedGraphDefinitions: {
          comp_A: {
            schemaVersion: 2,
            width: 1920,
            height: 1080,
            layers: [
              {
                id: 'sub-layer-a',
                name: 'Sub Track A',
                zIndex: 0,
                clips: [
                  {
                    id: 'clip-ref-b',
                    start: 0,
                    duration: 5,
                    nestedGraphId: 'comp_B',
                  },
                ],
              },
            ],
          },
          comp_B: {
            schemaVersion: 2,
            width: 1920,
            height: 1080,
            layers: [
              {
                id: 'sub-layer-b',
                name: 'Sub Track B',
                zIndex: 0,
                clips: [
                  {
                    id: 'clip-ref-cycle-a',
                    start: 0,
                    duration: 5,
                    nestedGraphId: 'comp_A', // Cycle!
                  },
                ],
              },
            ],
          },
        },
      };

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/jobs/render/validate-graph',
        headers: authHeaders,
        payload: circularGraph,
      });

      expect(res.statusCode).toBe(400);
      expect(res.json().error?.code || res.json().code).toBe('VALIDATION_ERROR');
      expect(res.json().error.message).toContain('Circular nested graph definition detected');
    });

    it('4. Rejects adjustment layer if no lower z-order base layer exists beneath it', async () => {
      const invalidAdjGraph: RenderGraphSpec = {
        schemaVersion: 2,
        width: 1920,
        height: 1080,
        layers: [
          {
            id: 'layer-adj-only',
            name: 'Orphan Adjustment Layer',
            zIndex: 0, // Lowest layer cannot be adjustment layer
            isAdjustmentLayer: true,
            blendMode: 'normal',
          },
        ],
      };

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/jobs/render/validate-graph',
        headers: authHeaders,
        payload: invalidAdjGraph,
      });

      expect(res.statusCode).toBe(400);
      expect(res.json().error?.code || res.json().code).toBe('VALIDATION_ERROR');
      expect(res.json().error.message).toContain('has no lower z-order base layer beneath it');
    });

    it('5. Rejects polygon mask with fewer than 3 vertices', async () => {
      const invalidPolygonGraph: RenderGraphSpec = {
        schemaVersion: 2,
        width: 1920,
        height: 1080,
        layers: [
          {
            id: 'layer-base',
            name: 'Base Layer',
            zIndex: 0,
            clips: [
              {
                id: 'clip-poly',
                start: 0,
                duration: 5,
                masks: [
                  {
                    id: 'mask-invalid-poly',
                    type: 'polygon',
                    points: [
                      { x: 0.1, y: 0.1 },
                      { x: 0.5, y: 0.5 },
                      // Missing 3rd vertex
                    ],
                  },
                ],
              },
            ],
          },
        ],
      };

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/jobs/render/validate-graph',
        headers: authHeaders,
        payload: invalidPolygonGraph,
      });

      expect(res.statusCode).toBe(400);
      expect(res.json().error?.code || res.json().code).toBe('VALIDATION_ERROR');
      expect(res.json().error.message).toContain('at least 3 vertices');
    });

    it('6. Rejects unsupported blend modes', async () => {
      const invalidBlendGraph: RenderGraphSpec = {
        schemaVersion: 2,
        width: 1920,
        height: 1080,
        layers: [
          {
            id: 'layer-base',
            name: 'Base',
            zIndex: 0,
            blendMode: 'unsupported_magic_blend_mode',
          },
        ],
      };

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/jobs/render/validate-graph',
        headers: authHeaders,
        payload: invalidBlendGraph,
      });

      expect(res.statusCode).toBe(400);
      expect(res.json().error?.code || res.json().code).toBe('VALIDATION_ERROR');
      expect(res.json().error.message).toContain('Unsupported blend mode');
    });

    it('7. Rejects executable injection in effect parameters', async () => {
      const injectionGraph: RenderGraphSpec = {
        schemaVersion: 2,
        width: 1920,
        height: 1080,
        layers: [
          {
            id: 'layer-base',
            name: 'Base',
            zIndex: 0,
            layerEffects: [
              {
                id: 'fx-exploit',
                type: 'blur',
                parameters: {
                  radius: 10,
                  evilScript: '<script>alert("pwned")</script>',
                },
              },
            ],
          },
        ],
      };

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/jobs/render/validate-graph',
        headers: authHeaders,
        payload: injectionGraph,
      });

      expect(res.statusCode).toBe(400);
      expect(res.json().error?.code || res.json().code).toBe('VALIDATION_ERROR');
      expect(res.json().error.message).toContain('Illegal executable parameter detected');
    });
  });

  // ============================================================================
  // COMMAND 37: AI ROTO + BACKGROUND REMOVAL PIPELINE
  // ============================================================================
  describe('COMMAND 37: AI Roto + Background Removal', () => {
    it('fails instead of handing out a made-up matte', async () => {
      for (const type of ['background_removal', 'segmentation', 'object_isolation', 'face_mask', 'tracked_mask', 'roto']) {
        const input = { mediaAssetId: testMediaAsset.id };
        const { job } = await aiJobService.createJob(testUser.id, { type: type as any, projectId: testProject.id, input });
        await aiJobWorker.processJob({ id: `q_${type}`, data: { jobId: job.id, userId: testUser.id, type, input } } as any);

        const res = await aiJobService.getJob(job.id, testUser.id);
        expect(res.status, type).not.toBe('COMPLETED');
        expect(res.output, type).toBeFalsy();
        expect(JSON.stringify(res), type).toContain('AI cutout in the Windows app');
      }
      const project = await projectsService.getById(testProject.id, testUser.id);
      expect(project.assets.some((a) => a.name?.startsWith('matte_'))).toBe(false);
    });
  });

  // ============================================================================
  // COMMAND 38: VFX PRESET + RENDER WORKER SUPPORT
  // ============================================================================
  describe('COMMAND 38: VFX Preset + Render Worker Support', () => {
    it('1. Versioned VFX definitions contain ID, Version, Parameters, Renderer, Compatibility, Preview, and Cache Key', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/presets',
        headers: authHeaders,
      });

      expect(res.statusCode).toBe(200);
      const items = res.json().data;
      expect(items.length).toBeGreaterThan(0);

      const blur = items.find((p: any) => p.id === 'fx-gaussian-blur');
      expect(blur).toBeDefined();
      expect(blur.version).toBe(1);
      expect(blur.parameters).toBeInstanceOf(Array);
      expect(blur.renderer).toBe('canvas_2d');
      expect(blur.supportedPlatforms).toBeInstanceOf(Array);
      expect(blur.preview).toBeDefined();
      expect(blur.cacheKey).toBeDefined();
    });

    it('2. Worker compiles parameterized effects using whitelisted templates with cache key calculation', async () => {
      const compileRes = await app.inject({
        method: 'POST',
        url: '/api/v1/presets/compile',
        headers: authHeaders,
        payload: {
          id: 'fx-gaussian-blur',
          version: 1,
          parameters: { radius: 25 },
        },
      });

      expect(compileRes.statusCode).toBe(200);
      const data = compileRes.json().data;
      expect(data.compiledFilter).toBe('gblur=sigma=25');
      expect(data.cacheKey).toBeDefined();
      expect(data.preset.id).toBe('fx-gaussian-blur');
    });

    it('3. Security Invariant: Never accept arbitrary executable code or raw filter commands from client', async () => {
      // Attempt arbitrary command injection in parameter
      const maliciousRes = await app.inject({
        method: 'POST',
        url: '/api/v1/presets/compile',
        headers: authHeaders,
        payload: {
          id: 'fx-gaussian-blur',
          parameters: {
            radius: '10; rm -rf / ; system("evil")',
          },
        },
      });

      expect(maliciousRes.statusCode).toBe(400);
      expect(maliciousRes.json().error?.code || maliciousRes.json().code).toBe('VALIDATION_ERROR');
      expect(maliciousRes.json().error.message).toContain('Arbitrary executable code or filter injection is prohibited');

      // Attempt unwhitelisted parameter
      const unknownParamRes = await app.inject({
        method: 'POST',
        url: '/api/v1/presets/compile',
        headers: authHeaders,
        payload: {
          id: 'fx-gaussian-blur',
          parameters: {
            arbitraryCodeInjection: 'true',
          },
        },
      });

      expect(unknownParamRes.statusCode).toBe(400);
      expect(unknownParamRes.json().error.message).toContain('Unrecognized parameter');
    });
  });

  // ============================================================================
  // COMMAND 39: LUT + COLOR PRESET SERVICE
  // ============================================================================
  describe('COMMAND 39: LUT + Color Preset Service', () => {
    it('1. Uploads .cube 3D LUT, validates syntax, extracts metadata, stores, versions, and publishes', async () => {
      const sampleCubeContent = `
TITLE "Golden Hour Blockbuster"
LUT_3D_SIZE 2
DOMAIN_MIN 0.0 0.0 0.0
DOMAIN_MAX 1.0 1.0 1.0
0.0 0.0 0.0
0.1 0.0 0.0
0.0 0.2 0.0
0.1 0.2 0.0
0.0 0.0 0.3
0.1 0.0 0.3
0.0 0.2 0.3
0.1 0.2 0.3
`.trim();

      const uploadRes = await app.inject({
        method: 'POST',
        url: '/api/v1/presets/lut/upload',
        headers: authHeaders,
        payload: {
          name: 'Golden Hour Blockbuster',
          filename: 'golden_hour.cube',
          buffer: sampleCubeContent,
          category: 'cinematic',
          isPremium: false,
        },
      });

      expect(uploadRes.statusCode).toBe(201);
      const data = uploadRes.json().data;
      expect(data.id).toContain('lut-golden-hour');
      expect(data.version).toBe(1);
      expect(data.type).toBe('lut');
      expect(data.preview.url).toBeDefined();
      expect(data.cacheKey).toBeDefined();

      // Retrieve via Flutter color presets endpoint
      const listColorRes = await app.inject({
        method: 'GET',
        url: '/api/v1/presets/color',
        headers: authHeaders,
      });

      expect(listColorRes.statusCode).toBe(200);
      const colorPresets = listColorRes.json().data;
      expect(colorPresets.some((p: any) => p.name === 'Golden Hour Blockbuster')).toBe(true);
    });

    it('2. Rejects invalid LUT missing required LUT_3D_SIZE or LUT_1D_SIZE header', async () => {
      const invalidCube = `
TITLE "Corrupt File"
0.0 0.0 0.0
0.5 0.5 0.5
`.trim();

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/presets/lut/upload',
        headers: authHeaders,
        payload: {
          name: 'Corrupt LUT',
          buffer: invalidCube,
        },
      });

      expect(res.statusCode).toBe(400);
      expect(res.json().error?.code || res.json().code).toBe('VALIDATION_ERROR');
      expect(res.json().error.message).toContain('Missing required LUT_3D_SIZE');
    });
  });

  // ============================================================================
  // COMMAND 40: AUDIO ANALYSIS + PROCESSING WORKERS
  // ============================================================================
  describe('COMMAND 40: Audio Analysis + Processing Workers', () => {
    it('1. Executes waveform, loudness, beat detection, silence detection, speech detection, noise analysis, normalization', async () => {
      audioAnalysisCache.clear();

      const capturedEvents: string[] = [];
      const subId = 'audio-sub-' + uuidv4();
      aiJobNotificationHub.subscribe({
        id: subId,
        userId: testUser.id,
        socket: {
          readyState: 1,
          send: (raw: string) => {
            try {
              const ev = JSON.parse(raw);
              capturedEvents.push(ev.event + (ev.currentStep ? `:${ev.currentStep}` : ''));
            } catch {}
          },
        } as any,
      });

      const audioJobTypes = [
        'audio_waveform',
        'audio_loudness',
        'audio_beat_detection',
        'audio_silence_detection',
        'audio_speech_detection',
        'audio_noise_analysis',
        'audio_normalization',
      ];

      for (const jType of audioJobTypes) {
        const { job } = await aiJobService.createJob(testUser.id, {
          type: jType as any,
          input: {
            mediaAssetId: testMediaAsset.id,
            parameters: { sampleRate: 48000 },
          },
        });

        await aiJobWorker.processJob({
          id: `q_${jType}`,
          data: {
            jobId: job.id,
            userId: testUser.id,
            type: jType,
            input: {
              mediaAssetId: testMediaAsset.id,
              parameters: { sampleRate: 48000 },
            },
          },
        } as any);

        const completed = await aiJobService.getJob(job.id, testUser.id);
        expect(completed.status).toBe('COMPLETED');
        const output = completed.output as any;
        expect(output.cacheKey).toBeDefined();

        if (jType === 'audio_waveform') {
          expect(output.peaks).toBeInstanceOf(Array);
          expect(output.peaks.length).toBe(100);
        } else if (jType === 'audio_loudness') {
          expect(output.integratedLufs).toBeDefined();
          expect(output.truePeakDb).toBeDefined();
        } else if (jType === 'audio_beat_detection') {
          expect(output.tempoBpm).toBe(124.0);
          expect(output.beatTimestamps).toBeInstanceOf(Array);
          expect(output.markers).toBeInstanceOf(Array);
        } else if (jType === 'audio_silence_detection') {
          expect(output.silences).toBeInstanceOf(Array);
          expect(output.recommendedCuts).toBeInstanceOf(Array);
        } else if (jType === 'audio_speech_detection') {
          expect(output.hasVoice).toBe(true);
          expect(output.voiceIntervals).toBeInstanceOf(Array);
        } else if (jType === 'audio_noise_analysis') {
          expect(output.snrDb).toBeDefined();
          expect(output.noiseFloorDb).toBeDefined();
        } else if (jType === 'audio_normalization') {
          expect(output.targetLufs).toBe(-14.0);
          expect(output.outputTruePeakDb).toBe(-1.0);
        }
      }

      aiJobNotificationHub.unsubscribe(subId);

      // Verify realtime events were captured
      expect(capturedEvents.some((e) => e.includes('JOB_PROGRESS'))).toBe(true);

      // 2. Second request for audio_loudness retrieves cached analysis without reprocessing
      const { job: cachedLoudnessJob } = await aiJobService.createJob(testUser.id, {
        type: 'audio_loudness',
        input: {
          mediaAssetId: testMediaAsset.id,
          parameters: { sampleRate: 48000 },
        },
      });

      await aiJobWorker.processJob({
        id: 'q_loudness_cached',
        data: {
          jobId: cachedLoudnessJob.id,
          userId: testUser.id,
          type: 'audio_loudness',
          input: {
            mediaAssetId: testMediaAsset.id,
            parameters: { sampleRate: 48000 },
          },
        },
      } as any);

      const cachedResult = await aiJobService.getJob(cachedLoudnessJob.id, testUser.id);
      expect(cachedResult.status).toBe('COMPLETED');
      expect((cachedResult.output as any).cached).toBe(true);
      expect((cachedResult.output as any).integratedLufs).toBe(-14.2);
    });
  });
});

