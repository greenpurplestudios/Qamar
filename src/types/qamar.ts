export type FrameRate = 24 | 30 | 60;

export type LayerType = 'image' | 'paint' | 'shape' | 'group' | 'text';

export type ShapeKind = 'rectangle' | 'roundedRect' | 'ellipse' | 'crescent' | 'star';

export type ToolType = 'select' | 'anchor' | 'brush' | 'eraser' | 'hand';

export type AnimatableProperty =
  | 'x'
  | 'y'
  | 'scaleX'
  | 'scaleY'
  | 'rotation'
  | 'opacity'
  | 'anchorX'
  | 'anchorY';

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

export interface Project {
  id: string;
  schemaVersion: 1 | 2;
  name: string;
  width: number;
  height: number;
  fps: FrameRate;
  durationFrames: number;
  backgroundColor: string;
  transparentBackground: boolean;
  rootCompositionId: string;
  compositions: Record<string, Composition>;
  assets: Record<string, RasterAsset>;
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
  selectedLayerId: string | null;
  compositionStack: string[];
  label: string;
}

export interface SelectedKeyframeRef {
  layerId: string;
  property: AnimatableProperty;
  keyframeId: string;
}
