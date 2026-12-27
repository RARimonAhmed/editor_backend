# DAY 8 — APP COMMAND 37 ACCEPTANCE
## Advanced Mask + Roto + Object Isolation

### 1. Architectural Overview & Objective
Command 37 implements the non-destructive **Masking, Rotoscoping, and Object Isolation Subsystem**. It gives creators surgical control over clip alpha channels through geometric vector shapes, Bézier pen drawing, temporal keyframe animation, automated computer vision tracking, and AI-powered semantic matting.

---

### 2. Supported Mask Geometries & Bézier Pen
The subsystem natively implements 5 interactive mask shapes:
1. **Rectangle**: 4-corner box with rounded corner options, aspect ratio locking, and edge expansion.
2. **Ellipse**: Parametric circular or oval boundary with radial falloff.
3. **Polygon**: N-vertex polygonal enclosure with interactive vertex dragging.
4. **Free Draw**: Freehand lasso path recorded via mouse or stylus pointer events.
5. **Bezier Pen**: True cubic Bézier curve paths with individual anchor nodes and directional tangent control handles (`inX`, `inY`, `outX`, `outY`).

#### Interactive Anchor Handles
Nodes render on the preview canvas with interactive manipulation handles:
- **Anchor Node**: Translates vertex position.
- **Tangent Handles**: Controls curve curvature and smoothness. Double-clicking toggles between smooth and sharp corner modes.
- **Whole-Mask Transform**: Center pivot handle for spatial translation, rotation, and proportional scaling.

---

### 3. Mask Core Parameters

```dart
class ClipMask {
  final String id;
  final MaskShapeKind shape;       // rectangle, ellipse, polygon, pen, bezier, freeDraw
  final bool enabled;              // Non-destructive toggle
  final double feather;            // Edge blur radius (0.0 to 100.0 px)
  final double expansion;          // Outward/inward edge offset (-1.0 to 1.0)
  final double opacity;            // Mask intensity (0.0 to 1.0)
  final bool inverted;             // Invert alpha pass (even-odd fill rule)
  final MaskCombineMode combineMode; // add (union), subtract (difference), intersect
  final List<BezierMaskPoint> bezierPoints;
}
```

#### Boolean Multi-Mask Combinations
When multiple masks are stacked on a single clip, they evaluate sequentially through `MaskCombineMode`:
- **Add**: `PathOperation.union` — Expands visible region.
- **Subtract**: `PathOperation.difference` — Cuts holes through prior masks.
- **Intersect**: `PathOperation.intersect` — Restricts visibility strictly to overlapping regions.

---

### 4. Animation & Computer Vision Tracking
- **Keyframe Animation**: Every mask parameter (feather, expansion, opacity, anchor coordinates) binds to `AnimatedClip.masks`, interpolating smoothly along user-defined easing curves.
- **Real Computer Vision Tracking**:
  - **Lucas-Kanade Optical Flow**: Calculates pixel velocity vectors between adjacent frames.
  - **Template Matching**: Tracks rigid object trajectories across frame sequences.
  - **Planar Homography**: Solves 8-DOF perspective shifts for surface tracking.
  - **Face Tracking**: Automatically centers and tracks facial boundaries across camera movement.

---

### 5. AI-Assisted Semantic Matting (Roto Engine)
The background rotoscoping pipeline (`AIRotoPipelineService`, `AIRotoJob`) communicates with backend AI Gateway capabilities to perform:
- **Subject Isolation**: Isolates primary human actors without green screen.
- **Background Removal**: Generates transparent alpha mattes for instant cutaways.
- **Object Isolation**: Prompts segment models with bounding boxes or click coordinates.
- **Face Isolation**: Creates dynamic tight face masks for localized beauty and color grading.
- **Sky Isolation**: Detects and isolates atmospheric sky horizons for sky replacement.

Mattes are cached content-addressably (`AIRotoCache`) by media SHA-256 and parameter hash to eliminate redundant processing.

---

### 6. Automated Verification & Test Proof
Verified in automated test suites:
- `test/domain/compositing/mask_chroma_tracking_test.dart`:
  - Validates all mask shapes generate valid, non-empty paths.
  - Validates affine transforms (translation, rotation, scale, expansion).
  - Validates boolean combination operations (`union`, `difference`, `intersect`).
  - Validates keyframe sampling of mask properties.
  - Validates real optical flow, template matching, and planar homography trackers.
- `test/domain/ai/roto/ai_roto_pipeline_test.dart`:
  - Validates asynchronous roto job dispatch, state transitions, and matte asset retrieval.
- `test/presentation/desktop_editor_panels_test.dart`:
  - Confirms mask handles and feather sliders update preview canvas live.

