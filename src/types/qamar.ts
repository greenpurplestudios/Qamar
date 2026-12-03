export type FrameRate = 24 | 30 | 60;

export type LayerType = 'image' | 'paint' | 'shape' | 'group' | 'text';

export type ShapeKind = 'rectangle' | 'roundedRect' | 'ellipse' | 'crescent' | 'star';

export type ToolType =
  | 'select'
  | 'anchor'
  | 'brush'
  | 'eraser'
  | 'lasso'
  | 'eyedropper'
  | 'fill'
  | 'hand';

export type BlendModeType =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'add'
  | 'overlay'
  | 'soft-light';

export type AnimatableProperty =
  | 'x'
  | 'y'
  | 'scaleX'
  | 'scaleY'
  | 'rotation'
  | 'skewX'
  | 'skewY'
  | 'opacity'
  | 'anchorX'
  | 'anchorY';

/** Behaviour of a property track after its last keyframe */
export type LoopMode = 'none' | 'loop' | 'pingpong' | 'oscillate';

export type EasingKind =
  | 'linear'
  | 'cubicBezier'
  | 'bounce'
  | 'elastic'
  | 'sineWave'
  | 'overshoot';

export interface EasingCurve {
  kind: EasingKind;
  /** Cubic bezier control points [x1, y1, x2, y2] */
  bezier: [number, number, number, number];
  /** Wave / Bounce / Elastic oscillation count (1..8) */
  frequency: number;
  /** Wave / Bounce / Overshoot height intensity (0.1..2.0) */
  amplitude: number;
  /** Decay factor over time (0..1) */
  damping: number;
}

export interface Keyframe {
  id: string;
  frame: number;
  value: number;
  /** Easing curve governing interpolation from THIS keyframe to the NEXT keyframe */
  easing: EasingCurve;
}

export type LayerKeyframes = Partial<Record<AnimatableProperty, Keyframe[]>>;

export type MotionModifierType = 'swing' | 'oscillate' | 'wiggle';

export interface SwingModifier {
  id: string;
  type: 'swing';
  enabled: boolean;
  frequency: number; // cycles per second
  minAngle: number; // degrees
  maxAngle: number; // degrees
  phase: number; // 0..360 degrees
}

export interface OscillateModifier {
  id: string;
  type: 'oscillate';
  enabled: boolean;
  axis: 'y' | 'x' | 'both';
  frequency: number; // cycles per second
  amplitude: number; // pixels
  phase: number; // 0..360 degrees
}

export interface WiggleModifier {
  id: string;
  type: 'wiggle';
  enabled: boolean;
  frequency: number; // steps per second
  posAmplitude: number; // pixels
  rotAmplitude: number; // degrees
  seed: number;
}

export type MotionModifier = SwingModifier | OscillateModifier | WiggleModifier;

export type ShaderEffectType =
  | 'waveWarp'
  | 'glow'
  | 'chromaticAberration'
  | 'gaussianBlur'
  | 'motionBlur'
  | 'pixelate'
  | 'colorAdjust';

export interface ShaderEffect {
  id: string;
  type: ShaderEffectType;
  enabled: boolean;
  /** Numeric shader parameters (all animatable via keyframes) */
  params: Record<string, number>;
  /** Optional hex color (used by Glow / Outer Bloom) */
  color?: string;
  /** Optional per-parameter keyframe tracks */
  keyframes?: Record<string, Keyframe[]>;
  /**
   * Auto-Flow speed in cycles per second for continuous shaders (e.g. Wave Warp phase).
   * 0 / undefined = static. Added on top of keyframed values.
   */
  flowSpeed?: number;
}

/** Decoded-once audio media stored locally (IndexedDB + .json backups). */
export interface AudioSource {
  id: string;
  name: string;
  mimeType: string;
  /** WAV/MP3/etc. data URL */
  dataUrl: string;
  durationSec: number;
  /** Normalized waveform peaks (0..1) across the full source */
  peaks: number[];
  channels?: number;
}

/** A placed, trimmable, splittable audio clip on a timeline audio lane. */
export interface AudioClip {
  id: string;
  name: string;
  sourceId: string;
  /** Lane index (0 = first audio track) */
  track: number;
  /** Timeline start in frames */
  startFrame: number;
  /** Offset into the source where playback starts (trim-in), seconds */
  sourceInSec: number;
  /** Audible length in seconds */
  durationSec: number;
  /** 0..2 (0%–200%) */
  volume: number;
  muted: boolean;
  solo: boolean;
  fadeInSec: number;
  fadeOutSec: number;
}

/** One image/drawing segment of a multi-clip sequence layer row. */
export interface LayerClip {
  id: string;
  name: string;
  assetId: string;
  /** Inclusive start frame */
  startFrame: number;
  /** Inclusive end frame */
  endFrame: number;
}

/** @deprecated Single legacy audio track; migrated to audioSources/audioClips on load. */
export interface AudioTrack {
  id: string;
  name: string;
  mimeType: string;
  /** Data URL stored locally in IndexedDB and self-contained .json backups */
  dataUrl: string;
  durationSec: number;
  /** Precomputed normalized amplitude peaks (0..1) for crisp timeline waveform */
  peaks: number[];
  volume: number; // 0..1
  muted: boolean;
  offsetFrames: number;
}

export interface TextStyle {
  content: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: 400 | 600 | 700;
  letterSpacing: number;
  lineHeight: number; // multiplier e.g. 1.25
  align: 'left' | 'center' | 'right';
  fillColor: string;
  strokeColor: string;
  strokeWidth: number;
  shadowEnabled: boolean;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
}

export interface LayerTransform {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number; // degrees
  /** Horizontal skew in degrees (optional for backwards compatibility) */
  skewX?: number;
  /** Vertical skew in degrees (optional for backwards compatibility) */
  skewY?: number;
  anchorX: number; // local pixels from layer top-left
  anchorY: number; // local pixels from layer top-left
}

export interface Layer {
  id: string;
  name: string;
  type: LayerType;
  visible: boolean;
  locked: boolean;
  alphaLock: boolean;
  /** Phase 3 Clipping Mask: clips this layer to the alpha channel of the base layer directly below */
  clipToBelow?: boolean;
  /** Phase 3 Native PixiJS v8 Blend Mode */
  blendMode?: BlendModeType;
  opacity: number; // 0..1
  parentId: string | null;
  transform: LayerTransform;
  width: number;
  height: number;
  /** Asset ID in Project.assets (for 'image' and 'paint' layers) */
  assetId?: string;
  /** Shape properties (for 'shape' layers) */
  shapeKind?: ShapeKind;
  fillColor?: string;
  strokeColor?: string;
  strokeWidth?: number;
  cornerRadius?: number;
  /** Text properties (for 'text' layers) */
  textStyle?: TextStyle;
  /** Nested composition ID in Project.compositions (for 'group' layers) */
  compositionId?: string;
  /** UI state for expanding nested group layers in the Layers panel */
  expanded?: boolean;
  /** Legacy Phase 1 frame markers */
  markers?: number[];
  /** Phase 2 property keyframe tracks */
  keyframes?: LayerKeyframes;
  /** Phase 2 non-destructive procedural motion modifiers */
  modifiers?: MotionModifier[];
  /** Phase 3 animatable WebGL/GLSL shader effects */
  effects?: ShaderEffect[];
  /** Per-property loop behaviour after the last keyframe */
  loopModes?: Partial<Record<AnimatableProperty, LoopMode>>;
  /** First visible frame (inclusive). Defaults to 0. */
  inFrame?: number;
  /** Last visible frame (inclusive). Defaults to the project's last frame. */
  outFrame?: number;
  /** Multi-clip image/drawing sequence on this layer's row (overrides assetId per frame) */
  clips?: LayerClip[];
  /** OC Library character this layer was inserted from (set on the rig's root layers) */
  ocId?: string;
}

export interface Composition {
  id: string;
  name: string;
  width: number;
  height: number;
  /** Ordered back-to-front (index 0 = bottom layer, last = top layer) */
  layers: Layer[];
}

export interface RasterAsset {
  id: string;
  name: string;
  width: number;
  height: number;
  /** PNG data URL stored locally in IndexedDB and JSON backups */
  dataUrl: string;
}

export type BackgroundKind = 'solid' | 'transparent' | 'gradient' | 'image';

/** Scene background, editable at any time from the Background & Canvas settings. */
export interface ProjectBackground {
  kind: BackgroundKind;
  /** Solid fill (also the base under images that don't cover the frame) */
  color: string;
  gradientType: 'linear' | 'radial';
  gradientFrom: string;
  gradientTo: string;
  /** Linear gradient angle in degrees (0 = left → right, 90 = top → bottom) */
  gradientAngle: number;
  /** RasterAsset id (in Project.assets) for image backgrounds */
  imageAssetId?: string;
  imageFit: 'cover' | 'contain';
}

/** Reusable Original Character rig stored in the OC Library (IndexedDB `oc_library`). */
export interface OCCharacter {
  id: string;
  name: string;
  notes: string;
  tags: string[];
  palette: string[];
  thumbnailDataUrl?: string;
  /** Layers ordered back-to-front, parent links internal to the rig */
  layers: Layer[];
  assets: Record<string, RasterAsset>;
  /** Nested group compositions used by the rig */
  compositions: Record<string, Composition>;
  /** Size of the composition the rig was saved from */
  sourceWidth: number;
  sourceHeight: number;
  createdAt: number;
  updatedAt: number;
}

/** Marks a project as an OC Library Character Builder draft (hidden from Project History). */
export interface CharacterBuilderMeta {
  /** Library character being edited (null = creating a new character) */
  ocId: string | null;
  name: string;
  notes: string;
  tags: string[];
  palette: string[];
  /** Project to reopen after saving/leaving the builder (null = back to the hub) */
  returnProjectId: string | null;
}

export interface Project {
  id: string;
  schemaVersion: 1 | 2 | 3;
  name: string;
  width: number;
  height: number;
  fps: FrameRate;
  durationFrames: number;
  backgroundColor: string;
  transparentBackground: boolean;
  /** Rich background (solid / transparent / gradient / image). Overrides the two legacy fields. */
  background?: ProjectBackground;
  /** Present only on Character Builder drafts */
  characterBuilder?: CharacterBuilderMeta;
  rootCompositionId: string;
  compositions: Record<string, Composition>;
  assets: Record<string, RasterAsset>;
  /** @deprecated Phase 3 single audio track (migrated to audioSources/audioClips) */
  audioTrack?: AudioTrack | null;
  /** Multi-track audio media */
  audioSources?: Record<string, AudioSource>;
  /** Multi-track audio clips placed on lanes */
  audioClips?: AudioClip[];
  /** Phase 3 timeline beat-sync marker frames */
  beatMarkers?: number[];
  createdAt: number;
  updatedAt: number;
  thumbnailDataUrl?: string;
}

export interface ProjectSummary {
  id: string;
  name: string;
  width: number;
  height: number;
  fps: FrameRate;
  transparentBackground: boolean;
  backgroundColor: string;
  layerCount: number;
  updatedAt: number;
  createdAt: number;
  thumbnailDataUrl?: string;
}

export interface NewProjectConfig {
  name: string;
  width: number;
  height: number;
  fps: FrameRate;
  backgroundColor: string;
  transparentBackground: boolean;
}

export interface BrushSettings {
  color: string;
  size: number;
  opacity: number; // 0.05..1
}

export interface ViewportTransform {
  x: number;
  y: number;
  zoom: number;
  rotation: number; // degrees
}

export interface HistorySnapshot {
  compositions: Record<string, Composition>;
  assets: Record<string, RasterAsset>;
  beatMarkers?: number[];
  audioClips?: AudioClip[];
  selectedLayerId: string | null;
  compositionStack: string[];
  label: string;
}

export interface SelectedKeyframeRef {
  layerId: string;
  /** AnimatableProperty for layer transform tracks, or param key when effectId is set */
  property: AnimatableProperty | string;
  /** Present when editing an animatable WebGL shader effect parameter keyframe */
  effectId?: string;
  keyframeId: string;
}
