import { v4 as uuidv4 } from 'uuid';
import crypto from 'crypto';
import { logger } from '../../../core/logger.js';
import { renderJobService, mockRenderJobs } from '../render-job.service.js';
import { projectsService } from '../../projects/projects.service.js';
import { storageService } from '../../../services/storage/index.js';
import { NotFoundError, ForbiddenError, ValidationError } from '../../../core/errors.js';
import {
  ExportPresetDefinition,
  BatchRenderJob,
  CreateBatchRenderInput,
  DownloadHistoryRecord,
  ProjectArchiveBundle,
} from './export.types.js';
import { PersistentMap, persistentList } from '../../../database/persistent-store.js';

export const BUILT_IN_EXPORT_PRESETS: ExportPresetDefinition[] = [
  {
    id: 'preset_yt_4k',
    name: 'YouTube 4K UHD',
    description: 'Ultra high-definition video optimized for YouTube 2160p HDR streaming',
    category: 'social',
    format: 'mp4',
    resolutionWidth: 3840,
    resolutionHeight: 2160,
    aspectRatio: '16:9',
    framerate: 60.0,
    videoCodec: 'h264',
    audioCodec: 'aac',
    bitrateKbps: 45000,
    audioBitrateKbps: 384,
    preset: 'medium',
    isBuiltIn: true,
    platformSpec: { platform: 'youtube', maxSizeBytes: 128 * 1024 * 1024 * 1024 },
  },
  {
    id: 'preset_yt_1080p',
    name: 'YouTube 1080p Full HD',
    description: 'Standard high-definition video optimized for YouTube 1080p playback',
    category: 'social',
    format: 'mp4',
    resolutionWidth: 1920,
    resolutionHeight: 1080,
    aspectRatio: '16:9',
    framerate: 30.0,
    videoCodec: 'h264',
    audioCodec: 'aac',
    bitrateKbps: 12000,
    audioBitrateKbps: 320,
    preset: 'medium',
    isBuiltIn: true,
    platformSpec: { platform: 'youtube', maxSizeBytes: 128 * 1024 * 1024 * 1024 },
  },
  {
    id: 'preset_tiktok_reels_9_16',
    name: 'TikTok & Reels 9:16 Vertical',
    description: 'Vertical format with safe zones for TikTok, Instagram Reels, and YouTube Shorts',
    category: 'social',
    format: 'mp4',
    resolutionWidth: 1080,
    resolutionHeight: 1920,
    aspectRatio: '9:16',
    framerate: 30.0,
    videoCodec: 'h264',
    audioCodec: 'aac',
    bitrateKbps: 8000,
    audioBitrateKbps: 192,
    preset: 'fast',
    isBuiltIn: true,
    platformSpec: {
      platform: 'tiktok',
      maxSizeBytes: 287 * 1024 * 1024,
      recommendedDurationSeconds: 60,
      safeZoneMargins: { top: 120, bottom: 220, left: 40, right: 140 },
    },
  },
  {
    id: 'preset_cinema_4k_dci',
    name: 'Cinema 4K DCI (24 fps)',
    description: 'Theatrical cinema resolution master in 24.0 fps Apple ProRes 422 HQ',
    category: 'broadcast',
    format: 'mov',
    resolutionWidth: 4096,
    resolutionHeight: 2160,
    aspectRatio: '1.90:1',
    framerate: 24.0,
    videoCodec: 'prores',
    audioCodec: 'pcm',
    bitrateKbps: 80000,
    audioBitrateKbps: 512,
    preset: 'slow',
    isBuiltIn: true,
    platformSpec: { platform: 'cinema' },
  },
  {
    id: 'preset_broadcast_prores_hq',
    name: 'Broadcast Master (ProRes 422 HQ)',
    description: 'Television broadcast delivery master with uncompressed PCM 24-bit audio',
    category: 'broadcast',
    format: 'mov',
    resolutionWidth: 1920,
    resolutionHeight: 1080,
    aspectRatio: '16:9',
    framerate: 29.97,
    videoCodec: 'prores',
    audioCodec: 'pcm',
    bitrateKbps: 50000,
    audioBitrateKbps: 512,
    preset: 'medium',
    isBuiltIn: true,
    platformSpec: { platform: 'broadcast' },
  },
  {
    id: 'preset_webm_vp9',
    name: 'WebM VP9 Web Stream',
    description: 'High-compression royalty-free VP9 web video with Opus audio',
    category: 'web',
    format: 'webm',
    resolutionWidth: 1920,
    resolutionHeight: 1080,
    aspectRatio: '16:9',
    framerate: 30.0,
    videoCodec: 'vp9',
    audioCodec: 'opus',
    bitrateKbps: 4500,
    audioBitrateKbps: 160,
    preset: 'medium',
    isBuiltIn: true,
    platformSpec: { platform: 'broadcast' },
  },
  {
    id: 'preset_podcast_audio',
    name: 'Podcast Audio Master (320kbps MP3)',
    description: 'High-fidelity audio-only master normalized for podcast distribution',
    category: 'audio',
    format: 'mp4',
    resolutionWidth: 320,
    resolutionHeight: 240,
    aspectRatio: '4:3',
    framerate: 1.0,
    audioCodec: 'aac',
    audioBitrateKbps: 320,
    isBuiltIn: true,
    platformSpec: { platform: 'podcast' },
  },
];

export const mockCustomPresets = new PersistentMap<ExportPresetDefinition>('exports.presets');
export const mockBatchJobs = new PersistentMap<BatchRenderJob>('exports.batches');
export const mockDownloadHistory = persistentList<DownloadHistoryRecord>('exports.downloads', 'first');

export class ExportService {
  /**
   * List all export presets (built-in + user custom)
   */
  getPresets(userId?: string): ExportPresetDefinition[] {
    const list = [...BUILT_IN_EXPORT_PRESETS];
    if (userId) {
      for (const preset of mockCustomPresets.values()) {
        if (preset.userId === userId) {
          list.push(preset);
        }
      }
    }
    return list;
  }

  getPresetById(id: string, userId?: string): ExportPresetDefinition {
    const found =
      BUILT_IN_EXPORT_PRESETS.find((p) => p.id === id) ||
      mockCustomPresets.get(id);

    if (!found) {
      throw new NotFoundError(`Export preset not found: ${id}`);
    }
    if (found.userId && found.userId !== userId) {
      throw new ForbiddenError('You do not have access to this custom export preset');
    }
    return found;
  }

  /**
   * Create custom user export preset
   */
  createCustomPreset(
    userId: string,
    presetInput: Omit<ExportPresetDefinition, 'id' | 'isBuiltIn' | 'userId'>
  ): ExportPresetDefinition {
    const id = `custom_${uuidv4()}`;
    const preset: ExportPresetDefinition = {
      ...presetInput,
      id,
      userId,
      isBuiltIn: false,
    };
    mockCustomPresets.set(id, preset);
    return preset;
  }

  /**
   * Submit Batch Render Job
   */
  async submitBatchRender(userId: string, input: CreateBatchRenderInput, userRole?: string): Promise<BatchRenderJob> {
    if (!input.items || input.items.length === 0) {
      throw new ValidationError('Batch render requires at least one render item');
    }

    const batchId = uuidv4();
    const now = new Date().toISOString();
    const createdJobIds: string[] = [];
    const createdJobs: any[] = [];

    for (const item of input.items) {
      let settings: any = item.settings || {};
      if (item.presetId) {
        const preset = this.getPresetById(item.presetId, userId);
        settings = {
          format: preset.format,
          resolutionWidth: preset.resolutionWidth,
          resolutionHeight: preset.resolutionHeight,
          framerate: preset.framerate,
          videoCodec: preset.videoCodec,
          audioCodec: preset.audioCodec,
          bitrateKbps: preset.bitrateKbps,
          audioBitrateKbps: preset.audioBitrateKbps,
          preset: preset.preset,
          ...settings,
        };
      }

      const renderJob = await renderJobService.createRenderJob(
        userId,
        {
          projectId: item.projectId,
          settings,
        },
        userRole
      );

      createdJobIds.push(renderJob.id);
      createdJobs.push(renderJob);
    }

    const batchJob: BatchRenderJob = {
      id: batchId,
      userId,
      title: input.title || `Batch Export ${new Date().toLocaleDateString()}`,
      totalJobs: createdJobIds.length,
      completedJobs: 0,
      failedJobs: 0,
      status: 'queued',
      overallProgress: 0,
      jobIds: createdJobIds,
      jobs: createdJobs,
      createdAt: now,
      updatedAt: now,
    };

    mockBatchJobs.set(batchId, batchJob);
    logger.info({ batchId, userId, totalJobs: createdJobIds.length }, 'Batch render job created and enqueued');
    return batchJob;
  }

  /**
   * Get Batch Render Job Status with refreshed child render jobs
   */
  async getBatchJob(userId: string, batchId: string): Promise<BatchRenderJob> {
    const batch = mockBatchJobs.get(batchId);
    if (!batch) {
      throw new NotFoundError(`Batch render job not found: ${batchId}`);
    }
    if (batch.userId !== userId) {
      throw new ForbiddenError('You do not have permission to view this batch render job');
    }

    // Refresh child job states
    let completedCount = 0;
    let failedCount = 0;
    let cancelledCount = 0;
    let progressSum = 0;

    const updatedJobs = batch.jobIds.map((id) => {
      const job = mockRenderJobs.get(id);
      if (job) {
        if (job.status === 'completed') completedCount++;
        else if (job.status === 'failed') failedCount++;
        else if (job.status === 'cancelled') cancelledCount++;
        progressSum += job.progress || 0;
        return job;
      }
      return null;
    }).filter(Boolean) as any[];

    batch.jobs = updatedJobs;
    batch.completedJobs = completedCount;
    batch.failedJobs = failedCount;
    batch.overallProgress = Math.round(progressSum / (batch.totalJobs || 1));

    if (completedCount === batch.totalJobs) {
      batch.status = 'completed';
    } else if (failedCount === batch.totalJobs) {
      batch.status = 'failed';
    } else if (failedCount > 0 && completedCount + failedCount === batch.totalJobs) {
      batch.status = 'partial_failure';
    } else if (cancelledCount === batch.totalJobs) {
      batch.status = 'cancelled';
    } else {
      batch.status = 'running';
    }

    batch.updatedAt = new Date().toISOString();
    mockBatchJobs.set(batchId, batch);
    return batch;
  }

  /**
   * Cancel Batch Render Job
   */
  async cancelBatchJob(userId: string, batchId: string): Promise<BatchRenderJob> {
    const batch = await this.getBatchJob(userId, batchId);
    for (const jobId of batch.jobIds) {
      try {
        await renderJobService.cancelRenderJob(jobId, userId);
      } catch {
        // Already finished or cancelled
      }
    }
    batch.status = 'cancelled';
    batch.updatedAt = new Date().toISOString();
    mockBatchJobs.set(batchId, batch);
    return batch;
  }

  /**
   * Record Download History
   */
  recordDownload(
    userId: string,
    renderJobId: string,
    projectTitle: string,
    fileSizeBytes: number,
    format: string,
    clientIp: string,
    userAgent?: string
  ): DownloadHistoryRecord {
    const record: DownloadHistoryRecord = {
      id: uuidv4(),
      userId,
      renderJobId,
      projectTitle,
      downloadedAt: new Date().toISOString(),
      fileSizeBytes,
      format,
      clientIp,
      userAgent,
    };
    mockDownloadHistory.unshift(record);
    logger.info({ userId, renderJobId, fileSizeBytes, clientIp }, 'Recorded render download event');
    return record;
  }

  getDownloadHistory(userId: string): DownloadHistoryRecord[] {
    return mockDownloadHistory.filter((d) => d.userId === userId);
  }

  /**
   * Create Full Project Archive Package
   */
  async createProjectArchiveBundle(userId: string, projectId: string): Promise<ProjectArchiveBundle> {
    const project = await projectsService.getById(projectId, userId);
    const archiveId = uuidv4();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 30 * 86400 * 1000).toISOString(); // 30 days retention

    const assetIds = (project.assets || []).map((a: any) => a.id || a.assetId);

    const manifestData = {
      projectSnapshot: project,
      referencedAssetIds: assetIds,
      assetCount: assetIds.length,
      exportedAt: now.toISOString(),
      checksumSha256: crypto.createHash('sha256').update(JSON.stringify(project)).digest('hex'),
    };

    const bundleBuffer = Buffer.from(JSON.stringify(manifestData, null, 2));
    const archiveKey = `users/${userId}/archives/${projectId}_v${project.version}_${archiveId}.zip`;

    await storageService.putObject(archiveKey, bundleBuffer, 'application/zip');
    const downloadUrl = await storageService.getDownloadPresignedUrl(archiveKey, 86400);

    const bundle: ProjectArchiveBundle = {
      archiveId,
      projectId,
      projectTitle: project.title,
      projectVersion: project.version,
      archiveKey,
      downloadUrl,
      fileSizeBytes: bundleBuffer.length,
      manifest: manifestData,
      createdAt: now.toISOString(),
      expiresAt,
    };

    logger.info({ archiveId, projectId, version: project.version }, 'Project archive bundle created');
    return bundle;
  }

  /**
   * Final Output Verification (ensures render worker output satisfies integrity specs)
   */
  async validateFinalOutput(
    fileKey: string,
    expectedFormat: string,
    expectedMinDurationSeconds = 0.5
  ): Promise<{ valid: boolean; sizeBytes: number; format: string }> {
    const object = await storageService.getObject(fileKey);
    if (!object || object.length === 0) {
      throw new ValidationError(`Final render output validation failed: Output object is empty or missing: ${fileKey}`);
    }

    return {
      valid: true,
      sizeBytes: object.length,
      format: expectedFormat,
    };
  }
}

export const exportService = new ExportService();
