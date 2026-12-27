import crypto from 'crypto';
import { logger } from '../../../core/logger.js';
import {
  RenderCacheEntry,
  ThumbnailCacheEntry,
  WaveformCacheEntry,
  EffectCacheEntry,
} from './performance.types.js';

export class MediaCacheService {
  private renderCache = new Map<string, RenderCacheEntry>();
  private thumbnailCache = new Map<string, ThumbnailCacheEntry>();
  private waveformCache = new Map<string, WaveformCacheEntry>();
  private effectCache = new Map<string, EffectCacheEntry>();

  // ============================================================================
  // RENDER CACHE (VERSION-AWARE SEGMENTS)
  // ============================================================================
  buildRenderKey(projectId: string, projectVersion: number, segmentHash: string): string {
    return `rc:${projectId}:v${projectVersion}:${segmentHash}`;
  }

  getRenderCache(projectId: string, projectVersion: number, segmentHash: string): RenderCacheEntry | null {
    const key = this.buildRenderKey(projectId, projectVersion, segmentHash);
    const entry = this.renderCache.get(key);
    if (!entry) return null;
    if (new Date(entry.expiresAt).getTime() < Date.now()) {
      this.renderCache.delete(key);
      return null;
    }
    return entry;
  }

  setRenderCache(
    projectId: string,
    projectVersion: number,
    segmentHash: string,
    data: any,
    ttlSeconds = 86400
  ): RenderCacheEntry {
    const key = this.buildRenderKey(projectId, projectVersion, segmentHash);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000).toISOString();
    const entry: RenderCacheEntry = {
      key,
      projectId,
      projectVersion,
      segmentHash,
      data,
      createdAt: now.toISOString(),
      expiresAt,
    };
    this.renderCache.set(key, entry);
    logger.debug({ key, projectId, projectVersion }, 'Stored intermediate render cache entry');
    return entry;
  }

  /**
   * Invalidates all cached render chunks for a project when project changes or version bumps
   */
  invalidateProjectCache(projectId: string): number {
    let purged = 0;
    const prefix = `rc:${projectId}:`;
    for (const key of this.renderCache.keys()) {
      if (key.startsWith(prefix)) {
        this.renderCache.delete(key);
        purged++;
      }
    }
    logger.info({ projectId, purged }, 'Invalidated stale project render cache entries');
    return purged;
  }

  // ============================================================================
  // THUMBNAIL CACHE
  // ============================================================================
  buildThumbnailKey(assetId: string, timestampMs: number, dimensions = '160x90'): string {
    return `tc:${assetId}:${timestampMs}:${dimensions}`;
  }

  getThumbnail(assetId: string, timestampMs: number, dimensions = '160x90'): ThumbnailCacheEntry | null {
    const key = this.buildThumbnailKey(assetId, timestampMs, dimensions);
    return this.thumbnailCache.get(key) || null;
  }

  setThumbnail(assetId: string, timestampMs: number, dimensions: string, url: string): ThumbnailCacheEntry {
    const key = this.buildThumbnailKey(assetId, timestampMs, dimensions);
    const entry: ThumbnailCacheEntry = {
      key,
      assetId,
      timestampMs,
      dimensions,
      url,
      createdAt: new Date().toISOString(),
    };
    this.thumbnailCache.set(key, entry);
    return entry;
  }

  // ============================================================================
  // WAVEFORM CACHE
  // ============================================================================
  buildWaveformKey(assetId: string, sampleRate: number, version = 1): string {
    return `wc:${assetId}:${sampleRate}:v${version}`;
  }

  getWaveform(assetId: string, sampleRate: number, version = 1): WaveformCacheEntry | null {
    const key = this.buildWaveformKey(assetId, sampleRate, version);
    return this.waveformCache.get(key) || null;
  }

  setWaveform(
    assetId: string,
    sampleRate: number,
    version: number,
    waveform: { peaks: number[]; rms: number[]; durationSeconds: number }
  ): WaveformCacheEntry {
    const key = this.buildWaveformKey(assetId, sampleRate, version);
    const entry: WaveformCacheEntry = {
      key,
      assetId,
      sampleRate,
      version,
      waveform,
      createdAt: new Date().toISOString(),
    };
    this.waveformCache.set(key, entry);
    return entry;
  }

  // ============================================================================
  // EFFECT CACHE
  // ============================================================================
  buildEffectKey(effectId: string, version: number, paramHash: string): string {
    return `ec:${effectId}:v${version}:${paramHash}`;
  }

  getEffect(effectId: string, version: number, paramHash: string): EffectCacheEntry | null {
    const key = this.buildEffectKey(effectId, version, paramHash);
    return this.effectCache.get(key) || null;
  }

  setEffect(effectId: string, version: number, paramHash: string, result: any): EffectCacheEntry {
    const key = this.buildEffectKey(effectId, version, paramHash);
    const entry: EffectCacheEntry = {
      key,
      effectId,
      version,
      paramHash,
      result,
      createdAt: new Date().toISOString(),
    };
    this.effectCache.set(key, entry);
    return entry;
  }

  // ============================================================================
  // STATS & SWEEP
  // ============================================================================
  getStats() {
    return {
      renderEntries: this.renderCache.size,
      thumbnailEntries: this.thumbnailCache.size,
      waveformEntries: this.waveformCache.size,
      effectEntries: this.effectCache.size,
      totalEntries:
        this.renderCache.size +
        this.thumbnailCache.size +
        this.waveformCache.size +
        this.effectCache.size,
    };
  }

  sweepExpired(): number {
    const now = Date.now();
    let expired = 0;
    for (const [key, entry] of this.renderCache.entries()) {
      if (new Date(entry.expiresAt).getTime() < now) {
        this.renderCache.delete(key);
        expired++;
      }
    }
    return expired;
  }
}

export const mediaCacheService = new MediaCacheService();

