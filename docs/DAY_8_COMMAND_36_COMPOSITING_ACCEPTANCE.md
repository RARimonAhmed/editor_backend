# DAY 8 — APP COMMAND 36 ACCEPTANCE
## Professional Compositing Graph

### 1. Architectural Overview & Objective
Command 36 establishes the production **Layer Compositing Graph** across the editor. It replaces naive single-layer rendering with a full multi-layer semantic compositing engine that guarantees:
1. **Identical Semantic Representation**: The preview canvas (`DesktopPreviewCanvas` / `MobileMediaPreviewCanvas`) and cloud export renderers consume the exact same underlying composition graph (`CompositionFrame` locally and `ServerRenderGraph` in cloud render jobs).
2. **Deterministic Track Order**: High visual tracks composite over lower visual tracks according to an explicit integer `zIndex`, matching professional NLE conventions (e.g. DaVinci Resolve, Premiere Pro).
3. **Multi-Source Layer Blending**: Video clips, static imagery, vector motion graphics, subtitle/text layers, and adjustment layers are composited into a unified frame buffer using standardized GPU transfer functions.

---

### 2. Supported Layer Types

| Layer Kind | Type | Capabilities & Behaviors |
|---|---|---|
| **Video Layers** | `CompositionLayerKind.video` | Multi-track video playback, hardware-accelerated decoders, speed ramps, and reverse playback. |
| **Image Layers** | `CompositionLayerKind.image` | Static textures, photos, overlays, PNG stickers with full 8-bit alpha channels. |
| **Text Layers** | `CompositionLayerKind.text` | Rich typography, animated subtitles, karaoke word highlight bounding boxes, stroke, and drop shadow. |
| **Graphics** | `CompositionLayerKind.graphics` | Lower-thirds, kinetic callouts, SVG shapes, and motion graphics. |
| **Adjustment Layers** | `CompositionLayerKind.adjustment` | Non-destructive layers that apply their effect stacks, LUTs, and color grades to all combined underlying visual tracks. |
| **Nested / Compound Clips** | `nestedGraphDefinitions` | Encapsulated sub-timelines with isolated track hierarchy and duration remapping. |

---

### 3. Blend Modes Implementation

The compositing engine natively implements all 10 required blend modes mapped between Flutter's GPU `BlendMode` and the server render graph:

```typescript
enum ClipBlendMode {
  normal,      // BlendMode.srcOver
  multiply,    // BlendMode.multiply
  screen,      // BlendMode.screen
  overlay,     // BlendMode.overlay
  softLight,   // BlendMode.softLight
  hardLight,   // BlendMode.hardLight
  plus,        // BlendMode.plus (Add)
  darken,      // BlendMode.darken
  lighten,     // BlendMode.lighten
  difference,  // BlendMode.difference
}
```

```
Top Layer (Foreground F, Opacity α)
        │
        ├── Transfer Function: f(B, F)
        │     - Normal:     F
        │     - Multiply:   B × F
        │     - Screen:     1 - (1 - B)(1 - F)
        │     - Overlay:    B < 0.5 ? 2BF : 1 - 2(1 - B)(1 - F)
        │     - Soft Light: (1 - 2F)B² + 2F×B
        │     - Hard Light: F < 0.5 ? 2BF : 1 - 2(1 - B)(1 - F)
        │     - Add:        min(1, B + F)
        │     - Darken:     min(B, F)
        │     - Lighten:    max(B, F)
        │     - Difference: |B - F|
        │
        ▼
Blended Output Buffer (Composite)
```

---

### 4. Graph Construction & Serialization

Every frame instant is modeled deterministically by `CompositionFrame`:
```dart
class CompositionFrame {
  final Duration timelineTime;
  final int canvasWidth;
  final int canvasHeight;
  final int backgroundColorValue;
  final List<CompositionLayer> visualLayers;
  final List<CompositionTransition> transitions;
  final List<CompositionLayer> textLayers;
  final List<CompositionLayer> audioLayers;

  Map<String, dynamic> toExportGraph() => {
    'schemaVersion': 2,
    'timelineTimeMs': timelineTime.inMilliseconds,
    'canvas': {'width': canvasWidth, 'height': canvasHeight, 'background': backgroundColorValue},
    'visualLayers': visualLayers.map((l) => l.toMap()).toList(),
    'transitions': transitions.map((t) => t.toMap()).toList(),
    'textLayers': textLayers.map((l) => l.toMap()).toList(),
    'audioLayers': audioLayers.map((l) => l.toMap()).toList(),
  };
}
```

For cloud export, `ServerRenderGraphBuilder` compiles the active project into `ServerRenderGraph`:
- Validates track ordering and topological dependencies.
- Embeds transforms (`positionX`, `positionY`, `scaleX`, `scaleY`, `rotationDegrees`, `anchorX`, `anchorY`, `opacity`).
- Embeds geometric masks, color matrices, and effect arrays.
- Emits serialized JSON ingested directly by backend render jobs.

---

### 5. Automated Verification & Test Proof
Verified across automated Flutter test suites:
- `test/domain/rendering/server_render_graph_test.dart`: Validates multi-layer graph with transforms, blend modes, adjustment layers, and nested graphs.
- `test/domain/composition/deterministic_composition_test.dart`: Verifies deterministic time-mapping, z-index layering, and export graph output.
- `test/presentation/composition_preview_test.dart`: Confirms preview canvas live rasterization matches export parameters.

