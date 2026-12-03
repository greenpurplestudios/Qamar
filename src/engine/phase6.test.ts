import test from 'node:test';
import assert from 'node:assert/strict';
import type { Composition, Layer, OCCharacter, Project } from '../types/qamar';
import {
  BACKGROUND_PRESETS,
  fitRect,
  legacyBackgroundFields,
  linearGradientPoints,
  resolveBackground,
} from './background';
import { exportDimensions, exportFileName, exportFrameTimes, exportKeepsAlpha } from './exporter';
import { collectRig, dedupeColors, expandWithDescendants, explicitRigColors, instantiateRig } from './ocRig';
import { getLayerWorldMatrix } from './transformMath';
import {
  parseProjectFromJson,
  serializeOCToJson,
  serializeProjectToJson,
  validateBackground,
  validateOCCharacter,
} from '../storage/projectSerialization';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

function layer(id: string, patch: Partial<Layer> = {}): Layer {
  return {
    id,
    name: id,
    type: 'shape',
    visible: true,
    locked: false,
    alphaLock: false,
    opacity: 1,
    parentId: null,
    width: 100,
    height: 100,
    fillColor: '#8B5CF6',
    transform: { x: 100, y: 100, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 50, anchorY: 50 },
    ...patch,
  };
}

function project(layers: Layer[], extra: Partial<Project> = {}): Project {
  const comp: Composition = { id: 'root', name: 'Main', width: 1000, height: 1000, layers };
  return {
    id: 'p',
    schemaVersion: 3,
    name: 'Demo',
    width: 1000,
    height: 1000,
    fps: 30,
    durationFrames: 60,
    backgroundColor: '#070A10',
    transparentBackground: false,
    rootCompositionId: 'root',
    compositions: { root: comp },
    assets: {},
    createdAt: 0,
    updatedAt: 0,
    ...extra,
  };
}

test('background resolves legacy fields and keeps them in sync', () => {
  assert.equal(resolveBackground({ backgroundColor: '#123456', transparentBackground: true }).kind, 'transparent');
  const solid = resolveBackground({ backgroundColor: '#123456', transparentBackground: false });
  assert.equal(solid.kind, 'solid');
  assert.equal(solid.color, '#123456');
  assert.deepEqual(legacyBackgroundFields({ ...solid, kind: 'gradient', gradientFrom: '#FF0000' }), {
    backgroundColor: '#FF0000',
    transparentBackground: false,
  });
  assert.deepEqual(
    BACKGROUND_PRESETS.map((p) => p.color),
    ['#070A10', '#FFFFFF', '#00FF00', '#0000FF']
  );
});

test('gradient geometry and image fitting', () => {
  const p = linearGradientPoints(200, 100, 0);
  assert.deepEqual(p, { x0: 0, y0: 50, x1: 200, y1: 50 });
  const cover = fitRect(100, 50, 200, 200, 'cover');
  assert.equal(cover.height, 200);
  assert.equal(cover.x, -100);
  const contain = fitRect(100, 50, 200, 200, 'contain');
  assert.equal(contain.width, 200);
  assert.equal(contain.y, 50);
});

test('validateBackground falls back to solid when the image asset is missing', () => {
  const bg = validateBackground({ kind: 'image', imageAssetId: 'nope', color: '#00FF00' }, {});
  assert.equal(bg?.kind, 'solid');
  assert.equal(bg?.color, '#00FF00');
  const ok = validateBackground(
    { kind: 'image', imageAssetId: 'bg', imageFit: 'contain', gradientAngle: 450 },
    { bg: { id: 'bg', name: 'bg', width: 10, height: 10, dataUrl: PNG } }
  );
  assert.equal(ok?.kind, 'image');
  assert.equal(ok?.imageFit, 'contain');
  assert.equal(ok?.gradientAngle, 90);
});

test('project background survives a .qamar.json round-trip', () => {
  const proj = project([layer('a')], {
    background: {
      kind: 'gradient',
      color: '#070A10',
      gradientType: 'radial',
      gradientFrom: '#111111',
      gradientTo: '#EEEEEE',
      gradientAngle: 45,
      imageFit: 'cover',
    },
  });
  const back = parseProjectFromJson(serializeProjectToJson(proj));
  assert.equal(back.background?.kind, 'gradient');
  assert.equal(back.background?.gradientType, 'radial');
  assert.equal(back.background?.gradientTo, '#EEEEEE');
});

test('export dimensions are even for video and frame times are deterministic', () => {
  assert.deepEqual(exportDimensions(1081, 1921, 1, 'mp4'), { width: 1080, height: 1920 });
  assert.deepEqual(exportDimensions(1081, 1921, 1, 'png'), { width: 1081, height: 1921 });
  assert.deepEqual(exportDimensions(1080, 1080, 0.5, 'gif'), { width: 540, height: 540 });
  // 60 project frames @30fps = 2s → 48 frames @24fps, sampled at fractional project frames
  const times = exportFrameTimes({ fps: 24, startFrame: 0, endFrame: 59 }, 30);
  assert.equal(times.length, 48);
  assert.equal(times[0], 0);
  assert.equal(times[1], 1.25);
  assert.equal(exportFrameTimes({ fps: 30, startFrame: 0, endFrame: 59 }, 30).length, 60);
  assert.equal(exportFileName('My Moon: Walk/Cycle', 'mp4'), 'My-Moon-WalkCycle.mp4');
  assert.equal(exportFileName('   ', 'gif'), 'qamar-animation.gif');
});

test('alpha is kept only for transparent backgrounds in alpha-capable formats', () => {
  const transparent = project([], { transparentBackground: true });
  assert.equal(exportKeepsAlpha(transparent, 'webm'), true);
  assert.equal(exportKeepsAlpha(transparent, 'png'), true);
  assert.equal(exportKeepsAlpha(transparent, 'mp4'), false);
  assert.equal(exportKeepsAlpha(project([]), 'webm'), false);
});

test('OC rig collection includes descendants, assets and nested comps, and bakes outside parents', () => {
  const bone = layer('bone', { type: 'group', compositionId: 'nested', transform: { x: 500, y: 500, scaleX: 2, scaleY: 2, rotation: 30, anchorX: 50, anchorY: 50 } });
  const arm = layer('arm', { parentId: 'bone', type: 'image', assetId: 'armPng' });
  const hand = layer('hand', { parentId: 'arm', clips: [{ id: 'c', name: 'open', assetId: 'handPng', startFrame: 0, endFrame: 5 }] });
  const scenery = layer('tree');
  const proj = project([scenery, bone, arm, hand], {
    assets: {
      armPng: { id: 'armPng', name: 'arm', width: 10, height: 10, dataUrl: PNG },
      handPng: { id: 'handPng', name: 'hand', width: 10, height: 10, dataUrl: PNG },
      eyePng: { id: 'eyePng', name: 'eye', width: 10, height: 10, dataUrl: PNG },
      treePng: { id: 'treePng', name: 'tree', width: 10, height: 10, dataUrl: PNG },
    },
  });
  proj.compositions.nested = { id: 'nested', name: 'Head', width: 100, height: 100, layers: [layer('eye', { type: 'image', assetId: 'eyePng' })] };

  assert.deepEqual([...expandWithDescendants(proj.compositions.root.layers, ['bone'])].sort(), ['arm', 'bone', 'hand']);
  const rig = collectRig(proj, proj.compositions.root, ['bone']);
  assert.deepEqual(rig.layers.map((l) => l.id), ['bone', 'arm', 'hand']);
  assert.deepEqual(Object.keys(rig.assets).sort(), ['armPng', 'eyePng', 'handPng']);
  assert.deepEqual(Object.keys(rig.compositions), ['nested']);

  // Saving only the arm bakes the bone transform so the arm stays where it was
  const armOnly = collectRig(proj, proj.compositions.root, ['arm']);
  const before = getLayerWorldMatrix('arm', proj.compositions.root.layers);
  const after = getLayerWorldMatrix('arm', armOnly.layers);
  assert.equal(armOnly.layers[0].parentId, null);
  for (const k of ['a', 'b', 'c', 'd', 'tx', 'ty'] as const) assert.ok(Math.abs(before[k] - after[k]) < 0.05, k);
});

test('instantiating an OC gives fresh ids everywhere and never mutates the master', () => {
  const master: OCCharacter = {
    id: 'oc_maryam',
    name: 'Maryam',
    notes: '',
    tags: [],
    palette: [],
    layers: [
      layer('root', {
        type: 'group',
        compositionId: 'head',
        keyframes: { x: [{ id: 'k1', frame: 0, value: 100, easing: { kind: 'linear', bezier: [0, 0, 1, 1], frequency: 1, amplitude: 1, damping: 0 } }] },
        effects: [{ id: 'fx1', type: 'glow', enabled: true, params: {}, color: '#FBBF24' }],
      }),
      layer('limb', { parentId: 'root', type: 'image', assetId: 'a1', clips: [{ id: 'cl', name: 'x', assetId: 'a1', startFrame: 0, endFrame: 3 }] }),
    ],
    assets: { a1: { id: 'a1', name: 'a1', width: 4, height: 4, dataUrl: PNG } },
    compositions: { head: { id: 'head', name: 'Head', width: 100, height: 100, layers: [layer('eye')] } },
    sourceWidth: 1000,
    sourceHeight: 1000,
    createdAt: 0,
    updatedAt: 0,
  };
  const snapshot = JSON.stringify(master);
  const a = instantiateRig(master, 1200, 1000);
  const b = instantiateRig(master, 1200, 1000);
  assert.equal(JSON.stringify(master), snapshot, 'master untouched');

  const [root, limb] = a.layers;
  assert.notEqual(root.id, 'root');
  assert.notEqual(root.id, b.layers[0].id);
  assert.equal(limb.parentId, root.id);
  assert.equal(root.ocId, 'oc_maryam');
  assert.equal(limb.ocId, undefined);
  assert.deepEqual(a.rootIds, [root.id]);
  // Centered into a wider canvas: +100px on x, including position keyframes
  assert.equal(root.transform.x, 200);
  assert.equal(root.keyframes?.x?.[0].value, 200);
  assert.notEqual(root.keyframes?.x?.[0].id, 'k1');
  assert.notEqual(root.effects?.[0].id, 'fx1');
  // Assets, clips and nested comps are re-pointed at fresh copies
  const newAsset = Object.keys(a.assets)[0];
  assert.notEqual(newAsset, 'a1');
  assert.equal(limb.assetId, newAsset);
  assert.equal(limb.clips?.[0].assetId, newAsset);
  const newComp = Object.keys(a.compositions)[0];
  assert.equal(root.compositionId, newComp);
  assert.notEqual(a.compositions[newComp].layers[0].id, 'eye');
});

test('palette helpers collect explicit colours and merge near-duplicates', () => {
  const colors = explicitRigColors([
    layer('s', { fillColor: '#ff0000', strokeColor: '#00ff00', strokeWidth: 2 }),
    layer('t', { type: 'text', textStyle: { content: 'hi', fontFamily: 'Cairo', fontSize: 20, fontWeight: 400, letterSpacing: 0, lineHeight: 1, align: 'left', fillColor: '#0000FF', strokeColor: '#000000', strokeWidth: 0, shadowEnabled: false, shadowColor: '#000', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0 } }),
  ]);
  assert.deepEqual(colors, ['#ff0000', '#00ff00', '#0000FF']);
  assert.deepEqual(dedupeColors(['#FF0000', '#FE0101', 'bad', '#00FF00']), ['#FF0000', '#00FF00']);
});

test('OC characters round-trip through .oc.qamar.json and layer ocId persists in projects', () => {
  const oc: OCCharacter = {
    id: 'oc1',
    name: 'Qamar Girl',
    notes: 'Loves the moon',
    tags: ['main', 'chibi'],
    palette: ['#8B5CF6', '#fbbf24'],
    layers: [layer('r', { ocId: 'oc1' })],
    assets: {},
    compositions: {},
    sourceWidth: 1080,
    sourceHeight: 1920,
    createdAt: 1,
    updatedAt: 2,
  };
  const back = validateOCCharacter(JSON.parse(serializeOCToJson(oc)));
  assert.equal(back.name, 'Qamar Girl');
  assert.deepEqual(back.tags, ['main', 'chibi']);
  assert.deepEqual(back.palette, ['#8B5CF6', '#FBBF24']);
  assert.equal(back.sourceHeight, 1920);
  assert.equal(back.layers[0].ocId, 'oc1');
  assert.throws(() => validateOCCharacter({ format: 'qamar-oc', character: { layers: [] } }));

  const proj = parseProjectFromJson(serializeProjectToJson(project([layer('x', { ocId: 'oc1' })])));
  assert.equal(proj.compositions.root.layers[0].ocId, 'oc1');
});

test('Character Builder draft metadata round-trips and is sanitised', () => {
  const proj = project([layer('body')], {
    characterBuilder: {
      ocId: 'oc_maryam',
      name: 'Maryam',
      notes: 'Purple hijab, green eyes',
      tags: ['main', ''],
      palette: ['#8b5cf6', 'nope', '#34D399'],
      returnProjectId: 'proj_scene',
    },
  });
  const back = parseProjectFromJson(serializeProjectToJson(proj));
  assert.deepEqual(back.characterBuilder, {
    ocId: 'oc_maryam',
    name: 'Maryam',
    notes: 'Purple hijab, green eyes',
    tags: ['main'],
    palette: ['#8B5CF6', '#34D399'],
    returnProjectId: 'proj_scene',
  });
  assert.equal(parseProjectFromJson(serializeProjectToJson(project([]))).characterBuilder, undefined);
});
