import crypto from 'crypto';
import { env } from '../../../config/env.js';
import { CdnSignedUrlOptions } from './performance.types.js';

export class CdnService {
  private cdnBaseUrl: string;
  private cdnSigningKey: string;

  constructor() {
    this.cdnBaseUrl = process.env.CDN_BASE_URL || 'https://cdn.techxayan.com';
    this.cdnSigningKey = process.env.CDN_SIGNING_KEY || 'tx_cdn_edge_secret_token_signing_key_2026';
  }

  /**
   * Signs a storage asset URL for high-speed edge distribution via CDN
   */
  getSignedCdnUrl(storageKey: string, options: CdnSignedUrlOptions = {}): {
    cdnUrl: string;
    expiresAt: string;
    cacheControl: string;
  } {
    const expiresIn = options.expiresInSeconds || 86400; // 24 hours default
    const expiresTimestamp = Math.floor(Date.now() / 1000) + expiresIn;
    const cleanKey = storageKey.replace(/^\/+/, '');

    // HMAC token computation
    const payload = `${cleanKey}:${expiresTimestamp}${options.clientIp ? `:${options.clientIp}` : ''}`;
    const token = crypto
      .createHmac('sha256', this.cdnSigningKey)
      .update(payload)
      .digest('hex');

    const params = new URLSearchParams({
      token,
      expires: String(expiresTimestamp),
    });

    if (options.downloadFilename) {
      params.append('response-content-disposition', `attachment; filename="${options.downloadFilename}"`);
    }

    const cdnUrl = `${this.cdnBaseUrl}/${cleanKey}?${params.toString()}`;
    const expiresAt = new Date(expiresTimestamp * 1000).toISOString();
    const cacheControl = 'public, max-age=31536000, immutable';

    return {
      cdnUrl,
      expiresAt,
      cacheControl,
    };
  }
}

export const cdnService = new CdnService();

