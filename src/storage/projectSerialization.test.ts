import test from 'node:test';
import assert from 'node:assert/strict';
import type { Project } from '../types/qamar';
import {
  countAllLayers,
  parseProjectFromJson,
  serializeProjectToJson,
} from './projectSerialization';

function sampleProject(): Project {
  return {
    id: 'proj_test_1',
    schemaVersion: 1,
    name: 'Starlight Test',
    width: 1080,
    height: 1920,
    fps: 30,
    durationFrames: 120,
    backgroundColor: '#0B0F19',
    transparentBackground: true,
    rootCompositionId: 'comp_root',
    compositions: {
      comp_root: {
        id: 'comp_root',
        name: 'Main',
        width: 1080,
        height: 1920,
        layers: [
          {
            id: 'l_torso',
            name: 'Torso',
            type: 'shape',
            visible: true,
            locked: false,
            alphaLock: false,
            opacity: 1,
            parentId: null,
            width: 240,
            height: 300,
            shapeKind: 'roundedRect',
            fillColor: '#8B5CF6',
            transform: {
              x: 540,
              y: 960,
              scaleX: 1,
              scaleY: 1,
              rotation: 0,
              anchorX: 120,
              anchorY: 150,
            },
          },
          {
            id: 'l_group',
            name: 'Head Pre-comp',
            type: 'group',
            visible: true,
            locked: false,
            alphaLock: false,
            opacity: 0.95,
            parentId: 'l_torso',
            compositionId: 'comp_head',
            width: 400,
            height: 400,
            transform: {
              x: 120,
              y: 0,
              scaleX: 1,
              scaleY: 1,
              rotation: -5,
              anchorX: 200,
              anchorY: 360,
            },
          },
        ],
      },
      comp_head: {
        id: 'comp_head',
        name: 'Head Pre-comp',
        width: 400,
        height: 400,
        layers: [
          {
            id: 'l_paint',
            name: 'Face Paint',
            type: 'paint',
            visible: true,
            locked: false,
            alphaLock: true,
            opacity: 1,
            parentId: null,
            assetId: 'asset_face',
            width: 400,
            height: 400,
            transform: {
              x: 200,
              y: 200,
              scaleX: 1,
              scaleY: 1,
              rotation: 0,
              anchorX: 200,
              anchorY: 200,
            },
          },
        ],
      },
    },
    assets: {
      asset_face: {
        id: 'asset_face',
        name: 'Face Paint',
        width: 400,
        height: 400,
        dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      },
    },
    createdAt: 1700000000000,
    updatedAt: 1700000001000,
  };
}

test('serializeProjectToJson and parseProjectFromJson round-trip nested pre-comps and assets', () => {
  const original = sampleProject();
  const json = serializeProjectToJson(original);
  const restored = parseProjectFromJson(json);

  assert.equal(restored.name, original.name);
  assert.equal(restored.width, 1080);
  assert.equal(restored.height, 1920);
  assert.equal(restored.fps, 30);
  assert.equal(restored.transparentBackground, true);
  assert.equal(countAllLayers(restored), 3);
  assert.equal(restored.compositions.comp_root.layers[1].parentId, 'l_torso');
  assert.equal(restored.compositions.comp_head.layers[0].alphaLock, true);
  assert.equal(restored.assets.asset_face.dataUrl, original.assets.asset_face.dataUrl);
});

test('parseProjectFromJson rejects invalid JSON and invalid FPS', () => {
  assert.throws(() => parseProjectFromJson('{not json'), /Invalid JSON/);
  const broken = JSON.stringify({
    name: 'Bad FPS',
    width: 1080,
    height: 1080,
    fps: 15,
    rootCompositionId: 'r',
    compositions: { r: { id: 'r', name: 'Main', width: 1080, height: 1080, layers: [] } },
  });
  assert.throws(() => parseProjectFromJson(broken), /24, 30, or 60/);
});

test('Phase 2 keyframes, wave curves, procedural modifiers, and textStyle round-trip cleanly', () => {
  const proj = sampleProject();
  proj.compositions.comp_root.layers.push({
    id: 'l_text',
    name: 'Arabic Title',
    type: 'text',
    visible: true,
    locked: false,
    alphaLock: false,
    opacity: 1,
    parentId: 'l_torso',
    width: 500,
    height: 120,
    transform: { x: 120, y: 120, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 250, anchorY: 60 },
    textStyle: {
      content: 'قمر · Qamar',
      fontFamily: "'Cairo', sans-serif",
      fontSize: 64,
      fontWeight: 700,
      letterSpacing: 2,
      lineHeight: 1.3,
      align: 'center',
      fillColor: '#F8FAFC',
      strokeColor: '#8B5CF6',
      strokeWidth: 3,
      shadowEnabled: true,
      shadowColor: '#0B0F19',
      shadowBlur: 12,
      shadowOffsetX: 0,
      shadowOffsetY: 4,
    },
    keyframes: {
      rotation: [
        {
          id: 'kf_1',
          frame: 0,
          value: -10,
          easing: { kind: 'sineWave', bezier: [0.42, 0, 0.58, 1], frequency: 3, amplitude: 0.8, damping: 0.25 },
        },
        {
          id: 'kf_2',
          frame: 30,
          value: 10,
          easing: { kind: 'bounce', bezier: [0.42, 0, 0.58, 1], frequency: 2, amplitude: 0.7, damping: 0.4 },
        },
      ],
    },
    modifiers: [
      { id: 'mod_1', type: 'swing', enabled: true, frequency: 1.2, minAngle: -15, maxAngle: 15, phase: 45 },
      { id: 'mod_2', type: 'wiggle', enabled: true, frequency: 5, posAmplitude: 6, rotAmplitude: 2, seed: 42 },
    ],
  });

  const restored = parseProjectFromJson(serializeProjectToJson(proj));
  const textLayer = restored.compositions.comp_root.layers.find((l) => l.id === 'l_text');
  assert.ok(textLayer);
  assert.equal(textLayer.type, 'text');
  assert.equal(textLayer.textStyle?.content, 'قمر · Qamar');
  assert.equal(textLayer.keyframes?.rotation?.[0].easing.kind, 'sineWave');
  assert.equal(textLayer.keyframes?.rotation?.[0].easing.frequency, 3);
  assert.equal(textLayer.modifiers?.length, 2);
  assert.equal(textLayer.modifiers?.[0].type, 'swing');
});
