import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { AudioClip, Layer, ShaderEffect } from '../types/qamar';
import {
  audibleClips,
  audioClipFrameRange,
  encodeWav,
  midSide,
  splitAudioClipAt,
} from './audioEngine';
import { hexToHsv, hexToRgb, hsvToHex, pushRecentColor, rgbToHex } from './color';
import { chooseTickSteps, formatRulerTime, formatTimecodeMs } from './timelineScale';
import { evaluateShaderEffectAtFrame } from './shaderFilters';
import { getActiveAssetId, getActiveLayerClip } from './animationEvaluator';
import { applyProjectOrder, migrateStoredProject, validateProjectObject } from '../storage/projectSerialization';
import { translations } from '../i18n/translations';
import { t, useI18nStore } from '../i18n';

const clip = (patch: Partial<AudioClip> = {}): AudioClip => ({
  id: 'a1',
  name: 'Song',
  sourceId: 's1',
  track: 0,
  startFrame: 30,
  sourceInSec: 0,
  durationSec: 4,
  volume: 1,
  muted: false,
  solo: false,
  fadeInSec: 0,
  fadeOutSec: 0,
  ...patch,
});

test('audio clip split keeps total duration and source continuity', () => {
  const parts = splitAudioClipAt(clip({ fadeInSec: 0.5, fadeOutSec: 0.5 }), 60, 30, 'a2');
  assert.ok(parts);
  const [left, right] = parts!;
  assert.equal(left.durationSec, 1);
  assert.equal(right.startFrame, 60);
  assert.equal(right.sourceInSec, 1);
  assert.equal(right.durationSec, 3);
  assert.equal(left.fadeOutSec, 0);
  assert.equal(right.fadeInSec, 0);
  assert.equal(splitAudioClipAt(clip(), 10, 30, 'x'), null);
  assert.deepEqual(audioClipFrameRange(clip(), 30), { start: 30, end: 150 });
});

test('mute and solo rules decide which clips are audible', () => {
  const a = clip({ id: 'a' });
  const b = clip({ id: 'b', muted: true });
  const c = clip({ id: 'c', solo: true });
  assert.deepEqual(audibleClips([a, b]).map((x) => x.id), ['a']);
  assert.deepEqual(audibleClips([a, b, c]).map((x) => x.id), ['c']);
});

test('WAV encoder writes a valid RIFF header and mid/side math is exact', () => {
  const l = new Float32Array([0.5, -0.5, 1]);
  const r = new Float32Array([0.5, 0.5, -1]);
  const wav = new DataView(encodeWav([l, r], 44100));
  assert.equal(String.fromCharCode(wav.getUint8(0), wav.getUint8(1), wav.getUint8(2), wav.getUint8(3)), 'RIFF');
  assert.equal(wav.getUint16(22, true), 2);
  assert.equal(wav.getUint32(24, true), 44100);
  assert.equal(wav.byteLength, 44 + 3 * 2 * 2);
  const { mid, side } = midSide(l, r);
  assert.deepEqual(Array.from(mid), [0.5, 0, 0]);
  assert.deepEqual(Array.from(side), [0, -0.5, 1]);
});

test('HSV / RGB / HEX conversions round-trip', () => {
  for (const hex of ['#8B5CF6', '#FBBF24', '#34D399', '#000000', '#FFFFFF', '#0F172A']) {
    assert.equal(hsvToHex(hexToHsv(hex)), hex);
  }
  assert.deepEqual(hexToRgb('#abc'), { r: 170, g: 187, b: 204 });
  assert.equal(rgbToHex({ r: 255, g: 0, b: 128 }), '#FF0080');
  assert.equal(hexToRgb('nope'), null);
  const recents = pushRecentColor(['#111111', '#222222'], '#222222');
  assert.deepEqual(recents, ['#222222', '#111111']);
  assert.equal(pushRecentColor(Array.from({ length: 10 }, (_, i) => `#00000${i}`), '#FFFFFF').length, 10);
});

test('timeline ruler spans milliseconds to minutes', () => {
  assert.equal(chooseTickSteps(6000).major < 0.05, true);
  assert.equal(chooseTickSteps(2000).major, 0.05);
  assert.equal(chooseTickSteps(1.5).major, 60);
  const { major, minor } = chooseTickSteps(180);
  assert.ok(major > minor && Math.abs(major / minor - Math.round(major / minor)) < 1e-9);
  assert.equal(formatTimecodeMs(1.05), '00:01.050');
  assert.equal(formatRulerTime(125, 60), '2:05');
});

test('Wave Warp auto-flow advances phase over time and wraps', () => {
  const fx: ShaderEffect = {
    id: 'fx',
    type: 'waveWarp',
    enabled: true,
    params: { phase: 0, frequency: 6, amplitude: 10, direction: 0 },
    flowSpeed: 1,
  };
  assert.equal(evaluateShaderEffectAtFrame(fx, 0, 30).phase, 0);
  assert.equal(evaluateShaderEffectAtFrame(fx, 15, 30).phase, 180);
  const later = evaluateShaderEffectAtFrame(fx, 90, 30).phase; // 3 cycles = 1080° → wraps into 0..720
  assert.ok(later >= 0 && later <= 720);
  assert.equal(evaluateShaderEffectAtFrame({ ...fx, flowSpeed: 0 }, 90, 30).phase, 0);
});

test('multi-clip sequence layers show the active clip asset per frame', () => {
  const layer = {
    id: 'l',
    assetId: 'base',
    clips: [
      { id: 'c1', name: 'Open', assetId: 'eyes_open', startFrame: 0, endFrame: 9 },
      { id: 'c2', name: 'Blink', assetId: 'eyes_closed', startFrame: 10, endFrame: 12 },
    ],
  } as unknown as Layer;
  assert.equal(getActiveAssetId(layer, 5), 'eyes_open');
  assert.equal(getActiveAssetId(layer, 11), 'eyes_closed');
  assert.equal(getActiveAssetId(layer, 20), undefined);
  assert.equal(getActiveLayerClip(layer, 12)?.id, 'c2');
  assert.equal(getActiveAssetId({ ...layer, clips: undefined }, 20), 'base');
});

const baseProject = (extra: Record<string, unknown>) => ({
  id: 'p',
  schemaVersion: 3,
  name: 'P',
  width: 200,
  height: 200,
  fps: 30,
  durationFrames: 120,
  backgroundColor: '#000000',
  transparentBackground: false,
  rootCompositionId: 'c',
  compositions: {
    c: {
      id: 'c',
      name: 'Main',
      width: 200,
      height: 200,
      layers: [
        {
          id: 'seq',
          name: 'Face',
          type: 'image',
          visible: true,
          locked: false,
          alphaLock: false,
          opacity: 1,
          parentId: null,
          width: 100,
          height: 100,
          transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 50, anchorY: 50 },
          clips: [
            { id: 'c2', name: 'B', assetId: 'b', startFrame: 10, endFrame: 19 },
            { id: 'c1', name: 'A', assetId: 'a', startFrame: 0, endFrame: 9 },
          ],
          effects: [{ id: 'fx', type: 'waveWarp', enabled: true, params: {}, flowSpeed: 0.75 }],
        },
      ],
    },
  },
  assets: {},
  createdAt: 0,
  updatedAt: 0,
  ...extra,
});

test('serialization round-trips audio clips, layer clips and auto-flow speed', () => {
  const project = validateProjectObject(
    baseProject({
      audioSources: {
        s1: { id: 's1', name: 'Voice', mimeType: 'audio/wav', dataUrl: 'data:audio/wav;base64,AA', durationSec: 10, peaks: [0.1, 0.9] },
      },
      audioClips: [
        { id: 'a1', name: 'Voice', sourceId: 's1', track: 2, startFrame: 12, sourceInSec: 1, durationSec: 3, volume: 1.7, muted: false, solo: true, fadeInSec: 0.2, fadeOutSec: 0.4 },
        { id: 'orphan', sourceId: 'missing' },
      ],
    })
  );
  assert.equal(project.audioClips?.length, 1);
  const c = project.audioClips![0];
  assert.equal(c.track, 2);
  assert.equal(c.volume, 1.7);
  assert.equal(c.solo, true);
  assert.equal(c.fadeOutSec, 0.4);
  const layer = project.compositions.c.layers[0];
  assert.deepEqual(layer.clips?.map((x) => x.id), ['c1', 'c2']);
  assert.equal(layer.effects?.[0].flowSpeed, 0.75);
});

test('legacy single audioTrack migrates for stored projects', () => {
  const legacy = validateProjectObject(baseProject({})) as ReturnType<typeof validateProjectObject>;
  const withTrack = {
    ...legacy,
    audioTrack: {
      id: 'old',
      name: 'Old Song',
      mimeType: 'audio/mpeg',
      dataUrl: 'data:audio/mpeg;base64,AA',
      durationSec: 8,
      peaks: [0.5],
      volume: 0.6,
      muted: true,
      offsetFrames: 15,
    },
  };
  const migrated = migrateStoredProject(withTrack);
  assert.equal(migrated.audioTrack, undefined);
  assert.equal(migrated.audioClips?.[0].startFrame, 15);
  assert.equal(migrated.audioClips?.[0].muted, true);
  assert.equal(migrated.audioSources?.old.name, 'Old Song');
});

test('custom project order is applied with new projects first', () => {
  const items = [
    { id: 'a', updatedAt: 1 },
    { id: 'b', updatedAt: 2 },
    { id: 'c', updatedAt: 3 },
    { id: 'new', updatedAt: 9 },
  ];
  assert.deepEqual(applyProjectOrder(items, ['c', 'a', 'b']).map((p) => p.id), ['new', 'c', 'a', 'b']);
});

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return listSourceFiles(full);
    return /\.(ts|tsx)$/.test(name) && !name.endsWith('.test.ts') ? [full] : [];
  });
}

test('every literal t() key in the UI has an Arabic translation', () => {
  const symbols = new Set(['R', 'G', 'B', 'H', 'S', 'V', 'HEX', 'M', 'L', '1px', '10px', 'EN + العربية']);
  const missing: string[] = [];
  for (const file of listSourceFiles(join(process.cwd(), 'src'))) {
    if (file.includes('i18n/translations')) continue;
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/\bt\(\s*(['"])((?:\\.|(?!\1).)*)\1/g)) {
      const key = m[2].replace(/\\'/g, "'").replace(/\\"/g, '"');
      if (!symbols.has(key) && !(key in translations.ar)) missing.push(`${file}: ${key}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('t() switches language and fills placeholders', () => {
  useI18nStore.getState().setLang('en');
  assert.equal(t('Layers'), 'Layers');
  useI18nStore.getState().setLang('ar');
  assert.equal(t('Layers'), 'الطبقات');
  assert.equal(t('Keyframe'), 'إطار مفتاحي');
  assert.equal(t('Picked {hex}', { hex: '#FFF' }), 'تم التقاط #FFF');
  assert.equal(t('Untranslated thing'), 'Untranslated thing');
  useI18nStore.getState().setLang('en');
});
