import type {
  AnimatableProperty,
  AudioClip,
  AudioSource,
  AudioTrack,
  BackgroundKind,
  BlendModeType,
  CharacterBuilderMeta,
  Composition,
  EasingCurve,
  EasingKind,
  FrameRate,
  Keyframe,
  Layer,
  LayerClip,
  LayerKeyframes,
  LoopMode,
  MotionModifier,
  OCCharacter,
  Project,
  ProjectBackground,
  RasterAsset,
  ShaderEffect,
  ShaderEffectType,
  TextStyle,
} from '../types/qamar';
import { ANIMATABLE_PROPERTIES, DEFAULT_EASING_CURVE } from '../engine/animationEvaluator';
import { DEFAULT_TEXT_STYLE } from '../engine/textRenderer';
import { SHADER_EFFECT_CATALOG } from '../engine/shaderFilters';

export interface ProjectBackupFile {
  format: 'qamar-project-backup';
  version: 1 | 2 | 3;
  exportedAt: number;
  project: Project;
}

const VALID_FPS: readonly FrameRate[] = [24, 30, 60];
const VALID_LAYER_TYPES = new Set(['image', 'paint', 'shape', 'group', 'text']);
const VALID_BLEND_MODES = new Set<BlendModeType>([
  'normal',
  'multiply',
  'screen',
  'add',
  'overlay',
  'soft-light',
]);
const VALID_SHADER_TYPES = new Set<ShaderEffectType>([
  'waveWarp',
  'glow',
  'chromaticAberration',
  'gaussianBlur',
  'motionBlur',
  'pixelate',
  'colorAdjust',
]);
const VALID_EASING_KINDS = new Set<EasingKind>([
  'linear',
  'cubicBezier',
  'bounce',
  'elastic',
  'sineWave',
  'overshoot',
]);

export function serializeProjectToJson(project: Project): string {
  const payload: ProjectBackupFile = {
    format: 'qamar-project-backup',
    version: 3,
    exportedAt: Date.now(),
    project,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseProjectFromJson(rawJson: string): Project {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Invalid JSON file. Please choose a valid Qamar .json backup.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Backup file is empty or corrupted.');
  }

  const record = parsed as Record<string, unknown>;
  const candidate =
    record.format === 'qamar-project-backup' && record.project
      ? (record.project as Record<string, unknown>)
      : record;

  return validateProjectObject(candidate);
}

export function validateProjectObject(obj: Record<string, unknown>): Project {
  if (typeof obj.name !== 'string' || obj.name.trim().length === 0) {
    throw new Error('Project backup is missing a valid project name.');
  }

  const width = Number(obj.width);
  const height = Number(obj.height);
  if (!Number.isFinite(width) || width < 64 || width > 4096) {
    throw new Error('Project width must be between 64 and 4096 pixels.');
  }
  if (!Number.isFinite(height) || height < 64 || height > 4096) {
    throw new Error('Project height must be between 64 and 4096 pixels.');
  }

  const fps = Number(obj.fps) as FrameRate;
  if (!VALID_FPS.includes(fps)) {
    throw new Error('Project frame rate must be 24, 30, or 60 FPS.');
  }

  const rootCompositionId =
    typeof obj.rootCompositionId === 'string' ? obj.rootCompositionId : '';
  if (!rootCompositionId) {
    throw new Error('Project backup is missing rootCompositionId.');
  }

  const rawComps = obj.compositions;
  if (!rawComps || typeof rawComps !== 'object' || Array.isArray(rawComps)) {
    throw new Error('Project backup is missing compositions.');
  }

  const compositions: Record<string, Composition> = {};
  for (const [compId, rawComp] of Object.entries(rawComps as Record<string, unknown>)) {
    compositions[compId] = validateComposition(compId, rawComp, width, height);
  }

  if (!compositions[rootCompositionId]) {
    throw new Error('Root composition was not found in project compositions.');
  }

  const assets = validateAssets(obj.assets, width, height);

  const now = Date.now();
  return {
    id: typeof obj.id === 'string' && obj.id ? obj.id : `proj_${now}`,
    schemaVersion: 3,
    name: obj.name.trim(),
    width: Math.round(width),
    height: Math.round(height),
    fps,
    durationFrames: Math.max(1, Math.round(Number(obj.durationFrames) || fps * 4)),
    backgroundColor: typeof obj.backgroundColor === 'string' ? obj.backgroundColor : '#0B0F19',
    transparentBackground: Boolean(obj.transparentBackground),
    background: validateBackground(obj.background, assets),
    characterBuilder: validateCharacterBuilder(obj.characterBuilder),
    rootCompositionId,
    compositions,
    assets,
    ...validateAudio(obj, fps),
    beatMarkers: validateBeatMarkers(obj.beatMarkers),
    createdAt: Number(obj.createdAt) || now,
    updatedAt: Number(obj.updatedAt) || now,
    thumbnailDataUrl:
      typeof obj.thumbnailDataUrl === 'string' && obj.thumbnailDataUrl.startsWith('data:image/')
        ? obj.thumbnailDataUrl
        : undefined,
  };
}

function validateComposition(
  compId: string,
  rawComp: unknown,
  fallbackW: number,
  fallbackH: number
): Composition {
  if (!rawComp || typeof rawComp !== 'object') {
    throw new Error(`Invalid composition: ${compId}`);
  }
  const c = rawComp as Record<string, unknown>;
  const layers: Layer[] = Array.isArray(c.layers)
    ? c.layers.map((rawLayer, index) => validateLayer(rawLayer, index))
    : [];

  return {
    id: typeof c.id === 'string' ? c.id : compId,
    name: typeof c.name === 'string' && c.name ? c.name : 'Composition',
    width: Math.max(64, Math.round(Number(c.width) || fallbackW)),
    height: Math.max(64, Math.round(Number(c.height) || fallbackH)),
    layers,
  };
}

function validateEasing(raw: unknown): EasingCurve {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_EASING_CURVE };
  const e = raw as Record<string, unknown>;
  const kind: EasingKind =
    typeof e.kind === 'string' && VALID_EASING_KINDS.has(e.kind as EasingKind)
      ? (e.kind as EasingKind)
      : 'cubicBezier';
  const b = Array.isArray(e.bezier) && e.bezier.length === 4
    ? ([
        Number(e.bezier[0]) || 0.42,
        Number(e.bezier[1]) || 0,
        Number(e.bezier[2]) || 0.58,
        Number(e.bezier[3]) || 1,
      ] as [number, number, number, number])
    : ([...DEFAULT_EASING_CURVE.bezier] as [number, number, number, number]);

  return {
    kind,
    bezier: b,
    frequency: Number.isFinite(Number(e.frequency)) ? Number(e.frequency) : 2,
    amplitude: Number.isFinite(Number(e.amplitude)) ? Number(e.amplitude) : 0.65,
    damping: Number.isFinite(Number(e.damping)) ? Number(e.damping) : 0.35,
  };
}

function validateKeyframes(raw: unknown): LayerKeyframes | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const result: LayerKeyframes = {};
  const record = raw as Record<string, unknown>;
  let hasAny = false;

  for (const prop of ANIMATABLE_PROPERTIES) {
    const arr = record[prop];
    if (!Array.isArray(arr) || arr.length === 0) continue;
    const validTrack: Keyframe[] = [];
    arr.forEach((item, idx) => {
      if (!item || typeof item !== 'object') return;
      const k = item as Record<string, unknown>;
      const frame = Number(k.frame);
      const value = Number(k.value);
      if (!Number.isFinite(frame) || !Number.isFinite(value)) return;
      validTrack.push({
        id: typeof k.id === 'string' && k.id ? k.id : `kf_${prop}_${idx}`,
        frame: Math.max(0, Math.round(frame)),
        value,
        easing: validateEasing(k.easing),
      });
    });
    if (validTrack.length > 0) {
      validTrack.sort((a, b) => a.frame - b.frame);
      result[prop as AnimatableProperty] = validTrack;
      hasAny = true;
    }
  }
  return hasAny ? result : undefined;
}

function validateModifiers(raw: unknown): MotionModifier[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const list: MotionModifier[] = [];
  raw.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const m = item as Record<string, unknown>;
    const id = typeof m.id === 'string' && m.id ? m.id : `mod_${idx}`;
    const enabled = m.enabled !== false;
    if (m.type === 'swing') {
      list.push({
        id,
        type: 'swing',
        enabled,
        frequency: Number.isFinite(Number(m.frequency)) ? Number(m.frequency) : 1,
        minAngle: Number.isFinite(Number(m.minAngle)) ? Number(m.minAngle) : -15,
        maxAngle: Number.isFinite(Number(m.maxAngle)) ? Number(m.maxAngle) : 15,
        phase: Number.isFinite(Number(m.phase)) ? Number(m.phase) : 0,
      });
    } else if (m.type === 'oscillate') {
      const axis = m.axis === 'x' || m.axis === 'both' ? m.axis : 'y';
      list.push({
        id,
        type: 'oscillate',
        enabled,
        axis,
        frequency: Number.isFinite(Number(m.frequency)) ? Number(m.frequency) : 0.8,
        amplitude: Number.isFinite(Number(m.amplitude)) ? Number(m.amplitude) : 18,
        phase: Number.isFinite(Number(m.phase)) ? Number(m.phase) : 0,
      });
    } else if (m.type === 'wiggle') {
      list.push({
        id,
        type: 'wiggle',
        enabled,
        frequency: Number.isFinite(Number(m.frequency)) ? Number(m.frequency) : 4,
        posAmplitude: Number.isFinite(Number(m.posAmplitude)) ? Number(m.posAmplitude) : 8,
        rotAmplitude: Number.isFinite(Number(m.rotAmplitude)) ? Number(m.rotAmplitude) : 3,
        seed: Number.isFinite(Number(m.seed)) ? Number(m.seed) : 1,
      });
    }
  });
  return list.length > 0 ? list : undefined;
}

function validateTextStyle(raw: unknown): TextStyle | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const t = raw as Record<string, unknown>;
  return {
    content: typeof t.content === 'string' ? t.content : DEFAULT_TEXT_STYLE.content,
    fontFamily: typeof t.fontFamily === 'string' ? t.fontFamily : DEFAULT_TEXT_STYLE.fontFamily,
    fontSize: Math.max(8, Math.min(400, Number(t.fontSize) || DEFAULT_TEXT_STYLE.fontSize)),
    fontWeight: t.fontWeight === 400 || t.fontWeight === 600 || t.fontWeight === 700 ? t.fontWeight : 700,
    letterSpacing: Number.isFinite(Number(t.letterSpacing)) ? Number(t.letterSpacing) : 0,
    lineHeight: Number.isFinite(Number(t.lineHeight)) ? Number(t.lineHeight) : 1.25,
    align: t.align === 'left' || t.align === 'right' ? t.align : 'center',
    fillColor: typeof t.fillColor === 'string' ? t.fillColor : DEFAULT_TEXT_STYLE.fillColor,
    strokeColor: typeof t.strokeColor === 'string' ? t.strokeColor : DEFAULT_TEXT_STYLE.strokeColor,
    strokeWidth: Math.max(0, Number(t.strokeWidth) || 0),
    shadowEnabled: Boolean(t.shadowEnabled),
    shadowColor: typeof t.shadowColor === 'string' ? t.shadowColor : DEFAULT_TEXT_STYLE.shadowColor,
    shadowBlur: Math.max(0, Number(t.shadowBlur) || 0),
    shadowOffsetX: Number.isFinite(Number(t.shadowOffsetX)) ? Number(t.shadowOffsetX) : 0,
    shadowOffsetY: Number.isFinite(Number(t.shadowOffsetY)) ? Number(t.shadowOffsetY) : 6,
  };
}

function validateAudioTrack(raw: unknown): AudioTrack | null | undefined {
  if (raw === null || raw === undefined) return raw === null ? null : undefined;
  if (typeof raw !== 'object') return undefined;
  const a = raw as Record<string, unknown>;
  if (typeof a.dataUrl !== 'string' || !a.dataUrl.startsWith('data:audio/')) {
    return undefined;
  }
  const peaks = Array.isArray(a.peaks)
    ? a.peaks
        .map((n) => Number(n))
        .filter((n) => Number.isFinite(n))
        .map((n) => Math.max(0, Math.min(1, n)))
    : [];
  return {
    id: typeof a.id === 'string' && a.id ? a.id : `audio_${Date.now()}`,
    name: typeof a.name === 'string' && a.name ? a.name : 'Audio Track',
    mimeType: typeof a.mimeType === 'string' && a.mimeType ? a.mimeType : 'audio/mpeg',
    dataUrl: a.dataUrl,
    durationSec: Math.max(0, Number(a.durationSec) || 0),
    peaks,
    volume: clamp01(typeof a.volume === 'number' ? a.volume : 0.85),
    muted: Boolean(a.muted),
    offsetFrames: Math.max(0, Math.round(Number(a.offsetFrames) || 0)),
  };
}

function validateBeatMarkers(raw: unknown): number[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const unique = new Set<number>();
  for (const item of raw) {
    const n = Number(item);
    if (Number.isFinite(n) && n >= 0) {
      unique.add(Math.round(n));
    }
  }
  return Array.from(unique).sort((a, b) => a - b);
}

function validateShaderEffects(raw: unknown): ShaderEffect[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const list: ShaderEffect[] = [];

  raw.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const e = item as Record<string, unknown>;
    if (typeof e.type !== 'string' || !VALID_SHADER_TYPES.has(e.type as ShaderEffectType)) {
      return;
    }
    const type = e.type as ShaderEffectType;
    const meta = SHADER_EFFECT_CATALOG[type];
    const rawParams =
      e.params && typeof e.params === 'object' && !Array.isArray(e.params)
        ? (e.params as Record<string, unknown>)
        : {};
    const params: Record<string, number> = {};
    for (const spec of meta.params) {
      const val = Number(rawParams[spec.key]);
      params[spec.key] = Number.isFinite(val)
        ? Math.max(spec.min, Math.min(spec.max, val))
        : spec.defaultValue;
    }

    let keyframes: Record<string, Keyframe[]> | undefined;
    if (e.keyframes && typeof e.keyframes === 'object' && !Array.isArray(e.keyframes)) {
      const kfMap: Record<string, Keyframe[]> = {};
      let hasAny = false;
      for (const spec of meta.params) {
        const arr = (e.keyframes as Record<string, unknown>)[spec.key];
        if (!Array.isArray(arr) || arr.length === 0) continue;
        const validTrack: Keyframe[] = [];
        arr.forEach((kfItem, kIdx) => {
          if (!kfItem || typeof kfItem !== 'object') return;
          const k = kfItem as Record<string, unknown>;
          const frame = Number(k.frame);
          const value = Number(k.value);
          if (!Number.isFinite(frame) || !Number.isFinite(value)) return;
          validTrack.push({
            id: typeof k.id === 'string' && k.id ? k.id : `kf_fx_${idx}_${spec.key}_${kIdx}`,
            frame: Math.max(0, Math.round(frame)),
            value: Math.max(spec.min, Math.min(spec.max, value)),
            easing: validateEasing(k.easing),
          });
        });
        if (validTrack.length > 0) {
          validTrack.sort((a, b) => a.frame - b.frame);
          kfMap[spec.key] = validTrack;
          hasAny = true;
        }
      }
      if (hasAny) keyframes = kfMap;
    }

    list.push({
      id: typeof e.id === 'string' && e.id ? e.id : `fx_${idx}`,
      type,
      enabled: e.enabled !== false,
      params,
      color:
        meta.hasColor
          ? typeof e.color === 'string'
            ? e.color
            : meta.defaultColor
          : undefined,
      keyframes,
      flowSpeed:
        Number.isFinite(Number(e.flowSpeed)) && Number(e.flowSpeed) !== 0
          ? Math.max(-10, Math.min(10, Number(e.flowSpeed)))
          : undefined,
    });
  });

  return list.length > 0 ? list : undefined;
}

function validateLayer(rawLayer: unknown, index: number): Layer {
  if (!rawLayer || typeof rawLayer !== 'object') {
    throw new Error(`Invalid layer at index ${index}`);
  }
  const l = rawLayer as Record<string, unknown>;
  const type = typeof l.type === 'string' && VALID_LAYER_TYPES.has(l.type) ? l.type : 'shape';
  const width = Math.max(1, Number(l.width) || 200);
  const height = Math.max(1, Number(l.height) || 200);
  const t = (l.transform && typeof l.transform === 'object'
    ? (l.transform as Record<string, unknown>)
    : {}) as Record<string, unknown>;
  const blendMode: BlendModeType | undefined =
    typeof l.blendMode === 'string' && VALID_BLEND_MODES.has(l.blendMode as BlendModeType)
      ? (l.blendMode as BlendModeType)
      : undefined;

  return {
    id: typeof l.id === 'string' && l.id ? l.id : `layer_${index}`,
    name: typeof l.name === 'string' && l.name ? l.name : `Layer ${index + 1}`,
    type: type as Layer['type'],
    visible: l.visible !== false,
    locked: Boolean(l.locked),
    alphaLock: Boolean(l.alphaLock),
    clipToBelow: Boolean(l.clipToBelow),
    blendMode: blendMode ?? 'normal',
    opacity: clamp01(typeof l.opacity === 'number' ? l.opacity : 1),
    parentId: typeof l.parentId === 'string' ? l.parentId : null,
    width,
    height,
    transform: {
      x: Number.isFinite(Number(t.x)) ? Number(t.x) : 0,
      y: Number.isFinite(Number(t.y)) ? Number(t.y) : 0,
      scaleX: Number.isFinite(Number(t.scaleX)) ? Number(t.scaleX) : 1,
      scaleY: Number.isFinite(Number(t.scaleY)) ? Number(t.scaleY) : 1,
      rotation: Number.isFinite(Number(t.rotation)) ? Number(t.rotation) : 0,
      anchorX: Number.isFinite(Number(t.anchorX)) ? Number(t.anchorX) : width / 2,
      anchorY: Number.isFinite(Number(t.anchorY)) ? Number(t.anchorY) : height / 2,
      ...(Number.isFinite(Number(t.skewX)) && t.skewX !== undefined ? { skewX: Number(t.skewX) } : {}),
      ...(Number.isFinite(Number(t.skewY)) && t.skewY !== undefined ? { skewY: Number(t.skewY) } : {}),
    },
    assetId: typeof l.assetId === 'string' ? l.assetId : undefined,
    shapeKind: typeof l.shapeKind === 'string' ? (l.shapeKind as Layer['shapeKind']) : undefined,
    fillColor: typeof l.fillColor === 'string' ? l.fillColor : undefined,
    strokeColor: typeof l.strokeColor === 'string' ? l.strokeColor : undefined,
    strokeWidth: typeof l.strokeWidth === 'number' ? l.strokeWidth : undefined,
    cornerRadius: typeof l.cornerRadius === 'number' ? l.cornerRadius : undefined,
    textStyle: type === 'text' ? validateTextStyle(l.textStyle) ?? { ...DEFAULT_TEXT_STYLE } : undefined,
    compositionId: typeof l.compositionId === 'string' ? l.compositionId : undefined,
    expanded: Boolean(l.expanded),
    markers: Array.isArray(l.markers)
      ? l.markers.filter((m): m is number => typeof m === 'number' && Number.isFinite(m))
      : undefined,
    keyframes: validateKeyframes(l.keyframes),
    modifiers: validateModifiers(l.modifiers),
    effects: validateShaderEffects(l.effects),
    loopModes: validateLoopModes(l.loopModes),
    inFrame: validateFrameNumber(l.inFrame),
    outFrame: validateFrameNumber(l.outFrame),
    clips: validateLayerClips(l.clips),
    ocId: typeof l.ocId === 'string' && l.ocId ? l.ocId : undefined,
  };
}

function validateLayerClips(raw: unknown): LayerClip[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const clips: LayerClip[] = [];
  raw.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const c = item as Record<string, unknown>;
    if (typeof c.assetId !== 'string' || !c.assetId) return;
    const start = Math.max(0, Math.round(Number(c.startFrame) || 0));
    const end = Math.max(start, Math.round(Number(c.endFrame) || start));
    clips.push({
      id: typeof c.id === 'string' && c.id ? c.id : `clip_${idx}`,
      name: typeof c.name === 'string' && c.name ? c.name : `Clip ${idx + 1}`,
      assetId: c.assetId,
      startFrame: start,
      endFrame: end,
    });
  });
  clips.sort((a, b) => a.startFrame - b.startFrame);
  return clips.length > 0 ? clips : undefined;
}

function validateAudioSource(id: string, raw: unknown): AudioSource | null {
  if (!raw || typeof raw !== 'object') return null;
  const a = raw as Record<string, unknown>;
  if (typeof a.dataUrl !== 'string' || !a.dataUrl.startsWith('data:')) return null;
  const peaks = Array.isArray(a.peaks)
    ? a.peaks
        .map((n) => Number(n))
        .filter((n) => Number.isFinite(n))
        .map((n) => Math.max(0, Math.min(1, n)))
    : [];
  return {
    id: typeof a.id === 'string' && a.id ? a.id : id,
    name: typeof a.name === 'string' && a.name ? a.name : 'Audio',
    mimeType: typeof a.mimeType === 'string' && a.mimeType ? a.mimeType : 'audio/mpeg',
    dataUrl: a.dataUrl,
    durationSec: Math.max(0, Number(a.durationSec) || 0),
    peaks,
    channels: Number.isFinite(Number(a.channels)) ? Math.max(1, Math.round(Number(a.channels))) : undefined,
  };
}

function validateAudioClip(raw: unknown, idx: number, sources: Record<string, AudioSource>): AudioClip | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  const sourceId = typeof c.sourceId === 'string' ? c.sourceId : '';
  const source = sources[sourceId];
  if (!source) return null;
  const num = (v: unknown, fallback: number) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
  const sourceInSec = Math.max(0, Math.min(source.durationSec, num(c.sourceInSec, 0)));
  const durationSec = Math.max(0.01, Math.min(source.durationSec - sourceInSec || 0.01, num(c.durationSec, source.durationSec)));
  return {
    id: typeof c.id === 'string' && c.id ? c.id : `aclip_${idx}`,
    name: typeof c.name === 'string' && c.name ? c.name : source.name,
    sourceId,
    track: Math.max(0, Math.round(num(c.track, 0))),
    startFrame: Math.max(0, Math.round(num(c.startFrame, 0))),
    sourceInSec,
    durationSec,
    volume: Math.max(0, Math.min(2, num(c.volume, 1))),
    muted: Boolean(c.muted),
    solo: Boolean(c.solo),
    fadeInSec: Math.max(0, num(c.fadeInSec, 0)),
    fadeOutSec: Math.max(0, num(c.fadeOutSec, 0)),
  };
}

/**
 * Validates multi-track audio and migrates the legacy single `audioTrack` into
 * one AudioSource + one AudioClip on lane 0.
 */
function validateAudio(
  obj: Record<string, unknown>,
  _fps: number
): { audioSources?: Record<string, AudioSource>; audioClips?: AudioClip[] } {
  const sources: Record<string, AudioSource> = {};
  if (obj.audioSources && typeof obj.audioSources === 'object' && !Array.isArray(obj.audioSources)) {
    for (const [id, raw] of Object.entries(obj.audioSources as Record<string, unknown>)) {
      const src = validateAudioSource(id, raw);
      if (src) sources[src.id] = src;
    }
  }
  const clips: AudioClip[] = [];
  if (Array.isArray(obj.audioClips)) {
    obj.audioClips.forEach((raw, idx) => {
      const clip = validateAudioClip(raw, idx, sources);
      if (clip) clips.push(clip);
    });
  }

  const legacy = validateAudioTrack(obj.audioTrack);
  if (legacy && clips.length === 0) {
    sources[legacy.id] = {
      id: legacy.id,
      name: legacy.name,
      mimeType: legacy.mimeType,
      dataUrl: legacy.dataUrl,
      durationSec: legacy.durationSec,
      peaks: legacy.peaks,
    };
    clips.push({
      id: `aclip_${legacy.id}`,
      name: legacy.name,
      sourceId: legacy.id,
      track: 0,
      startFrame: legacy.offsetFrames,
      sourceInSec: 0,
      durationSec: Math.max(0.01, legacy.durationSec),
      volume: Math.max(0, Math.min(2, legacy.volume)),
      muted: legacy.muted,
      solo: false,
      fadeInSec: 0,
      fadeOutSec: 0,
    });
  }

  return {
    audioSources: Object.keys(sources).length > 0 ? sources : undefined,
    audioClips: clips.length > 0 ? clips : undefined,
  };
}

const VALID_LOOP_MODES = new Set<LoopMode>(['none', 'loop', 'pingpong', 'oscillate']);

function validateLoopModes(raw: unknown): Layer['loopModes'] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const record = raw as Record<string, unknown>;
  const result: NonNullable<Layer['loopModes']> = {};
  let hasAny = false;
  for (const prop of ANIMATABLE_PROPERTIES) {
    const mode = record[prop];
    if (typeof mode === 'string' && VALID_LOOP_MODES.has(mode as LoopMode) && mode !== 'none') {
      result[prop] = mode as LoopMode;
      hasAny = true;
    }
  }
  return hasAny ? result : undefined;
}

function validateFrameNumber(raw: unknown): number | undefined {
  const n = Number(raw);
  if (raw === undefined || raw === null || !Number.isFinite(n)) return undefined;
  return Math.max(0, Math.round(n));
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 1;
  return Math.max(0, Math.min(1, n));
}

export function countAllLayers(project: Project): number {
  let count = 0;
  for (const comp of Object.values(project.compositions)) {
    count += comp.layers.length;
  }
  return count;
}

/**
 * In-place upgrade for projects read straight from IndexedDB (no full validation):
 * migrates the legacy single `audioTrack` into multi-track `audioSources` / `audioClips`.
 */
export function migrateStoredProject(project: Project): Project {
  if (project.audioTrack && !(project.audioClips && project.audioClips.length > 0)) {
    const migrated = validateAudio(project as unknown as Record<string, unknown>, project.fps);
    const { audioTrack: _legacy, ...rest } = project;
    void _legacy;
    return { ...rest, ...migrated };
  }
  return project;
}

/** Orders project summaries by a saved custom order; unknown (new) projects come first by recency. */
export function applyProjectOrder<T extends { id: string; updatedAt: number }>(items: T[], order: string[]): T[] {
  const pos = new Map(order.map((id, i) => [id, i]));
  const known = items.filter((p) => pos.has(p.id)).sort((a, b) => pos.get(a.id)! - pos.get(b.id)!);
  const fresh = items.filter((p) => !pos.has(p.id)).sort((a, b) => b.updatedAt - a.updatedAt);
  return [...fresh, ...known];
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

/** Validates the rich scene background; drops image backgrounds whose asset is missing. */
export function validateBackground(
  raw: unknown,
  assets: Record<string, RasterAsset>
): ProjectBackground | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const b = raw as Record<string, unknown>;
  const kinds: BackgroundKind[] = ['solid', 'transparent', 'gradient', 'image'];
  let kind: BackgroundKind = kinds.includes(b.kind as BackgroundKind) ? (b.kind as BackgroundKind) : 'solid';
  const color = (v: unknown, fallback: string) => (typeof v === 'string' && HEX_RE.test(v) ? v : fallback);
  const imageAssetId = typeof b.imageAssetId === 'string' && assets[b.imageAssetId] ? b.imageAssetId : undefined;
  if (kind === 'image' && !imageAssetId) kind = 'solid';
  return {
    kind,
    color: color(b.color, '#070A10'),
    gradientType: b.gradientType === 'radial' ? 'radial' : 'linear',
    gradientFrom: color(b.gradientFrom, '#141C2B'),
    gradientTo: color(b.gradientTo, '#8B5CF6'),
    gradientAngle: Number.isFinite(Number(b.gradientAngle)) ? ((Number(b.gradientAngle) % 360) + 360) % 360 : 90,
    imageAssetId,
    imageFit: b.imageFit === 'contain' ? 'contain' : 'cover',
  };
}

/** Keeps only well-formed image assets. */
export function validateAssets(raw: unknown, fallbackW: number, fallbackH: number): Record<string, RasterAsset> {
  const assets: Record<string, RasterAsset> = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [assetId, rawAsset] of Object.entries(raw as Record<string, unknown>)) {
      if (rawAsset && typeof rawAsset === 'object') {
        const a = rawAsset as Record<string, unknown>;
        if (typeof a.dataUrl === 'string' && a.dataUrl.startsWith('data:image/')) {
          assets[assetId] = {
            id: typeof a.id === 'string' ? a.id : assetId,
            name: typeof a.name === 'string' ? a.name : 'Asset',
            width: Math.max(1, Number(a.width) || fallbackW),
            height: Math.max(1, Number(a.height) || fallbackH),
            dataUrl: a.dataUrl,
          };
        }
      }
    }
  }
  return assets;
}

export interface OCBackupFile {
  format: 'qamar-oc';
  version: 1;
  exportedAt: number;
  character: OCCharacter;
}

export function serializeOCToJson(character: OCCharacter): string {
  const file: OCBackupFile = { format: 'qamar-oc', version: 1, exportedAt: Date.now(), character };
  return JSON.stringify(file);
}

/** Validates an OC Library character (from IndexedDB or an imported .oc.qamar.json). */
export function validateOCCharacter(raw: unknown): OCCharacter {
  const wrapper = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  const obj = (wrapper && wrapper.format === 'qamar-oc' ? wrapper.character : raw) as Record<string, unknown> | null;
  if (!obj || typeof obj !== 'object') throw new Error('This file is not a Qamar character.');
  const sourceWidth = Math.max(64, Math.round(Number(obj.sourceWidth) || 1080));
  const sourceHeight = Math.max(64, Math.round(Number(obj.sourceHeight) || 1080));
  if (!Array.isArray(obj.layers) || obj.layers.length === 0) throw new Error('This character has no layers.');
  const layers = obj.layers.map((l, i) => validateLayer(l, i));
  const compositions: Record<string, Composition> = {};
  if (obj.compositions && typeof obj.compositions === 'object' && !Array.isArray(obj.compositions)) {
    for (const [id, c] of Object.entries(obj.compositions as Record<string, unknown>)) {
      compositions[id] = validateComposition(id, c, sourceWidth, sourceHeight);
    }
  }
  const now = Date.now();
  const strList = (v: unknown, max: number) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim()).slice(0, max) : [];
  return {
    id: typeof obj.id === 'string' && obj.id ? obj.id : `oc_${now.toString(36)}`,
    name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim().slice(0, 80) : 'Character',
    notes: typeof obj.notes === 'string' ? obj.notes.slice(0, 4000) : '',
    tags: strList(obj.tags, 20),
    palette: strList(obj.palette, 16).filter((c) => /^#[0-9a-fA-F]{6}$/.test(c)).map((c) => c.toUpperCase()),
    thumbnailDataUrl:
      typeof obj.thumbnailDataUrl === 'string' && obj.thumbnailDataUrl.startsWith('data:image/') ? obj.thumbnailDataUrl : undefined,
    layers,
    assets: validateAssets(obj.assets, sourceWidth, sourceHeight),
    compositions,
    sourceWidth,
    sourceHeight,
    createdAt: Number(obj.createdAt) || now,
    updatedAt: Number(obj.updatedAt) || now,
  };
}

/** Validates Character Builder draft metadata. */
export function validateCharacterBuilder(raw: unknown): CharacterBuilderMeta | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const b = raw as Record<string, unknown>;
  const strList = (v: unknown, max: number) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, max) : [];
  return {
    ocId: typeof b.ocId === 'string' && b.ocId ? b.ocId : null,
    name: typeof b.name === 'string' ? b.name.slice(0, 80) : '',
    notes: typeof b.notes === 'string' ? b.notes.slice(0, 4000) : '',
    tags: strList(b.tags, 20),
    palette: strList(b.palette, 16).filter((c) => /^#[0-9a-fA-F]{6}$/.test(c)).map((c) => c.toUpperCase()),
    returnProjectId: typeof b.returnProjectId === 'string' && b.returnProjectId ? b.returnProjectId : null,
  };
}
