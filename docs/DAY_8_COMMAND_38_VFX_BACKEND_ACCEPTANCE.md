# DAY 8 — BACKEND COMMAND 38 ACCEPTANCE
## VFX Preset + Render Worker Support

### 1. Architectural Overview & Objective
Command 38 delivers backend support for **Versioned Visual Effects (VFX) Presets** consumed by the cloud render engine and video editing clients.

#### Security Invariant:
**The render worker and preset compiler MUST NEVER accept arbitrary executable code, shell strings, or unparsed client filter commands.**
All effects are strictly defined as versioned catalog presets with typed, bounded parameters. Render workers execute supported effects by safely interpolating sanitized numeric/boolean values into pre-approved filter templates.

---

### 2. Versioned VFX Preset Contract
Every preset in `mockPresets` satisfies the mandatory schema:

```typescript
export interface EffectPreset {
  id: string;                         // Unique catalog identifier (e.g. 'fx-gaussian-blur')
  version: number;                    // Semantic integer version (e.g. 1)
  name: string;                       // Display label
  type: PresetType;                   // 'effect' | 'transition' | 'filter' | 'lut'
  category: string;                   // 'blur' | 'distortion' | 'lighting' | 'cinematic'
  renderer: PresetRenderer;           // 'canvas_2d' | 'glsl_shader' | 'ffmpeg_filter' | 'native_skia'
  parameters: PresetParameter[];      // Parameter definitions with min, max, default, step
  defaults: Record<string, any>;      // Baseline defaults
  minValues: Record<string, number>;  // Lower parameter bounds
  maxValues: Record<string, number>;  // Upper parameter bounds
  preview: {                          // Raster or animated preview sample
    type: 'image' | 'video' | 'shader';
    url: string;
  };
  supportedPlatforms: PlatformId[];   // OS compatibility whitelist
  isPremium: boolean;                 // Entitlement flag
  ffmpegFilterExpression?: string;    // Whitelisted server filter template (e.g. 'gblur=sigma={radius}')
  cacheKey?: string;                  // Deterministic content key
  createdAt: string;
  updatedAt: string;
}
```

---

### 3. Safe Effect Compilation & Injection Prevention
The compilation service (`presetService.validateAndCompileEffect`) guarantees safety through 4 layers of validation:
1. **Catalog Whitelist Check**: The requested preset `id` must exist in the catalog.
2. **Version Pinning**: If a version is specified, it must match the active preset version.
3. **Parameter Clamping**: Numeric parameters are coerced and strictly clamped within `[min, max]`.
4. **Shell Injection Rejection**: Strings containing shell operators (`;`, `|`, `&`, `$`, `` ` ``, `<`, `>`, `eval`, `exec`, `system`) are rejected with `HTTP 400 VALIDATION_ERROR`.
5. **No Unrecognized Parameters**: Any parameter outside the preset's official specification is rejected.

#### Deterministic Execution Cache:
```typescript
const cacheKey = crypto
  .createHash('sha256')
  .update(`${preset.id}:v${preset.version}:${JSON.stringify(sanitizedParams)}`)
  .digest('hex');
```
Identical filter parameters return cached compiled expressions without recompiling.

---

### 4. API Endpoints

- `GET /api/v1/presets`: Lists all available presets with version, renderer, and compatibility metadata.
- `GET /api/v1/presets/capabilities?platform={platform}`: Returns exact renderer and preset availability matrix for the calling client OS.
- `POST /api/v1/presets/compile`: Validates effect invocation, clamps parameters, and compiles to safe renderer expressions.

---

### 5. Automated Verification & Acceptance Evidence
Verified in Vitest suite `backend/tests/day8-backend-commands-acceptance.test.ts`:
* Presets list delivers all required metadata: ID, Version, Parameters, Renderer, Compatibility, Preview, and Cache Key.
* Safe parameter compilation compiles `radius: 25` into `gblur=sigma=25` with deterministic cache key.
* Parameter command injection (`radius: '10; rm -rf / ; system("evil")'`) rejected with `VALIDATION_ERROR`.
* Unrecognized client parameters (`arbitraryCodeInjection: 'true'`) rejected with `VALIDATION_ERROR`.

