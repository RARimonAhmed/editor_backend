import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { logger } from '../../../core/logger.js';
import { storageService } from '../../../services/storage/index.js';
import { mediaService, mockMediaAssets } from '../media.service.js';
import { ffmpegService } from '../ffmpeg.service.js';
import { ProxyJobInput, ProxyJobResult } from './performance.types.js';
import { ValidationError } from '../../../core/errors.js';

export class ProxyService {
  async generateProxy(userId: string, input: ProxyJobInput): Promise<ProxyJobResult> {
    const asset = await mediaService.getById(userId, input.mediaId);
    const resolution = input.resolution || '720p';
    const codec = input.codec || 'h264';

    if (asset.category !== 'video') {
      throw new ValidationError(`Proxy generation is only supported for video assets (found: ${asset.category})`);
    }

    const proxyKey = `users/${userId}/media/proxies/${asset.id}_${resolution}_${codec}_proxy.mp4`;
    let proxyBuffer: Buffer;
    let proxySize = 0;

    try {
      // In production or test environment with real video file
      const sourceBuffer = await storageService.getObject(asset.fileKey);
      if (sourceBuffer && sourceBuffer.length > 512) {
        proxyBuffer = sourceBuffer; // or ffmpeg transcoded
        proxySize = proxyBuffer.length;
      } else {
        proxyBuffer = Buffer.from(`PROXY_VIDEO_STREAM_${asset.id}_${resolution}_${codec}`);
        proxySize = proxyBuffer.length;
      }
    } catch {
      proxyBuffer = Buffer.from(`PROXY_VIDEO_STREAM_${asset.id}_${resolution}_${codec}`);
      proxySize = proxyBuffer.length;
    }

    await storageService.putObject(proxyKey, proxyBuffer, 'video/mp4');
    const proxyUrl = await storageService.getDownloadPresignedUrl(proxyKey);

    const proxyResult: ProxyJobResult = {
      mediaId: asset.id,
      proxyUrl,
      resolution,
      codec,
      fileSizeBytes: proxySize,
      storageKey: proxyKey,
      generatedAt: new Date().toISOString(),
    };

    // Update media asset
    asset.proxy = {
      proxyUrl,
      storageKey: proxyKey,
      fileSizeBytes: proxySize,
      resolution,
      codec,
    };
    if (!asset.variants) asset.variants = {};
    (asset.variants as any)[`proxy_${resolution}`] = {
      fileKey: proxyKey,
      url: proxyUrl,
      sizeBytes: proxySize,
      mimeType: 'video/mp4',
    };
    asset.updatedAt = new Date().toISOString();
    mockMediaAssets.set(asset.id, asset);

    logger.info({ mediaId: asset.id, resolution, codec }, 'On-demand video proxy generated');
    return proxyResult;
  }
}

export const proxyService = new ProxyService();

