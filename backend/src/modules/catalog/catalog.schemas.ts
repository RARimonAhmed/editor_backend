import { z } from 'zod';

export const CATALOG_KINDS = ['effect', 'filter', 'animation', 'transition', 'title', 'sticker', 'vfx', 'sound', 'template'] as const;

// These lists mirror the Flutter enums: the app cannot render a type it does not know.
export const EFFECT_TYPES = [
  'brightness', 'contrast', 'saturation', 'exposure', 'blur', 'opacity', 'grayscale', 'sepia', 'sharpen', 'vignette',
  'temperature', 'tint', 'fade', 'highlights', 'shadows', 'whites', 'blacks', 'clarity', 'grain', 'noise',
  'gaussianBlur', 'motionBlur', 'glow', 'lens', 'rgbSplit', 'pixelate', 'vintage', 'retro', 'cinematic',
  'blackAndWhite', 'vhs', 'glitch', 'lightLeak', 'flash', 'distortion', 'hue', 'colorize', 'chromaKey',
  'directionalBlur', 'bloom', 'chromaticAberration', 'fishEye', 'shake', 'zoom', 'scanlines', 'mosaic',
  'lensDistortion', 'mirror', 'ripple', 'wave', 'vibrance', 'invert',
  'kaleidoscope', 'swirl', 'bulge', 'halftone', 'cartoon', 'sketch', 'neonEdges', 'oilPaint', 'duotone', 'thermal',
  'nightVision', 'radialBlur', 'spinBlur', 'tiltShift', 'tiles', 'quadMirror', 'heatHaze', 'underwater',
  'frostedGlass', 'oldFilm', 'crt', 'tvStatic', 'blockGlitch', 'hologram', 'ledWall', 'emboss', 'godRays',
  'anamorphic', 'colorPop', 'solarize', 'dither', 'crossStitch', 'hexMosaic', 'comic', 'prism', 'spotlight',
  'infiniteZoom', 'liquid', 'strips', 'beatZoom', 'ghosts', 'rainbow', 'rainGlass', 'frostEdge', 'burnEdge',
  'letterbox', 'blurFrame', 'skinSmooth', 'arc',
] as const;
export const TRANSITION_TYPES = [
  'crossDissolve', 'fade', 'dipToBlack', 'dipToWhite', 'dipToColor', 'wipeLeft', 'wipeRight', 'wipeUp', 'wipeDown',
  'slideLeft', 'slideRight', 'slideUp', 'slideDown', 'pushLeft', 'pushRight', 'pushUp', 'pushDown', 'zoomIn', 'zoomOut',
  'blur', 'whipPan', 'spin', 'glitch', 'flash', 'zoomBlur', 'radialWipe', 'pageCurl', 'glitchFlash',
  'shapeWipe',
] as const;
const CURVES = ['positionX', 'positionY', 'scaleX', 'scaleY', 'rotation', 'rotationX', 'rotationY', 'opacity', 'text.typewriter', 'text.letterSpacing'] as const;
const EASINGS = ['linear', 'easeIn', 'easeOut', 'easeInOut'] as const;

const id = z.string().regex(/^[a-z]+\.[a-z0-9_]{1,60}$/, 'Use "<kind>.<lower_case_name>"');
const ms = z.number().int().min(0).max(60_000);
const position = z.number().min(-2).max(2);
const size = z.number().min(0.1).max(5);

const lookSpec = z
  .object({
    effects: z.array(z.object({ type: z.enum(EFFECT_TYPES), parameters: z.record(z.number().finite()) }).strict()).min(1).max(12),
  })
  .strict();

const keyframe = z.union([
  z.tuple([z.number().min(0).max(1), z.number().finite()]),
  z.tuple([z.number().min(0).max(1), z.number().finite(), z.enum([...EASINGS, 'hold'])]),
]);
const animationSpec = z
  .object({
    phase: z.enum(['in', 'out', 'loop', 'combo']),
    durationMs: ms,
    curves: z
      .record(z.enum(CURVES), z.array(keyframe).min(2).max(24))
      .refine((c) => Object.keys(c).length > 0, 'At least one curve is required')
      .refine(
        (c) => Object.values(c).every((keys) => keys!.every((k, i) => i === 0 || k[0] >= keys![i - 1][0])),
        'Keyframe times must not go backwards'
      ),
  })
  .strict()
  .refine((a) => a.phase === 'combo' || a.durationMs >= 50, 'durationMs must be at least 50');

const animationRefs = z.object({ in: id.optional(), out: id.optional(), loop: id.optional() }).strict();

const color = z.string().regex(/^#[0-9A-Fa-f]{6}$/);
const range = z.tuple([z.number().finite(), z.number().finite()]);
/** One emitter. The app's ParticleLayer explains every number, all of them are optional there. */
const emitter = z
  .object({
    seed: z.number().int().optional(),
    count: z.number().int().min(1).max(600),
    lifeMs: z.number().min(50).max(20_000),
    delayMs: z.number().min(0).max(20_000).optional(),
    burst: z.boolean().optional(),
    additive: z.boolean().optional(),
    ramp: z.boolean().optional(),
    shape: z.enum(['soft', 'disc', 'rect', 'ring', 'star']).optional(),
    colors: z.array(color).min(1).max(8),
    from: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
    angle: range.optional(),
    speed: range.optional(),
    size: range.optional(),
    fade: range.optional(),
    sway: range.optional(),
    ease: z.number().min(0.01).max(10).optional(),
    jitter: z.number().min(0).max(1).optional(),
    gravity: z.number().finite().optional(),
    stretch: z.number().min(0.1).max(400).optional(),
    spin: z.number().finite().optional(),
    flip: z.number().finite().optional(),
    twinkle: z.number().finite().optional(),
    alpha: z.number().min(0).max(1).optional(),
  })
  .strict();

const specs = {
  effect: lookSpec,
  filter: lookSpec,
  animation: animationSpec,
  transition: z
    .object({
      type: z.enum(TRANSITION_TYPES),
      durationMs: ms.min(50),
      easing: z.enum(EASINGS),
      parameters: z.record(z.union([z.string().max(40), z.number().finite()])),
    })
    .strict(),
  title: z
    .object({
      text: z.string().min(1).max(500),
      durationMs: ms.min(200),
      properties: z.record(z.union([z.string().max(100), z.number().finite(), z.boolean(), z.array(z.string().max(9)).max(8)])),
      animations: animationRefs,
    })
    .strict(),
  sticker: z
    .object({ emoji: z.string().min(1).max(16), durationMs: ms.min(200), scale: size, animations: animationRefs })
    .strict(),
  vfx: z
    .object({
      blend: z.enum(['normal', 'screen', 'plus', 'overlay', 'softLight', 'multiply']),
      durationMs: ms.min(200),
      layers: z.array(emitter).min(1).max(16),
    })
    .strict(),
  sound: z
    .object({
      // Served from data/sounds. The app carries the same files, and downloads what it does not have.
      file: z.string().regex(/^[a-z0-9_]{1,60}\.m4a$/),
      durationMs: z.number().int().min(20).max(600_000),
      music: z.boolean(),
      wave: z.array(z.number().int().min(0).max(99)).min(8).max(128),
    })
    .strict(),
  template: z
    .object({
      aspect: z.enum(['9:16', '16:9', '1:1', '4:5']),
      slots: z.array(z.object({ ms: ms.min(100) }).strict()).min(1).max(40),
      look: id.optional(),
      fx: z.array(z.object({ slot: z.number().int().min(0), id }).strict()),
      moves: z.array(id),
      transitions: z.array(id),
      texts: z.array(
        z.object({ slot: z.number().int().min(0), span: z.number().int().min(1), title: id, text: z.string().min(1).max(500), x: position, y: position, scale: size }).strict()
      ),
      stickers: z.array(
        z.object({ slot: z.number().int().min(0), span: z.number().int().min(1), id, x: position, y: position, scale: size }).strict()
      ),
      vfx: z
        .array(z.object({ slot: z.number().int().min(0), span: z.number().int().min(1), id, x: position, y: position, scale: size }).strict())
        .optional(),
    })
    .strict()
    .refine((t) => [...t.fx, ...t.texts, ...t.stickers, ...(t.vfx ?? [])].every((e) => e.slot < t.slots.length), 'A slot index is out of range'),
};

const base = {
  id,
  category: z.string().min(1).max(40),
  name: z.string().min(1).max(60),
  description: z.string().max(200).default(''),
};
const itemOf = <K extends keyof typeof specs>(kind: K) => z.object({ ...base, kind: z.literal(kind), spec: specs[kind] }).strict();

export const catalogItemSchema = z
  .union([
    itemOf('effect'), itemOf('filter'), itemOf('animation'), itemOf('transition'), itemOf('title'), itemOf('sticker'), itemOf('vfx'), itemOf('sound'), itemOf('template'),
  ])
  .refine((item) => item.id.startsWith(`${item.kind}.`), { message: 'The id must start with the kind', path: ['id'] });
export type CatalogItem = z.infer<typeof catalogItemSchema>;

export const listCatalogQuerySchema = z.object({
  kind: z.enum(CATALOG_KINDS).optional(),
  category: z.string().max(40).optional(),
  q: z.string().max(80).optional(),
});
export type ListCatalogQuery = z.infer<typeof listCatalogQuerySchema>;
