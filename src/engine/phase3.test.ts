import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createDefaultShaderEffect,
  evaluateShaderEffectAtFrame,
  hexToRgbVec3,
} from './shaderFilters';
import { extractWaveformPeaks, snapFrameToBeat } from './audioEngine';
import { DEFAULT_EASING_CURVE } from './animationEvaluator';
import { parseProjectFromJson, serializeProjectToJson } from '../storage/projectSerialization';
import type { Project } from '../types/qamar';

test('evaluateShaderEffectAtFrame interpolates animated shader keyframes cleanly', () => {
  const wave = createDefaultShaderEffect('waveWarp', 'fx_wave_1');
  wave.keyframes = {
    phase: [
      { id: 'k1', frame: 0, value: 0, easing: { ...DEFAULT_EASING_CURVE, kind: 'linear' } },
      { id: 'k2', frame: 60, value: 360, easing: { ...DEFAULT_EASING_CURVE, kind: 'linear' } },
    ],
    amplitude: [
      { id: 'k3', frame: 0, value: 4, easing: { ...DEFAULT_EASING_CURVE, kind: 'linear' } },
      { id: 'k4', frame: 60, value: 24, easing: { ...DEFAULT_EASING_CURVE, kind: 'linear' } },
    ],
  };

  const at0 = evaluateShaderEffectAtFrame(wave, 0);
  const at30 = evaluateShaderEffectAtFrame(wave, 30);
  const at60 = evaluateShaderEffectAtFrame(wave, 60);

  assert.equal(at0.phase, 0);
  assert.equal(at30.phase, 180);
  assert.equal(at60.phase, 360);
  assert.equal(at30.amplitude, 14);
});

test('hexToRgbVec3 parses Moonlit Qamar hex accents accurately', () => {
  const [r, g, b] = hexToRgbVec3('#8B5CF6');
  assert.ok(Math.abs(r - 139 / 255) < 0.01);
  assert.ok(Math.abs(g - 92 / 255) < 0.01);
  assert.ok(Math.abs(b - 246 / 255) < 0.01);
});

test('extractWaveformPeaks normalizes audio samples cleanly to [0, 1]', () => {
  const samples = new Float32Array(1000);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = i < 500 ? 0.25 : -0.5;
  }
  const peaks = extractWaveformPeaks(samples, 20);
  assert.equal(peaks.length, 20);
  assert.ok(peaks[0] > 0.45 && peaks[0] < 0.55);
  assert.equal(peaks[15], 1);
});

test('snapFrameToBeat snaps magnetically within threshold and leaves distant frames untouched', () => {
  const beats = [0, 15, 30, 45, 60];
  const hit = snapFrameToBeat(28, beats, 3);
  assert.equal(hit.snapped, true);
  assert.equal(hit.frame, 30);
  assert.equal(hit.beatFrame, 30);

  const miss = snapFrameToBeat(22, beats, 3);
  assert.equal(miss.snapped, false);
  assert.equal(miss.frame, 22);
});

test('Phase 3 serialization preserves clipping masks, blend modes, shader keyframes, audio (migrated), and beatMarkers', () => {
  const glow = createDefaultShaderEffect('glow', 'fx_glow_1');
  glow.color = '#FBBF24';
  glow.keyframes = {
    intensity: [
      { id: 'gk1', frame: 0, value: 0.8, easing: { ...DEFAULT_EASING_CURVE, kind: 'sineWave' } },
      { id: 'gk2', frame: 45, value: 2.4, easing: { ...DEFAULT_EASING_CURVE } },
    ],
  };

  const proj: Project = {
    id: 'proj_p3_test',
    schemaVersion: 3,
    name: 'Phase 3 Shader & Audio Test',
    width: 1080,
    height: 1080,
    fps: 30,
    durationFrames: 120,
    backgroundColor: '#0B0F19',
    transparentBackground: false,
    rootCompositionId: 'comp_main',
    audioTrack: {
      id: 'aud_1',
      name: 'Moonlit Loop',
      mimeType: 'audio/wav',
      dataUrl: 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=',
      durationSec: 4.0,
      peaks: [0.2, 0.8, 0.5, 1.0],
      volume: 0.9,
      muted: false,
      offsetFrames: 0,
    },
    beatMarkers: [0, 15, 30, 45, 60],
    compositions: {
      comp_main: {
        id: 'comp_main',
        name: 'Main',
        width: 1080,
        height: 1080,
        layers: [
          {
            id: 'base',
            name: 'Base',
            type: 'shape',
            shapeKind: 'roundedRect',
            fillColor: '#8B5CF6',
            visible: true,
            locked: false,
            alphaLock: true,
            blendMode: 'normal',
            opacity: 1,
            parentId: null,
            width: 300,
            height: 300,
            transform: { x: 540, y: 540, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 150, anchorY: 150 },
            effects: [glow],
          },
          {
            id: 'highlight',
            name: 'Highlight',
            type: 'shape',
            shapeKind: 'ellipse',
            fillColor: '#FBBF24',
            visible: true,
            locked: false,
            alphaLock: false,
            clipToBelow: true,
            blendMode: 'add',
            opacity: 0.75,
            parentId: 'base',
            width: 180,
            height: 180,
            transform: { x: 40, y: -40, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 90, anchorY: 90 },
          },
        ],
      },
    },
    assets: {},
    createdAt: 1000,
    updatedAt: 2000,
  };

  const raw = serializeProjectToJson(proj);
  const restored = parseProjectFromJson(raw);

  assert.equal(restored.schemaVersion, 3);
  assert.deepEqual(restored.beatMarkers, [0, 15, 30, 45, 60]);
  // Legacy single audioTrack is migrated to multi-track sources + clips
  assert.equal(restored.audioTrack, undefined);
  assert.equal(restored.audioClips?.length, 1);
  assert.equal(restored.audioClips?.[0].name, 'Moonlit Loop');
  assert.equal(restored.audioSources?.[restored.audioClips![0].sourceId]?.peaks.length, 4);

  const restoredBase = restored.compositions.comp_main.layers[0];
  const restoredHighlight = restored.compositions.comp_main.layers[1];
  assert.equal(restoredHighlight.clipToBelow, true);
  assert.equal(restoredHighlight.blendMode, 'add');
  assert.equal(restoredBase.effects?.[0].type, 'glow');
  assert.equal(restoredBase.effects?.[0].color, '#FBBF24');
  assert.equal(restoredBase.effects?.[0].keyframes?.intensity?.[0].easing.kind, 'sineWave');
});
