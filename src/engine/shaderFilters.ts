import {
  BlurFilter,
  ColorMatrixFilter,
  defaultFilterVert,
  Filter,
} from 'pixi.js';
import type { BlendModeType, ShaderEffect, ShaderEffectType } from '../types/qamar';
import { evaluatePropertyAtFrame } from './animationEvaluator';

export interface BlendModeOption {
  value: BlendModeType;
  label: string;
  hint: string;
}

export const BLEND_MODE_OPTIONS: BlendModeOption[] = [
  { value: 'normal', label: 'Normal', hint: 'Standard compositing' },
  { value: 'multiply', label: 'Multiply', hint: 'Shadows & shading' },
  { value: 'screen', label: 'Screen', hint: 'Soft light & highlights' },
  { value: 'add', label: 'Add (Glow)', hint: 'Glowing eyes & magic' },
  { value: 'overlay', label: 'Overlay', hint: 'Rich contrast tint' },
  { value: 'soft-light', label: 'Soft Light', hint: 'Subtle blush & rim light' },
];

export interface ShaderParamSpec {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  unit: string;
}

export interface ShaderEffectMeta {
  type: ShaderEffectType;
  label: string;
  catalogLabel: string;
  shortTag: string;
  hasColor?: boolean;
  defaultColor?: string;
  /** Parameter advanced automatically by Auto-Flow speed (cycles / second) */
  flowParam?: string;
  params: ShaderParamSpec[];
}

export const SHADER_EFFECT_CATALOG: Record<ShaderEffectType, ShaderEffectMeta> = {
  waveWarp: {
    type: 'waveWarp',
    label: 'Wave Warp',
    catalogLabel: 'Wave Warp',
    shortTag: 'Cloth / Hair',
    flowParam: 'phase',
    params: [
      { key: 'phase', label: 'Phase', min: 0, max: 720, step: 5, defaultValue: 0, unit: '°' },
      { key: 'frequency', label: 'Frequency', min: 1, max: 24, step: 0.5, defaultValue: 6, unit: '×' },
      { key: 'amplitude', label: 'Amplitude', min: 0, max: 48, step: 0.5, defaultValue: 10, unit: 'px' },
      { key: 'direction', label: 'Direction', min: 0, max: 360, step: 5, defaultValue: 0, unit: '°' },
    ],
  },
  glow: {
    type: 'glow',
    label: 'Glow / Outer Bloom',
    catalogLabel: 'Glow / Bloom',
    shortTag: 'Aura / Magic',
    hasColor: true,
    defaultColor: '#8B5CF6',
    params: [
      { key: 'distance', label: 'Distance', min: 2, max: 36, step: 1, defaultValue: 14, unit: 'px' },
      { key: 'intensity', label: 'Intensity', min: 0, max: 3.5, step: 0.05, defaultValue: 1.4, unit: '×' },
      { key: 'threshold', label: 'Threshold', min: 0, max: 0.9, step: 0.02, defaultValue: 0.12, unit: '' },
    ],
  },
  chromaticAberration: {
    type: 'chromaticAberration',
    label: 'Chromatic Aberration',
    catalogLabel: 'RGB Split',
    shortTag: 'Anime Impact',
    flowParam: 'angle',
    params: [
      { key: 'distance', label: 'Distance', min: 0, max: 30, step: 0.5, defaultValue: 8, unit: 'px' },
      { key: 'angle', label: 'Angle', min: 0, max: 360, step: 5, defaultValue: 15, unit: '°' },
    ],
  },
  gaussianBlur: {
    type: 'gaussianBlur',
    label: 'Gaussian Blur',
    catalogLabel: 'Gaussian Blur',
    shortTag: 'Soft Focus',
    params: [
      { key: 'strength', label: 'Strength', min: 0, max: 28, step: 0.5, defaultValue: 6, unit: 'px' },
    ],
  },
  motionBlur: {
    type: 'motionBlur',
    label: 'Directional Motion Blur',
    catalogLabel: 'Motion Blur',
    shortTag: 'Speed Dash',
    params: [
      { key: 'strength', label: 'Strength', min: 0, max: 36, step: 0.5, defaultValue: 12, unit: 'px' },
      { key: 'angle', label: 'Angle', min: 0, max: 360, step: 5, defaultValue: 0, unit: '°' },
    ],
  },
  pixelate: {
    type: 'pixelate',
    label: 'Pixelate / Mosaic',
    catalogLabel: 'Pixelate',
    shortTag: 'Retro Grid',
    params: [
      { key: 'blockSize', label: 'Block Size', min: 1, max: 44, step: 1, defaultValue: 8, unit: 'px' },
    ],
  },
  colorAdjust: {
    type: 'colorAdjust',
    label: 'Color Adjustment',
    catalogLabel: 'Color Adjust',
    shortTag: 'Grade / Hue',
    flowParam: 'hue',
    params: [
      { key: 'brightness', label: 'Brightness', min: -100, max: 100, step: 1, defaultValue: 0, unit: '%' },
      { key: 'contrast', label: 'Contrast', min: -100, max: 100, step: 1, defaultValue: 0, unit: '%' },
      { key: 'saturation', label: 'Saturation', min: -100, max: 100, step: 1, defaultValue: 0, unit: '%' },
      { key: 'hue', label: 'Hue Shift', min: -180, max: 180, step: 1, defaultValue: 0, unit: '°' },
    ],
  },
};

export const SHADER_EFFECT_LIST: ShaderEffectMeta[] = Object.values(SHADER_EFFECT_CATALOG);

export function createDefaultShaderEffect(
  type: ShaderEffectType,
  id: string
): ShaderEffect {
  const meta = SHADER_EFFECT_CATALOG[type];
  const params: Record<string, number> = {};
  for (const spec of meta.params) {
    params[spec.key] = spec.defaultValue;
  }
  return {
    id,
    type,
    enabled: true,
    params,
    color: meta.hasColor ? meta.defaultColor : undefined,
  };
}

/**
 * Pure frame-accurate evaluation of every parameter on a ShaderEffect.
 * Safe to unit test directly in Node without WebGL.
 */
export function evaluateShaderEffectAtFrame(
  effect: ShaderEffect,
  frame: number,
  fps = 30
): Record<string, number> {
  const meta = SHADER_EFFECT_CATALOG[effect.type];
  const out: Record<string, number> = {};
  const flowSpeed = effect.flowSpeed ?? 0;
  for (const spec of meta.params) {
    const base =
      effect.params[spec.key] !== undefined ? effect.params[spec.key] : spec.defaultValue;
    let raw = evaluatePropertyAtFrame(base, effect.keyframes?.[spec.key], frame);
    if (flowSpeed !== 0 && meta.flowParam === spec.key) {
      // Auto-Flow: advance the cyclic parameter by speed × elapsed time, wrapped into range.
      const span = spec.max - spec.min;
      const cycle = spec.unit === '°' ? 360 : span;
      raw += (frame / Math.max(1, fps)) * flowSpeed * cycle;
      out[spec.key] = spec.min + ((((raw - spec.min) % span) + span) % span);
      continue;
    }
    out[spec.key] = Math.max(spec.min, Math.min(spec.max, raw));
  }
  return out;
}

export function hexToRgbVec3(hex: string | undefined): [number, number, number] {
  const clean = (hex ?? '#8B5CF6').replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = Number.parseInt(full, 16);
  if (!Number.isFinite(num)) return [0.545, 0.361, 0.965];
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

// ---------------------------------------------------------------------------
// Custom PixiJS v8 GLSL ES 3.0 Fragment Shaders
// ---------------------------------------------------------------------------

const WAVE_WARP_FRAG = `
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform highp vec4 uInputSize;
uniform vec4 uInputClamp;
uniform float uPhase;
uniform float uFrequency;
uniform float uAmplitude;
uniform float uDirection;

void main() {
  vec2 dir = vec2(cos(uDirection), sin(uDirection));
  vec2 perp = vec2(-dir.y, dir.x);
  vec2 normUv = vTextureCoord / max(uInputClamp.zw, vec2(0.0001));
  vec2 px = vTextureCoord * uInputSize.xy;
  float along = dot(normUv, dir);
  float wave = sin(along * uFrequency * 6.2831853 + uPhase);
  vec2 displacedPx = px + perp * (wave * uAmplitude);
  vec2 uv = displacedPx * uInputSize.zw;
  if (uv.x < uInputClamp.x || uv.y < uInputClamp.y || uv.x > uInputClamp.z || uv.y > uInputClamp.w) {
    finalColor = vec4(0.0);
    return;
  }
  finalColor = texture(uTexture, uv);
}
`;

const GLOW_BLOOM_FRAG = `
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform highp vec4 uInputSize;
uniform vec4 uInputClamp;
uniform vec3 uGlowColor;
uniform float uDistance;
uniform float uIntensity;
uniform float uThreshold;

vec4 sampleClamped(vec2 uv) {
  if (uv.x < uInputClamp.x || uv.y < uInputClamp.y || uv.x > uInputClamp.z || uv.y > uInputClamp.w) {
    return vec4(0.0);
  }
  return texture(uTexture, uv);
}

void main() {
  vec4 src = sampleClamped(vTextureCoord);
  vec2 texel = uInputSize.zw * max(uDistance, 0.5);

  float acc = 0.0;
  float weightSum = 0.0;

  // 3 concentric rings (24 samples) for a smooth, luminous outer bloom halo
  for (int i = 0; i < 8; i++) {
    float angle = float(i) * 0.78539816;
    vec2 dir = vec2(cos(angle), sin(angle));

    vec4 s1 = sampleClamped(vTextureCoord + dir * texel * 0.35);
    float l1 = dot(s1.rgb, vec3(0.299, 0.587, 0.114));
    float p1 = s1.a * smoothstep(uThreshold, min(1.0, uThreshold + 0.25), max(l1, s1.a));
    acc += p1 * 1.5;
    weightSum += 1.5;

    vec4 s2 = sampleClamped(vTextureCoord + dir * texel * 0.70);
    float l2 = dot(s2.rgb, vec3(0.299, 0.587, 0.114));
    float p2 = s2.a * smoothstep(uThreshold, min(1.0, uThreshold + 0.25), max(l2, s2.a));
    acc += p2 * 1.05;
    weightSum += 1.05;

    vec4 s3 = sampleClamped(vTextureCoord + dir * texel * 1.05);
    float l3 = dot(s3.rgb, vec3(0.299, 0.587, 0.114));
    float p3 = s3.a * smoothstep(uThreshold, min(1.0, uThreshold + 0.25), max(l3, s3.a));
    acc += p3 * 0.6;
    weightSum += 0.6;
  }

  float halo = clamp((acc / max(weightSum, 0.001)) * uIntensity, 0.0, 1.5);
  float glowA = clamp(halo, 0.0, 1.0);
  // Premultiplied outer glow composited behind crisp source + gentle inner sheen
  vec3 glowPremul = uGlowColor * halo;
  float outA = clamp(src.a + glowA * (1.0 - src.a), 0.0, 1.0);
  vec3 outRgb = src.rgb + glowPremul * (1.0 - src.a) + uGlowColor * (halo * 0.16 * src.a);

  finalColor = vec4(outRgb, outA);
}
`;

const CHROMATIC_ABERRATION_FRAG = `
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform highp vec4 uInputSize;
uniform vec4 uInputClamp;
uniform float uDistance;
uniform float uAngle;

vec4 sampleClamped(vec2 uv) {
  if (uv.x < uInputClamp.x || uv.y < uInputClamp.y || uv.x > uInputClamp.z || uv.y > uInputClamp.w) {
    return vec4(0.0);
  }
  return texture(uTexture, uv);
}

void main() {
  vec2 offset = vec2(cos(uAngle), sin(uAngle)) * uDistance * uInputSize.zw;
  vec4 rSample = sampleClamped(vTextureCoord + offset);
  vec4 gSample = sampleClamped(vTextureCoord);
  vec4 bSample = sampleClamped(vTextureCoord - offset);

  float a = max(gSample.a, max(rSample.a, bSample.a));
  finalColor = vec4(rSample.r, gSample.g, bSample.b, a);
}
`;

const MOTION_BLUR_FRAG = `
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform highp vec4 uInputSize;
uniform vec4 uInputClamp;
uniform float uStrength;
uniform float uAngle;

void main() {
  vec2 dir = vec2(cos(uAngle), sin(uAngle)) * uStrength * uInputSize.zw;
  vec4 sum = vec4(0.0);
  const int SAMPLES = 11;
  for (int i = 0; i < SAMPLES; i++) {
    float t = (float(i) / float(SAMPLES - 1)) - 0.5;
    vec2 uv = vTextureCoord + dir * t * 2.0;
    if (uv.x >= uInputClamp.x && uv.y >= uInputClamp.y && uv.x <= uInputClamp.z && uv.y <= uInputClamp.w) {
      sum += texture(uTexture, uv);
    }
  }
  finalColor = sum / float(SAMPLES);
}
`;

const PIXELATE_FRAG = `
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform highp vec4 uInputSize;
uniform vec4 uInputClamp;
uniform float uBlockSize;

void main() {
  float size = max(1.0, uBlockSize);
  vec2 px = vTextureCoord * uInputSize.xy;
  vec2 snapped = (floor(px / size) + 0.5) * size;
  vec2 uv = clamp(snapped * uInputSize.zw, uInputClamp.xy, uInputClamp.zw);
  finalColor = texture(uTexture, uv);
}
`;

/**
 * Pool of PixiJS v8 Filter instances keyed by effect ID so scrubbing and 60fps
 * playback update uniforms in-place without recompiling WebGL shader programs.
 */
class ShaderFilterPool {
  private pool = new Map<string, { type: ShaderEffectType; filter: Filter }>();

  public getOrUpdate(effect: ShaderEffect, frame: number, fps = 30): Filter | null {
    if (!effect.enabled) return null;
    const vals = evaluateShaderEffectAtFrame(effect, frame, fps);
    let entry = this.pool.get(effect.id);

    if (entry && entry.type !== effect.type) {
      entry.filter.destroy();
      this.pool.delete(effect.id);
      entry = undefined;
    }

    switch (effect.type) {
      case 'waveWarp': {
        const phaseRad = ((vals.phase ?? 0) * Math.PI) / 180;
        const dirRad = ((vals.direction ?? 0) * Math.PI) / 180;
        const freq = vals.frequency ?? 6;
        const amp = vals.amplitude ?? 10;

        if (!entry) {
          const filter = Filter.from({
            gl: { vertex: defaultFilterVert, fragment: WAVE_WARP_FRAG },
            padding: Math.ceil(amp) + 12,
            resources: {
              waveUniforms: {
                uPhase: { value: phaseRad, type: 'f32' },
                uFrequency: { value: freq, type: 'f32' },
                uAmplitude: { value: amp, type: 'f32' },
                uDirection: { value: dirRad, type: 'f32' },
              },
            },
          });
          entry = { type: 'waveWarp', filter };
          this.pool.set(effect.id, entry);
        } else {
          const u = entry.filter.resources.waveUniforms.uniforms;
          u.uPhase = phaseRad;
          u.uFrequency = freq;
          u.uAmplitude = amp;
          u.uDirection = dirRad;
          entry.filter.padding = Math.ceil(amp) + 12;
        }
        return entry.filter;
      }

      case 'glow': {
        const dist = vals.distance ?? 14;
        const intensity = vals.intensity ?? 1.4;
        const threshold = vals.threshold ?? 0.12;
        const rgb = hexToRgbVec3(effect.color);

        if (!entry) {
          const filter = Filter.from({
            gl: { vertex: defaultFilterVert, fragment: GLOW_BLOOM_FRAG },
            padding: Math.ceil(dist) + 16,
            resources: {
              glowUniforms: {
                uGlowColor: { value: new Float32Array(rgb), type: 'vec3<f32>' },
                uDistance: { value: dist, type: 'f32' },
                uIntensity: { value: intensity, type: 'f32' },
                uThreshold: { value: threshold, type: 'f32' },
              },
            },
          });
          entry = { type: 'glow', filter };
          this.pool.set(effect.id, entry);
        } else {
          const u = entry.filter.resources.glowUniforms.uniforms;
          u.uGlowColor[0] = rgb[0];
          u.uGlowColor[1] = rgb[1];
          u.uGlowColor[2] = rgb[2];
          u.uDistance = dist;
          u.uIntensity = intensity;
          u.uThreshold = threshold;
          entry.filter.padding = Math.ceil(dist) + 16;
        }
        return entry.filter;
      }

      case 'chromaticAberration': {
        const dist = vals.distance ?? 8;
        const angleRad = ((vals.angle ?? 15) * Math.PI) / 180;

        if (!entry) {
          const filter = Filter.from({
            gl: { vertex: defaultFilterVert, fragment: CHROMATIC_ABERRATION_FRAG },
            padding: Math.ceil(dist) + 8,
            resources: {
              caUniforms: {
                uDistance: { value: dist, type: 'f32' },
                uAngle: { value: angleRad, type: 'f32' },
              },
            },
          });
          entry = { type: 'chromaticAberration', filter };
          this.pool.set(effect.id, entry);
        } else {
          const u = entry.filter.resources.caUniforms.uniforms;
          u.uDistance = dist;
          u.uAngle = angleRad;
          entry.filter.padding = Math.ceil(dist) + 8;
        }
        return entry.filter;
      }

      case 'gaussianBlur': {
        const strength = vals.strength ?? 6;
        if (!entry) {
          const filter = new BlurFilter({ strength, quality: 4 });
          entry = { type: 'gaussianBlur', filter };
          this.pool.set(effect.id, entry);
        } else {
          const bf = entry.filter as BlurFilter;
          bf.strength = strength;
        }
        return entry.filter;
      }

      case 'motionBlur': {
        const strength = vals.strength ?? 12;
        const angleRad = ((vals.angle ?? 0) * Math.PI) / 180;

        if (!entry) {
          const filter = Filter.from({
            gl: { vertex: defaultFilterVert, fragment: MOTION_BLUR_FRAG },
            padding: Math.ceil(strength) + 10,
            resources: {
              mbUniforms: {
                uStrength: { value: strength, type: 'f32' },
                uAngle: { value: angleRad, type: 'f32' },
              },
            },
          });
          entry = { type: 'motionBlur', filter };
          this.pool.set(effect.id, entry);
        } else {
          const u = entry.filter.resources.mbUniforms.uniforms;
          u.uStrength = strength;
          u.uAngle = angleRad;
          entry.filter.padding = Math.ceil(strength) + 10;
        }
        return entry.filter;
      }

      case 'pixelate': {
        const blockSize = Math.max(1, vals.blockSize ?? 8);
        if (!entry) {
          const filter = Filter.from({
            gl: { vertex: defaultFilterVert, fragment: PIXELATE_FRAG },
            padding: 2,
            resources: {
              pixUniforms: {
                uBlockSize: { value: blockSize, type: 'f32' },
              },
            },
          });
          entry = { type: 'pixelate', filter };
          this.pool.set(effect.id, entry);
        } else {
          const u = entry.filter.resources.pixUniforms.uniforms;
          u.uBlockSize = blockSize;
        }
        return entry.filter;
      }

      case 'colorAdjust': {
        let cm: ColorMatrixFilter;
        if (!entry) {
          cm = new ColorMatrixFilter();
          entry = { type: 'colorAdjust', filter: cm };
          this.pool.set(effect.id, entry);
        } else {
          cm = entry.filter as ColorMatrixFilter;
        }
        cm.reset();
        const brightness = 1 + (vals.brightness ?? 0) / 100;
        const contrast = (vals.contrast ?? 0) / 100;
        const saturation = (vals.saturation ?? 0) / 100;
        const hue = vals.hue ?? 0;

        if (Math.abs(brightness - 1) > 0.001) {
          cm.brightness(Math.max(0.05, brightness), true);
        }
        if (Math.abs(contrast) > 0.001) {
          cm.contrast(contrast, true);
        }
        if (Math.abs(saturation) > 0.001) {
          cm.saturate(saturation, true);
        }
        if (Math.abs(hue) > 0.01) {
          cm.hue(hue, true);
        }
        return cm;
      }

      default:
        return null;
    }
  }

  public buildForLayer(effects: ShaderEffect[] | undefined, frame: number, fps = 30): Filter[] {
    if (!effects || effects.length === 0) return [];
    const active: Filter[] = [];
    for (const effect of effects) {
      const f = this.getOrUpdate(effect, frame, fps);
      if (f) active.push(f);
    }
    return active;
  }

  public clear(): void {
    for (const entry of this.pool.values()) {
      entry.filter.destroy();
    }
    this.pool.clear();
  }
}

export const shaderFilterPool = new ShaderFilterPool();
