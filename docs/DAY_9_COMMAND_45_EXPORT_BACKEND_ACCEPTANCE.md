# Acceptance Document — Day 9 Command 45: Professional Export + Batch Render Platform

## Overview
This acceptance document verifies the professional export and batch render infrastructure, built-in broadcast/social export presets, user-defined custom export presets, atomic batch render queueing and aggregate tracking, complete project archive packages, export output lifecycle policies, download audit history, and output validation.

---

## 1. Export Presets Library

The backend provides pre-configured, industry-compliant delivery presets (`BUILT_IN_EXPORT_PRESETS`):

| Preset ID | Name | Format | Resolution | Framerate | Video Codec | Audio Codec | Target Platform |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `preset_yt_4k` | YouTube 4K UHD | MP4 | 3840x2160 (16:9) | 60 fps | H.264 (45Mbps) | AAC (384kbps) | YouTube HDR |
| `preset_yt_1080p` | YouTube 1080p Full HD | MP4 | 1920x1080 (16:9) | 30 fps | H.264 (12Mbps) | AAC (320kbps) | YouTube Web |
| `preset_tiktok_reels_9_16` | TikTok & Reels Vertical | MP4 | 1080x1920 (9:16) | 30 fps | H.264 (8Mbps) | AAC (192kbps) | TikTok/Reels Safe Zones |
| `preset_cinema_4k_dci` | Cinema 4K DCI | MOV | 4096x2160 (1.90:1) | 24 fps | ProRes 422 HQ | PCM 24-bit | Theatrical Master |
| `preset_broadcast_prores_hq` | Broadcast Master | MOV | 1920x1080 (16:9) | 29.97 fps | ProRes 422 HQ | PCM 24-bit | Television Broadcast |
| `preset_webm_vp9` | WebM VP9 Web Stream | WebM | 1920x1080 (16:9) | 30 fps | VP9 (4.5Mbps) | Opus (160kbps) | Royalty-Free Web Video |
| `preset_podcast_audio` | Podcast Audio Master | MP4 | Audio Only | 1 fps | AAC | AAC (320kbps) | Normalized Podcast |

Users can also create custom export presets via `POST /api/v1/jobs/render/presets`.

---

## 2. Batch Render Platform

- **Submit Batch Job**: `POST /api/v1/jobs/render/batch`
  - Accepts multiple projects or multiple format presets in one atomic call.
  - Automatically enqueues individual render jobs with credit cost deductions and deduplication checks.
  - Returns batch identifier, total job count, and initial state.
- **Track Batch Status**: `GET /api/v1/jobs/render/batch/:id`
  - Returns aggregate progress percentage across all child jobs.
  - Reports count of `completedJobs` and `failedJobs`.
  - Batch status transitions: `queued` $\rightarrow$ `running` $\rightarrow$ `completed` | `partial_failure` | `failed` | `cancelled`.
- **Batch Cancellation**: `POST /api/v1/jobs/render/batch/:id/cancel`
  - Atomically cancels all in-progress and queued child jobs in the batch and refunds unused credits.

---

## 3. Project Archive Bundle

- **Endpoint**: `POST /api/v1/projects/:id/archive-bundle`
- **Output**:
  - Packages project document, timeline specifications, asset references, and SHA-256 cryptographic checksums into an archive bundle.
  - Stores in S3/storage under `users/${userId}/archives/...`.
  - Returns a signed download URL valid for 24 hours.

---

## 4. Download Audit History & Output Validation

- **Download History Endpoint**: `GET /api/v1/jobs/render/downloads/history`
  - Audits export downloads: client IP, timestamp, user agent, render job ID, project title, and file size.
- **Worker Output Validation**:
  - `exportService.validateFinalOutput()` guarantees rendered file existence, file size $> 0$, and container stream validity before marking render job as completed.

---

## 5. Verification & Test Evidence

Verified in `backend/tests/day9-backend-commands-acceptance.test.ts`:
- Listing built-in export presets (YouTube 4K, TikTok 9:16, Cinema 4K DCI, Broadcast ProRes): **Passed**
- Creating custom user-defined export preset: **Passed**
- Submitting atomic batch render job across multiple presets: **Passed**
- Tracking aggregate batch progress and batch cancellation: **Passed**
- Standalone project archive bundle export: **Passed**
- Download history audit logging: **Passed**

