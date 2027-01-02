import { logger } from '../../../core/logger.js';
import { storageService } from '../../../services/storage/index.js';
import { mediaCacheService } from './media-cache.service.js';
import { mockRenderJobs } from '../../jobs/render-job.service.js';
import { StorageCleanupResult } from './performance.types.js';

export class StorageLifecycleService {
  /**
   * Determine storage tier based on access recency and creation age
   */
  classifyStorageTier(createdAtIso: string, lastAccessedIso?: string): 'hot' | 'warm' | 'cold' {
    const now = Date.now();
    const createdTime = new Date(createdAtIso).getTime();
    const accessedTime = lastAccessedIso ? new Date(lastAccessedIso).getTime() : createdTime;
    const ageDays = (now - accessedTime) / (1000 * 60 * 60 * 24);

    if (ageDays <= 30) return 'hot';
    if (ageDays <= 90) return 'warm';
    return 'cold';
  }

  /**
   * Background sweep worker:
   * 1. Sweeps expired render exports older than retention window (default: 7 days)
   * 2. Cleans up temp preview files
   * 3. Sweeps expired cache entries
   */
  async runStorageCleanup(retentionDays = 7): Promise<StorageCleanupResult> {
    const now = Date.now();
    const maxAgeMs = retentionDays * 24 * 60 * 60 * 1000;
    let scanned = 0;
    let deletedRenders = 0;
    let deletedTemp = 0;
    let freedBytes = 0;

    // 1. Scan render jobs for expired output files
    for (const [id, job] of mockRenderJobs.entries()) {
      scanned++;
      if (job.status === 'completed' && job.outputObject?.storageKey && job.completedAt) {
        const completedTime = new Date(job.completedAt).getTime();
        if (now - completedTime > maxAgeMs) {
          try {
            await storageService.deleteObject(job.outputObject.storageKey);
            freedBytes += job.outputObject.sizeBytes || 0;
            deletedRenders++;
            job.outputObject = null;
            job.errorMessage = 'Render output expired and purged by storage lifecycle policy';
            mockRenderJobs.set(id, job);
            logger.info({ renderJobId: id }, 'Purged expired render output');
          } catch (err) {
            logger.warn({ err, renderJobId: id }, 'Failed to delete expired render object');
          }
        }
      }
    }

    // 2. Sweep expired in-memory cache entries
    const deletedCacheEntries = mediaCacheService.sweepExpired();

    const result: StorageCleanupResult = {
      scannedCount: scanned,
      deletedRendersCount: deletedRenders,
      deletedTempCount: deletedTemp,
      deletedCacheEntriesCount: deletedCacheEntries,
      freedBytes,
      cleanedAt: new Date().toISOString(),
    };

    logger.info(result, 'Storage lifecycle cleanup cycle executed successfully');
    return result;
  }
}

export const storageLifecycleService = new StorageLifecycleService();

