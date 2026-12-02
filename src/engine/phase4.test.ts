import test from 'node:test';
import assert from 'node:assert/strict';
import type { Keyframe, Layer } from '../types/qamar';
import {
  applyLoopModeToFrame,
  DEFAULT_EASING_CURVE,
  EASING_PRESETS,
  evaluateLayerAtFrame,
  evaluatePropertyAtFrame,
  isLayerActiveAtFrame,
} from './animationEvaluator';
import {
  buildLocalMatrix,
  decomposeMatrixToTransform,
  repositionAnchorPreservingVisual,
  applyMatrixToPoint,
} from './transformMath';
import { validateProjectObject } from '../storage/projectSerialization';

const kf = (frame: number, value: number): Keyframe => ({
  id: `k${frame}`,
  frame,
  value,
  easing: { ...EASING_PRESETS.linear.curve },
});

function makeLayer(patch: Partial<Layer> = {}): Layer {
  return {
    id: 'l1',
    name: 'Layer',
    type: 'shape',
    visible: true,
    locked: false,
    alphaLock: false,
    opacity: 1,
    parentId: null,
    width: 100,
    height: 50,
    transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 50, anchorY: 25 },
    ...patch,
  };
}

test('core easing presets exist', () => {
  for (const key of ['linear', 'easeIn', 'easeOut', 'easeInOut', 'overshoot', 'elastic', 'bounce']) {
    assert.ok(EASING_PRESETS[key], `missing preset ${key}`);
  }
});

test('loop modes remap frames past the last keyframe', () => {
  assert.equal(applyLoopModeToFrame(15, 0, 10, 'loop'), 5);
  assert.equal(applyLoopModeToFrame(15, 0, 10, 'pingpong'), 5);
  assert.equal(applyLoopModeToFrame(18, 0, 10, 'pingpong'), 2);
  assert.equal(applyLoopModeToFrame(20, 0, 10, 'oscillate'), 0);
  assert.equal(applyLoopModeToFrame(15, 0, 10, 'none'), 15);
  assert.equal(applyLoopModeToFrame(5, 0, 10, 'loop'), 5);

  const track = [kf(0, 0), kf(10, 100)];
  assert.equal(evaluatePropertyAtFrame(0, track, 15), 100);
  assert.equal(evaluatePropertyAtFrame(0, track, 15, 'loop'), 50);
  assert.equal(evaluatePropertyAtFrame(0, track, 18, 'pingpong'), 20);
});

test('layer loopModes are honoured by evaluateLayerAtFrame', () => {
  const layer = makeLayer({
    keyframes: { rotation: [kf(0, 0), kf(10, 90)] },
    loopModes: { rotation: 'loop' },
  });
  assert.equal(evaluateLayerAtFrame(layer, 15, 30).transform.rotation, 45);
});

test('skew is applied in the local matrix and anchor reposition keeps visuals', () => {
  const t = { x: 200, y: 100, scaleX: 1.5, scaleY: 0.8, rotation: 20, skewX: 15, skewY: 0, anchorX: 50, anchorY: 25 };
  const m = buildLocalMatrix(t);
  const anchorWorld = applyMatrixToPoint(m, { x: 50, y: 25 });
  assert.ok(Math.abs(anchorWorld.x - 200) < 1e-6 && Math.abs(anchorWorld.y - 100) < 1e-6);

  const moved = repositionAnchorPreservingVisual(t, 0, 0);
  const m2 = buildLocalMatrix(moved);
  const corner1 = applyMatrixToPoint(m, { x: 100, y: 50 });
  const corner2 = applyMatrixToPoint(m2, { x: 100, y: 50 });
  assert.ok(Math.abs(corner1.x - corner2.x) < 0.05 && Math.abs(corner1.y - corner2.y) < 0.05);

  const decomposed = decomposeMatrixToTransform(m, 50, 25);
  const m3 = buildLocalMatrix(decomposed);
  for (const key of ['a', 'b', 'c', 'd'] as const) {
    assert.ok(Math.abs(m[key] - m3[key]) < 1e-3, `matrix ${key} mismatch`);
  }
});

test('in/out frames gate layer visibility', () => {
  const layer = makeLayer({ inFrame: 10, outFrame: 20 });
  assert.equal(isLayerActiveAtFrame(layer, 9), false);
  assert.equal(isLayerActiveAtFrame(layer, 10), true);
  assert.equal(isLayerActiveAtFrame(layer, 20), true);
  assert.equal(isLayerActiveAtFrame(layer, 21), false);
  assert.equal(isLayerActiveAtFrame(makeLayer(), 999), true);
});

test('serialization keeps skew, loop modes and in/out frames', () => {
  const layer = makeLayer({
    transform: { x: 1, y: 2, scaleX: 1, scaleY: 1, rotation: 0, skewX: 12, anchorX: 0, anchorY: 0 },
    keyframes: { skewX: [{ id: 'a', frame: 0, value: 12, easing: { ...DEFAULT_EASING_CURVE } }] },
    loopModes: { skewX: 'pingpong' },
    inFrame: 4,
    outFrame: 40,
  });
  const project = validateProjectObject({
    id: 'p',
    schemaVersion: 3,
    name: 'P',
    width: 100,
    height: 100,
    fps: 30,
    durationFrames: 60,
    backgroundColor: '#000000',
    transparentBackground: false,
    rootCompositionId: 'c',
    compositions: { c: { id: 'c', name: 'Main', width: 100, height: 100, layers: [layer] } },
    assets: {},
    createdAt: 0,
    updatedAt: 0,
  });
  const out = project.compositions.c.layers[0];
  assert.equal(out.transform.skewX, 12);
  assert.equal(out.loopModes?.skewX, 'pingpong');
  assert.equal(out.inFrame, 4);
  assert.equal(out.outFrame, 40);
  assert.equal(out.keyframes?.skewX?.length, 1);
});
