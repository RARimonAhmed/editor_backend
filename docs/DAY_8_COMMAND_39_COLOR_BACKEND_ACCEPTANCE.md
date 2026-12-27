# DAY 8 — BACKEND COMMAND 39 ACCEPTANCE
## LUT + Color Preset Service

### 1. Architectural Overview & Objective
Command 39 implements the backend **Look-Up Table (LUT) and Color Preset Service**. It manages the ingestion, validation, versioning, storage, and catalog distribution of 3D LUTs (`.cube`) and color presets for the cloud video editor and Flutter mobile/desktop clients.

---

### 2. Ingestion Pipeline Specification

```
[Client .cube Upload]
         │
         ▼
1. Validation       ──► assetValidatorService.validateLut checks LUT_3D_SIZE / LUT_1D_SIZE (2 - 128)
         │
         ▼
2. Metadata         ──► Extracts title, domain bounds, lattice dimension, SHA-256 checksum
         │
         ▼
3. Storage          ──► Persists binary .cube buffer in storageService.putObject ('application/x-cube')
         │
         ▼
4. Preview          ──► Assigns color swatch / proxy preview URL
         │
         ▼
5. Version          ──► Initializes semantic version 1 and generates deterministic cacheKey
         │
         ▼
6. Publish          ──► Stages into mockPresets catalog with type: 'lut'
         │
         ▼
7. Expose to Client ──► Delivered via GET /api/v1/presets/color to Flutter applications
```

---

### 3. LUT File Syntax Validation Rules
The LUT validator (`assetValidatorService.validateLut`) enforces strict boundaries:
- **File Size**: Maximum 20MB limit.
- **Header Definition**: Requires explicit `LUT_3D_SIZE <n>` or `LUT_1D_SIZE <n>` header declaration. Missing headers are rejected with `HTTP 400 VALIDATION_ERROR`.
- **Lattice Limits**: Size $n$ must fall within standard production bounds: $2 \le n \le 128$ (e.g. 17, 33, 65).
- **Interpolation Specification**: Server compile sets `lut3d=file='<key>':interp=tetrahedral` for high-fidelity tetrahedral color sampling.

---

### 4. API Endpoints

- `POST /api/v1/presets/lut/upload`: Accepts multipart or base64 `.cube` payload, runs validation, stores in object storage, versions, and publishes to the catalog.
- `GET /api/v1/presets/color?platform={platform}`: Exposes all published color presets and 3D LUTs to Flutter with parameter ranges, compatibility metadata, and preview URLs.

---

### 5. Automated Verification & Acceptance Evidence
Verified in Vitest suite `backend/tests/day8-backend-commands-acceptance.test.ts`:
* Ingestion of valid 3D LUT (`LUT_3D_SIZE 2`) parses metadata, stores `.cube` in storage, versions, and publishes to catalog.
* `GET /api/v1/presets/color` returns the newly published LUT ready for Flutter client selection.
* Malformed `.cube` missing size header rejected with `HTTP 400 VALIDATION_ERROR`.

