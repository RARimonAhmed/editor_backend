# DAY 8 — BACKEND COMMAND 36 ACCEPTANCE
## Server Render Graph Support & Plan Validation

### 1. Architectural Overview & Objective
Command 36 extends the backend render schema to support the complete professional compositing graph across cloud render workers. The server render schema provides deterministic multi-layer compositing, strict z-ordering, 10 blend modes, non-destructive adjustment layers, nested timelines, geometric and Bézier masks, versioned effects, and 2D spatial transforms.

Crucially, **the render plan validation engine validates every graph and rejects invalid or unsupported combinations before queueing or worker execution**.

---

### 2. Extended Render Schema (`RenderGraphSpec`)

```typescript
export interface RenderGraphSpec {
  schemaVersion: number;
  width: number;
  height: number;
  framerate?: number;
  backgroundColor?: string | number;
  layers: RenderGraphLayerSpec[];
  nestedGraphDefinitions?: Record<string, RenderGraphSpec>;
}

export interface RenderGraphLayerSpec {
  id: string;
  name: string;
  zIndex: number;
  opacity?: number;
  blendMode?: RenderBlendMode | string;
  isAdjustmentLayer?: boolean;
  clips?: RenderGraphClipSpec[];
  layerMasks?: RenderGraphMaskSpec[];
  layerEffects?: RenderGraphEffectSpec[];
}

export interface RenderGraphMaskSpec {
  id: string;
  type: 'rectangle' | 'ellipse' | 'polygon' | 'bezier' | 'freeDraw';
  inverted?: boolean;
  feather?: number;
  expansion?: number;
  opacity?: number;
  combineMode?: 'add' | 'subtract' | 'intersect';
  points?: Array<{ x: number; y: number } | [number, number]>;
  bezierPoints?: Array<{ x: number; y: number; inX?: number; inY?: number; outX?: number; outY?: number }>;
  matteAssetId?: string;
}
```

---

### 3. Pre-Execution Validation Engine Rules

The validation service (`renderJobService.validateRenderGraph`) enforces 6 strict rules before any render job is submitted to BullMQ workers:

1. **Even Resolution Dimensions**:
   Video codecs (H.264, HEVC, VP9, ProRes) require even macroblock dimensions. Resolutions with odd width or height (e.g. $1921 \times 1080$) are immediately rejected with `HTTP 400 VALIDATION_ERROR`:
   `Render graph resolution must have even dimensions for video encoding (got 1921x1080)`.
2. **Circular Nested Graph Detection**:
   Directed cycle detection identifies recursive or indirect references in `nestedGraphDefinitions` (e.g. $A \rightarrow B \rightarrow A$) and rejects them before execution to prevent worker stack overflow.
3. **Adjustment Layer Z-Order Dependency**:
   Adjustment layers apply color grades and effect stacks to all underlying visual tracks. If an adjustment layer has no base layer beneath it (i.e. `zIndex <= min(baseLayer.zIndex)`), it is rejected with:
   `Adjustment layer '<name>' has no lower z-order base layer beneath it`.
4. **Polygon Mask Topology**:
   Polygon masks must define at least 3 vertices to enclose a valid 2D region. Polygons with $< 3$ vertices are rejected.
5. **Blend Mode Whitelist**:
   Validates layer blend modes against standard GPU transfer functions:
   `normal`, `multiply`, `screen`, `overlay`, `softLight`, `hardLight`, `plus`, `add`, `darken`, `lighten`, `difference`.
6. **Effect Parameter Sanitization**:
   Rejects client payloads containing executable code injection strings (`<script>`, `eval(`, `exec(`, shell operators) in effect parameter maps.

---

### 4. API Endpoints

- `POST /api/v1/jobs/render/validate-graph`: Standalone pre-flight validation endpoint allowing clients to verify render graphs without deducting credits or creating jobs.
- `POST /api/v1/jobs/render`: Accepts optional `renderGraph` payload embedded in render job submission; executes validation before credit reservation and enqueueing.

---

### 5. Automated Verification & Acceptance Evidence
Verified in Vitest suite `backend/tests/day8-backend-commands-acceptance.test.ts`:
* Compliant multi-layer graph with adjustment layers, transforms, and masks passes validation.
* Odd resolution ($1921 \times 1080$) rejected with `VALIDATION_ERROR`.
* Circular nested graph definitions rejected with `VALIDATION_ERROR`.
* Adjustment layer at `zIndex: 0` without lower base layers rejected with `VALIDATION_ERROR`.
* 2-vertex polygon mask rejected with `VALIDATION_ERROR`.
* Unsupported blend modes rejected with `VALIDATION_ERROR`.
* Executable script injection in effect parameters rejected with `VALIDATION_ERROR`.

