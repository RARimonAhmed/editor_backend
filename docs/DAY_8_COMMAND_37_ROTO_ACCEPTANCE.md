# DAY 8 — BACKEND COMMAND 37 ACCEPTANCE
## AI Roto + Background Removal Pipeline

### 1. Architectural Overview & Objective
Command 37 implements the backend asynchronous processing pipeline for **AI Rotoscoping, Background Removal, and Semantic Matting**. The pipeline supports automated segmentation, object isolation, face masks, and computer vision-tracked masks.

To prevent redundant GPU inference costs, the pipeline features a **deterministic content-addressable cache** (`aiRotoCache`) indexed by media SHA-256 and parameter hash.

---

### 2. Multi-Stage Pipeline Execution Flow

```
[Media Input: mediaAssetId / mediaUrl]
       │
       ▼
1. Cache Lookup           ──► SHA-256(assetId : operation : parameters)
       │                        └── If HIT: Return cached matte immediately (0 credits, cached: true)
       ▼ (If MISS)
2. Media Frame Ingestion  ──► Decodes source video frames / keyframes
       │
       ▼
3. AI Matting Inference   ──► Neural segmentation / object contour extraction
       │
       ▼
4. Matte & Mask Generation──► Generates 8-bit alpha matte PNG buffer & vector contour points
       │
       ▼
5. Storage Persistence    ──► Uploads matte to StorageService via mediaService.createGeneratedAsset
       │
       ▼
6. Content Cache Store    ──► Caches result in aiRotoCache
       │
       ▼
7. Project Reference      ──► Registers generated matte asset in target project asset bin
       │
       ▼
8. Render Ready           ──► Emits matteAssetId and coordinates ready for compositing render engine
```

---

### 3. Supported Rotoscoping Operations

| Operation Type | Job Type | Output Metadata |
|---|---|---|
| **Segmentation** | `segmentation` | Alpha matte buffer + multi-class semantic contour regions. |
| **Background Removal** | `background_removal` | Full alpha mask isolating foreground human actors/subjects. |
| **Object Isolation** | `object_isolation` | Bounding box / prompt-isolated object matte. |
| **Face Masks** | `face_mask` | High-fidelity facial contour boundary coordinates. |
| **Tracked Masks** | `tracked_mask` | Keyframed temporal sequence of moving vector masks. |

---

### 4. Cache Architecture & Economic Efficiency
Every job calculates a deterministic cache key:
```typescript
const cacheKey = crypto
  .createHash('sha256')
  .update(`${mediaAssetId || mediaUrl}:${operation}:${JSON.stringify(parameters)}`)
  .digest('hex');
```

When a user or editor client re-requests rotoscoping for an asset with identical parameters (e.g. re-opening a project, scrubbing, or duplicate timeline clips):
- Upstream AI inference is bypassed completely.
- Response returns within milliseconds with `cached: true`.
- Zero additional credits are deducted.

---

### 5. Automated Verification & Acceptance Evidence
Verified in Vitest suite `backend/tests/day8-backend-commands-acceptance.test.ts`:
* Full pipeline execution (`background_removal`) generates alpha matte asset, uploads to storage, and registers asset reference in project.
* Subsequent request with identical media and parameters hits `aiRotoCache`, returning `cached: true` without re-running models.
* Supported operations (`segmentation`, `object_isolation`, `face_mask`, `tracked_mask`) all complete and emit valid alpha mattes and normalized contour coordinates.

