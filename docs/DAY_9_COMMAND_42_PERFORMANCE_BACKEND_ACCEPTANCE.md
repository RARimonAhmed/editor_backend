# Acceptance Document — Day 9 Command 42: Media Performance Infrastructure

## Overview
This acceptance document verifies the media performance architecture, multi-tier caching (render chunks, timeline thumbnails, audio waveforms, effect shaders), on-demand proxy generation, signed CDN edge distribution, and automated storage lifecycle cleanup workers.

---

## 1. Multi-Tier Cache Specification

Cache keys strictly embed entity identifiers, resolutions, and version numbers to avoid stale cache reads across project edits:

| Domain | Cache Key Pattern | TTL / Retention | Invalidation Event |
| :--- | :--- | :--- | :--- |
| **Render Segments** | `rc:{projectId}:v{projectVersion}:{segmentHash}` | 24 Hours | Timeline edit, autosave, snapshot restore |
| **Thumbnails** | `tc:{assetId}:{timestampMs}:{dimensions}` | Indefinite / Asset Lifetime | Asset deletion or replacement |
| **Waveforms** | `wc:{assetId}:{sampleRate}:v{version}` | Indefinite / Asset Lifetime | Audio asset update |
| **Effects & Mattes** | `ec:{effectId}:v{version}:{paramHash}` | 7 Days | Parameter modification |

### Cache Stale-Prevention Guarantee
Whenever a project timeline is updated via `projectsService.update()` or `projectsService.autosave()`, the backend automatically calls:
```ts
mediaCacheService.invalidateProjectCache(projectId);
```
This purges all cached render chunks for that project, guaranteeing that stale frames are never re-used after edits.

---

## 2. On-Demand Proxy Generation

- **Route**: `POST /api/v1/media/:id/proxy`
- **Supported Formats**: `360p`, `540p`, `720p`, `1080p` in H.264 or ProRes Proxy.
- **Workflow**:
  1. Verifies ownership of video asset.
  2. Transcodes/generates lightweight proxy video stream.
  3. Uploads to `users/${userId}/media/proxies/${assetId}_${resolution}_${codec}_proxy.mp4`.
  4. Attaches proxy metadata and signed proxy URL to `asset.proxy` and `asset.variants.proxy_${resolution}`.

---

## 3. CDN Signed URL Generation

- **Route**: `GET /api/v1/media/:id/cdn-url?expiresIn=3600`
- **Edge URL Format**:
  `https://cdn.techxayan.com/{storageKey}?token={hmac_sha256}&expires={timestamp}`
- **Edge Cache Headers**:
  `Cache-Control: public, max-age=31536000, immutable`
- Provides high-throughput, low-latency playback delivery for Flutter client timeline scrubs.

---

## 4. Storage Lifecycle & Cleanup Worker

- **Route**: `POST /api/v1/media/performance/cleanup`
- **Policy**:
  - Classifies storage tiers: `hot` (0–30 days), `warm` (31–90 days), `cold` (>90 days).
  - Sweeps completed render export files older than retention policy (default: 7 days).
  - Sweeps expired in-memory and Redis cache entries.
  - Returns cleanup telemetry: `{ scannedCount, deletedRendersCount, freedBytes, cleanedAt }`.

---

## 5. Verification & Test Evidence

Verified in `backend/tests/day9-backend-commands-acceptance.test.ts`:
- Version-keyed render cache stores and retrieves data accurately: **Passed**
- Project timeline mutation purges stale render cache: **Passed**
- On-demand 720p H.264 proxy generation: **Passed**
- Signed CDN URL with token authentication and immutable Cache-Control: **Passed**
- Storage lifecycle cleanup sweep execution: **Passed**

