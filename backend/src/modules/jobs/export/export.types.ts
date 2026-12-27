import { RenderFormat, RenderVideoCodec, RenderAudioCodec, RenderPreset, RenderJob } from '../render-job.types.js';

export interface ExportPresetDefinition {
  id: string;
  name: string;
  description: string;
  category: 'social' | 'broadcast' | 'web' | 'audio' | 'custom';
  format: RenderFormat;
  resolutionWidth: number;
  resolutionHeight: number;
  aspectRatio: string;
  framerate: number;
  videoCodec?: RenderVideoCodec;
  audioCodec?: RenderAudioCodec;
  bitrateKbps?: number;
  audioBitrateKbps?: number;
  crf?: number;
  preset?: RenderPreset;
  isBuiltIn: boolean;
  userId?: string;
  platformSpec?: {
    platform: 'youtube' | 'tiktok' | 'instagram' | 'cinema' | 'broadcast' | 'podcast';
    maxSizeBytes?: number;
    recommendedDurationSeconds?: number;
    safeZoneMargins?: { top: number; bottom: number; left: number; right: number };
  };
}

export interface BatchRenderJob {
  id: string;
  userId: string;
  title: string;
  totalJobs: number;
  completedJobs: number;
  failedJobs: number;
  status: 'queued' | 'running' | 'completed' | 'partial_failure' | 'failed' | 'cancelled';
  overallProgress: number;
  jobIds: string[];
  jobs: RenderJob[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateBatchRenderItem {
  projectId: string;
  presetId?: string;
  title?: string;
  settings?: {
    format?: RenderFormat;
    resolutionWidth?: number;
    resolutionHeight?: number;
    framerate?: number;
    videoCodec?: RenderVideoCodec;
    audioCodec?: RenderAudioCodec;
    bitrateKbps?: number;
  };
}

export interface CreateBatchRenderInput {
  title?: string;
  items: CreateBatchRenderItem[];
}

export interface DownloadHistoryRecord {
  id: string;
  userId: string;
  renderJobId: string;
  projectTitle: string;
  downloadedAt: string;
  fileSizeBytes: number;
  format: string;
  clientIp: string;
  userAgent?: string;
}

export interface ProjectArchiveBundle {
  archiveId: string;
  projectId: string;
  projectTitle: string;
  projectVersion: number;
  archiveKey: string;
  downloadUrl: string;
  fileSizeBytes: number;
  manifest: {
    projectSnapshot: any;
    referencedAssetIds: string[];
    assetCount: number;
    exportedAt: string;
    checksumSha256: string;
  };
  createdAt: string;
  expiresAt: string;
}

