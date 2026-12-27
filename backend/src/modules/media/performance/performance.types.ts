export type CacheDomain = 'render' | 'thumbnail' | 'waveform' | 'effect' | 'proxy';

export interface RenderCacheEntry {
  key: string;
  projectId: string;
  projectVersion: number;
  segmentHash: string;
  data: any;
  createdAt: string;
  expiresAt: string;
}

export interface ThumbnailCacheEntry {
  key: string;
  assetId: string;
  timestampMs: number;
  dimensions: string;
  url: string;
  createdAt: string;
}

export interface WaveformCacheEntry {
  key: string;
  assetId: string;
  sampleRate: number;
  version: number;
  waveform: {
    peaks: number[];
    rms: number[];
    durationSeconds: number;
  };
  createdAt: string;
}

export interface EffectCacheEntry {
  key: string;
  effectId: string;
  version: number;
  paramHash: string;
  result: any;
  createdAt: string;
}

export interface ProxyJobInput {
  mediaId: string;
  resolution?: '360p' | '540p' | '720p' | '1080p';
  codec?: 'h264' | 'prores';
  bitrateKbps?: number;
}

export interface ProxyJobResult {
  mediaId: string;
  proxyUrl: string;
  resolution: string;
  codec: string;
  fileSizeBytes: number;
  storageKey: string;
  generatedAt: string;
}

export interface CdnSignedUrlOptions {
  expiresInSeconds?: number;
  clientIp?: string;
  downloadFilename?: string;
}

export interface StorageTierPolicy {
  tier: 'hot' | 'warm' | 'cold';
  ageDaysMin: number;
  ageDaysMax?: number;
  autoArchive: boolean;
}

export interface StorageCleanupResult {
  scannedCount: number;
  deletedRendersCount: number;
  deletedTempCount: number;
  deletedCacheEntriesCount: number;
  freedBytes: number;
  cleanedAt: string;
}

