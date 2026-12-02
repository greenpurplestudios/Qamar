import type {
  AnimatableProperty,
  EasingCurve,
  Keyframe,
  Layer,
  LayerClip,
  LayerTransform,
  LoopMode,
  MotionModifier,
} from '../types/qamar';
import { roundTo } from './transformMath';

export const DEFAULT_EASING_CURVE: EasingCurve = {
  kind: 'cubicBezier',
  bezier: [0.42, 0, 0.58, 1],
  frequency: 2,
  amplitude: 0.65,
  damping: 0.35,
};

/**
 * One-tap easing presets shown in the keyframe graph editor.
 * The first six are the core Alight Motion-style presets.
 */
export const EASING_PRESETS: Record<string, { label: string; curve: EasingCurve }> = {
  linear: {
    label: 'Linear',
    curve: { kind: 'linear', bezier: [0.25, 0.25, 0.75, 0.75], frequency: 1, amplitude: 0.5, damping: 0 },
  },
  easeIn: {
    label: 'Ease In',
    curve: { kind: 'cubicBezier', bezier: [0.42, 0, 1, 1], frequency: 2, amplitude: 0.5, damping: 0.35 },
  },
  easeOut: {
    label: 'Ease Out',
    curve: { kind: 'cubicBezier', bezier: [0, 0, 0.58, 1], frequency: 2, amplitude: 0.5, damping: 0.35 },
  },
  easeInOut: {
    label: 'Ease In-Out',
    curve: { kind: 'cubicBezier', bezier: [0.42, 0, 0.58, 1], frequency: 2, amplitude: 0.5, damping: 0.35 },
  },
  overshoot: {
    label: 'Overshoot',
    curve: { kind: 'overshoot', bezier: [0.34, 1.56, 0.64, 1], frequency: 1, amplitude: 0.85, damping: 0.35 },
  },
  elastic: {
    label: 'Elastic',
    curve: { kind: 'elastic', bezier: [0.42, 0, 0.58, 1], frequency: 2.5, amplitude: 0.65, damping: 0.45 },
  },
  bounce: {
    label: 'Bounce',
    curve: { kind: 'bounce', bezier: [0.42, 0, 0.58, 1], frequency: 3, amplitude: 0.75, damping: 0.45 },
  },
  snappyOut: {
    label: 'Snappy Out',
    curve: { kind: 'cubicBezier', bezier: [0.16, 1, 0.3, 1], frequency: 2, amplitude: 0.5, damping: 0.35 },
  },
  sineWave: {
    label: 'Sine Wave',
    curve: { kind: 'sineWave', bezier: [0.42, 0, 0.58, 1], frequency: 3, amplitude: 0.6, damping: 0.25 },
  },
};

export const LOOP_MODE_OPTIONS: Array<{ value: LoopMode; label: string }> = [
  { value: 'none', label: 'Hold' },
  { value: 'loop', label: 'Loop' },
  { value: 'pingpong', label: 'Ping-Pong' },
  { value: 'oscillate', label: 'Oscillate' },
];

export const ANIMATABLE_PROPERTIES: AnimatableProperty[] = [
  'x',
  'y',
  'scaleX',
  'scaleY',
  'rotation',
  'skewX',
  'skewY',
  'opacity',
  'anchorX',
  'anchorY',
];

function sampleCubic(u: number, p1: number, p2: number): number {
  const inv = 1 - u;
  return 3 * inv * inv * u * p1 + 3 * inv * u * u * p2 + u * u * u;
}

function sampleCubicDerivative(u: number, p1: number, p2: number): number {
  const inv = 1 - u;
  return 3 * inv * inv * p1 + 6 * inv * u * (p2 - p1) + 3 * u * u * (1 - p2);
}

/**
 * Evaluates a cubic-bezier easing curve y(x) for x in [0, 1] using Newton-Raphson
 * with binary-search fallback so steep curves converge reliably.
 */
export function evaluateCubicBezier(
  t: number,
  bezier: [number, number, number, number]
): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;

  const [x1, y1, x2, y2] = bezier;
  const cx1 = Math.max(0, Math.min(1, x1));
  const cx2 = Math.max(0, Math.min(1, x2));

  let u = t;
  for (let i = 0; i < 6; i++) {
    const err = sampleCubic(u, cx1, cx2) - t;
    if (Math.abs(err) < 1e-6) break;
    const d = sampleCubicDerivative(u, cx1, cx2);
    if (Math.abs(d) < 1e-6) break;
    u = Math.max(0, Math.min(1, u - err / d));
  }

  // Fallback bisection if Newton didn't settle closely
  if (Math.abs(sampleCubic(u, cx1, cx2) - t) > 1e-4) {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) * 0.5;
      if (sampleCubic(mid, cx1, cx2) < t) lo = mid;
      else hi = mid;
    }
    u = (lo + hi) * 0.5;
  }

  return sampleCubic(u, y1, y2);
}

/**
 * Evaluates any Qamar Phase 2 easing curve (Linear, Cubic-Bezier, Bounce, Elastic,
 * Sine Wave / Oscillate, or Overshoot) for normalized time t in [0, 1].
 */
export function evaluateEasingCurve(t: number, curve: EasingCurve): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;

  const freq = Math.max(0.5, Math.min(12, curve.frequency ?? 2));
  const amp = Math.max(0.05, Math.min(2.5, curve.amplitude ?? 0.65));
  const damp = Math.max(0, Math.min(1, curve.damping ?? 0.35));

  switch (curve.kind) {
    case 'linear':
      return t;

    case 'cubicBezier':
      return evaluateCubicBezier(t, curve.bezier);

    case 'bounce': {
      // Multi-bounce landing curve: approaches 1 then rebounds with decaying parabolic arcs
      const decay = Math.exp(-damp * 5.2 * t);
      const bounceWave = Math.abs(Math.sin(t * Math.PI * (freq + 0.5)));
      // Smoothly rises into first hit then bounces near 1
      const impactT = Math.min(1, t * (1 + freq * 0.45));
      if (impactT < 1) {
        return impactT * impactT;
      }
      const postT = (t - 1 / (1 + freq * 0.45)) / Math.max(1e-5, 1 - 1 / (1 + freq * 0.45));
      const rebound = Math.abs(Math.sin(postT * Math.PI * freq)) * amp * 0.48 * Math.exp(-damp * 3.8 * postT);
      return 1 - rebound * (1 - postT * 0.15) - 0 * decay * bounceWave;
    }

    case 'elastic': {
      // Springy anime/gacha elastic settle around target 1.0
      const decay = Math.exp(- (1.5 + damp * 6.5) * t);
      const osc = Math.cos(t * Math.PI * 2 * freq);
      // Scale amplitude while preserving exact 0 at t=0 and smooth settle near 1
      return 1 - decay * (1 - amp * 0.35 + amp * 0.35 * 1) * osc * (1 - t * 0.1) + (amp - 0.65) * 0.35 * Math.sin(t * Math.PI * 2 * freq) * decay;
    }

    case 'sineWave': {
      // Multi-peak rhythmic wave curve between two keyframes (Anime / Gacha tweening!)
      // Smooth base progress + multi-peak sine oscillation weighted by envelope so start=0, end=1
      const smoothBase = t * t * (3 - 2 * t);
      const envelope = Math.sin(Math.PI * t) * Math.exp(-damp * 3.2 * t);
      const wave = Math.sin(t * Math.PI * 2 * freq) * amp * 0.55 * envelope;
      return smoothBase + wave;
    }

    case 'overshoot': {
      // Anticipation / Back-out overshoot scaled by amplitude & damping
      const tension = 1.2 + amp * 2.4 * (1 - damp * 0.45);
      const s = t - 1;
      return 1 + s * s * ((tension + 1) * s + tension);
    }

    default:
      return t;
  }
}

export function sampleEasingCurve(
  curve: EasingCurve,
  steps = 64
): Array<{ t: number; v: number }> {
  const pts: Array<{ t: number; v: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push({ t, v: evaluateEasingCurve(t, curve) });
  }
  return pts;
}

export function sortKeyframes(kfs: Keyframe[]): Keyframe[] {
  return [...kfs].sort((a, b) => a.frame - b.frame);
}

/**
 * Maps a timeline frame into the keyed span [first, last] according to a loop mode.
 * Frames before the last keyframe (or with fewer than 2 keys) are returned untouched.
 */
export function applyLoopModeToFrame(
  frame: number,
  firstFrame: number,
  lastFrame: number,
  mode: LoopMode | undefined
): number {
  if (!mode || mode === 'none') return frame;
  const span = lastFrame - firstFrame;
  if (span <= 0 || frame <= lastFrame) return frame;
  const rel = frame - firstFrame;
  if (mode === 'loop') {
    return firstFrame + (rel % span);
  }
  if (mode === 'pingpong') {
    const cycle = rel % (span * 2);
    return firstFrame + (cycle <= span ? cycle : span * 2 - cycle);
  }
  // oscillate: smooth sinusoidal back-and-forth between first and last keyframe
  const phase = (rel / span) * Math.PI;
  return firstFrame + (span * (1 - Math.cos(phase))) / 2;
}

/**
 * Evaluates a single animated property track at `frame`.
 */
export function evaluatePropertyAtFrame(
  baseValue: number,
  keyframes: Keyframe[] | undefined,
  frame: number,
  loopMode?: LoopMode
): number {
  if (!keyframes || keyframes.length === 0) return baseValue;
  const sorted = sortKeyframes(keyframes);
  const last = sorted[sorted.length - 1];
  frame = applyLoopModeToFrame(frame, sorted[0].frame, last.frame, loopMode);
  if (frame <= sorted[0].frame) return sorted[0].value;
  if (frame >= last.frame) return last.value;

  for (let i = 0; i < sorted.length - 1; i++) {
    const k0 = sorted[i];
    const k1 = sorted[i + 1];
    if (frame >= k0.frame && frame <= k1.frame) {
      const span = k1.frame - k0.frame;
      if (span <= 0) return k1.value;
      const t = (frame - k0.frame) / span;
      const eased = evaluateEasingCurve(t, k0.easing ?? DEFAULT_EASING_CURVE);
      return k0.value + (k1.value - k0.value) * eased;
    }
  }
  return baseValue;
}

/**
 * For multi-clip sequence layers, returns the clip shown at `frame` (or null when between clips).
 */
export function getActiveLayerClip(layer: Layer, frame: number): LayerClip | null {
  if (!layer.clips || layer.clips.length === 0) return null;
  const f = Math.round(frame);
  for (const clip of layer.clips) {
    if (f >= clip.startFrame && f <= clip.endFrame) return clip;
  }
  return null;
}

/**
 * Raster asset displayed by a layer at a frame: the active clip's asset for sequence
 * layers, otherwise the layer's own assetId.
 */
export function getActiveAssetId(layer: Layer, frame: number): string | undefined {
  if (layer.clips && layer.clips.length > 0) return getActiveLayerClip(layer, frame)?.assetId;
  return layer.assetId;
}

/**
 * Whether a layer is visible at a frame according to its in/out duration bar.
 */
export function isLayerActiveAtFrame(layer: Layer, frame: number): boolean {
  const inF = layer.inFrame ?? 0;
  const outF = layer.outFrame ?? Number.POSITIVE_INFINITY;
  return frame >= inF && frame <= outF;
}

/**
 * Deterministic hash noise in [-1, 1] for smooth organic Wiggle/Shake without random flicker.
 */
function hash1D(n: number, seed: number): number {
  const x = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453123;
  return (x - Math.floor(x)) * 2 - 1;
}

function smoothNoise1D(x: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return hash1D(i, seed) * (1 - u) + hash1D(i + 1, seed) * u;
}

/**
 * Applies stackable non-destructive procedural motion modifiers on top of a transform.
 */
export function applyMotionModifiers(
  base: LayerTransform,
  modifiers: MotionModifier[] | undefined,
  frame: number,
  fps: number
): LayerTransform {
  if (!modifiers || modifiers.length === 0) return base;
  const timeSec = frame / Math.max(1, fps);

  let x = base.x;
  let y = base.y;
  let rotation = base.rotation;

  for (const mod of modifiers) {
    if (!mod.enabled) continue;
    if (mod.type === 'swing') {
      const phaseRad = (mod.phase * Math.PI) / 180;
      const wave = Math.sin(timeSec * Math.PI * 2 * mod.frequency + phaseRad);
      const mid = (mod.minAngle + mod.maxAngle) * 0.5;
      const half = (mod.maxAngle - mod.minAngle) * 0.5;
      rotation += mid + wave * half;
    } else if (mod.type === 'oscillate') {
      const phaseRad = (mod.phase * Math.PI) / 180;
      const wave = Math.sin(timeSec * Math.PI * 2 * mod.frequency + phaseRad);
      if (mod.axis === 'y' || mod.axis === 'both') {
        y += wave * mod.amplitude;
      }
      if (mod.axis === 'x' || mod.axis === 'both') {
        const waveX = Math.cos(timeSec * Math.PI * 2 * mod.frequency + phaseRad);
        x += (mod.axis === 'both' ? waveX : wave) * mod.amplitude;
      }
    } else if (mod.type === 'wiggle') {
      const sampleT = timeSec * Math.max(0.1, mod.frequency);
      x += smoothNoise1D(sampleT, mod.seed + 11) * mod.posAmplitude;
      y += smoothNoise1D(sampleT, mod.seed + 37) * mod.posAmplitude;
      rotation += smoothNoise1D(sampleT, mod.seed + 73) * mod.rotAmplitude;
    }
  }

  return {
    ...base,
    x: roundTo(x, 2),
    y: roundTo(y, 2),
    rotation: roundTo(rotation, 2),
  };
}

export function getLayerPropertyValue(
  layer: Layer,
  prop: AnimatableProperty
): number {
  if (prop === 'opacity') return layer.opacity;
  return layer.transform[prop] ?? 0;
}

/**
 * Evaluates a layer's effective transform & opacity at a given timeline frame,
 * combining keyframes and non-destructive procedural motion modifiers.
 */
export function evaluateLayerAtFrame(
  layer: Layer,
  frame: number,
  fps: number
): { transform: LayerTransform; opacity: number } {
  const kfs = layer.keyframes;
  const loops = layer.loopModes;
  const t = layer.transform;
  const ev = (prop: AnimatableProperty, base: number) =>
    evaluatePropertyAtFrame(base, kfs?.[prop], frame, loops?.[prop]);
  const keyframedTransform: LayerTransform = {
    x: ev('x', t.x),
    y: ev('y', t.y),
    scaleX: ev('scaleX', t.scaleX),
    scaleY: ev('scaleY', t.scaleY),
    rotation: ev('rotation', t.rotation),
    anchorX: ev('anchorX', t.anchorX),
    anchorY: ev('anchorY', t.anchorY),
  };
  if (t.skewX !== undefined || kfs?.skewX?.length) keyframedTransform.skewX = ev('skewX', t.skewX ?? 0);
  if (t.skewY !== undefined || kfs?.skewY?.length) keyframedTransform.skewY = ev('skewY', t.skewY ?? 0);

  const finalTransform = applyMotionModifiers(
    keyframedTransform,
    layer.modifiers,
    frame,
    fps
  );
  const finalOpacity = Math.max(
    0,
    Math.min(1, ev('opacity', layer.opacity))
  );

  return { transform: finalTransform, opacity: finalOpacity };
}

/**
 * Returns a new Layer array with every layer's transform & opacity evaluated at `frame`.
 * Safe to pass directly into `getLayerWorldMatrix` so parent-child rigs inherit animated motion!
 */
export function evaluateCompositionLayersAtFrame(
  layers: Layer[],
  frame: number,
  fps: number
): Layer[] {
  return layers.map((layer) => {
    const evaluated = evaluateLayerAtFrame(layer, frame, fps);
    return {
      ...layer,
      transform: evaluated.transform,
      opacity: evaluated.opacity,
    };
  });
}

export function getAllLayerKeyframeFrames(layer: Layer): number[] {
  const set = new Set<number>(layer.markers ?? []);
  if (layer.keyframes) {
    for (const track of Object.values(layer.keyframes)) {
      if (!track) continue;
      for (const kf of track) set.add(kf.frame);
    }
  }
  return Array.from(set).sort((a, b) => a - b);
}
