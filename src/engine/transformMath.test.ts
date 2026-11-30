import test from 'node:test';
import assert from 'node:assert/strict';
import type { Layer } from '../types/qamar';
import {
  applyMatrixToPoint,
  buildLocalMatrix,
  compositionToScreen,
  getLayerWorldMatrix,
  reparentLayerTransform,
  repositionAnchorPreservingVisual,
  screenToComposition,
  wouldCreateCycle,
} from './transformMath';

function makeLayer(overrides: Partial<Layer> & { id: string }): Layer {
  return {
    name: overrides.id,
    type: 'shape',
    visible: true,
    locked: false,
    alphaLock: false,
    opacity: 1,
    parentId: null,
    width: 100,
    height: 100,
    transform: {
      x: 0,
      y: 0,
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
      anchorX: 50,
      anchorY: 50,
    },
    ...overrides,
  };
}

test('parent-child rigging inherits translation, rotation, and scale', () => {
  const parent = makeLayer({
    id: 'parent',
    transform: { x: 200, y: 100, scaleX: 2, scaleY: 2, rotation: 90, anchorX: 0, anchorY: 0 },
  });
  const child = makeLayer({
    id: 'child',
    parentId: 'parent',
    transform: { x: 50, y: 0, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0, anchorY: 0 },
  });

  const world = getLayerWorldMatrix('child', [parent, child]);
  const originInWorld = applyMatrixToPoint(world, { x: 0, y: 0 });

  // Local (50, 0) scaled by 2 -> (100, 0), rotated 90 deg -> (0, 100), translated by (200, 100) -> (200, 200)
  assert.ok(Math.abs(originInWorld.x - 200) < 1e-6);
  assert.ok(Math.abs(originInWorld.y - 200) < 1e-6);
});

test('wouldCreateCycle prevents self-parenting and ancestor cycles', () => {
  const a = makeLayer({ id: 'a', parentId: null });
  const b = makeLayer({ id: 'b', parentId: 'a' });
  const c = makeLayer({ id: 'c', parentId: 'b' });
  const layers = [a, b, c];

  assert.equal(wouldCreateCycle('a', 'a', layers), true);
  assert.equal(wouldCreateCycle('a', 'c', layers), true);
  assert.equal(wouldCreateCycle('b', 'c', layers), true);
  assert.equal(wouldCreateCycle('c', 'a', layers), false);
  assert.equal(wouldCreateCycle('c', null, layers), false);
});

test('reparentLayerTransform preserves world visual position across parent switch', () => {
  const parent = makeLayer({
    id: 'parent',
    transform: { x: 300, y: 250, scaleX: 1.5, scaleY: 1.5, rotation: 45, anchorX: 50, anchorY: 50 },
  });
  const child = makeLayer({
    id: 'child',
    parentId: null,
    transform: { x: 420, y: 310, scaleX: 0.8, scaleY: 0.8, rotation: 15, anchorX: 25, anchorY: 25 },
  });

  const beforeWorld = getLayerWorldMatrix('child', [parent, child]);
  const beforeCorner = applyMatrixToPoint(beforeWorld, { x: 100, y: 100 });

  const newTransform = reparentLayerTransform(child, 'parent', [parent, child]);
  const updatedChild: Layer = { ...child, parentId: 'parent', transform: newTransform };

  const afterWorld = getLayerWorldMatrix('child', [parent, updatedChild]);
  const afterCorner = applyMatrixToPoint(afterWorld, { x: 100, y: 100 });

  assert.ok(Math.abs(beforeCorner.x - afterCorner.x) < 0.05);
  assert.ok(Math.abs(beforeCorner.y - afterCorner.y) < 0.05);
});

test('repositionAnchorPreservingVisual moves pivot without shifting rendered corners', () => {
  const t = {
    x: 500,
    y: 400,
    scaleX: 1.25,
    scaleY: 0.75,
    rotation: 33,
    anchorX: 50,
    anchorY: 50,
  };
  const mBefore = buildLocalMatrix(t);
  const tlBefore = applyMatrixToPoint(mBefore, { x: 0, y: 0 });
  const brBefore = applyMatrixToPoint(mBefore, { x: 100, y: 100 });

  const tAfter = repositionAnchorPreservingVisual(t, 10, 90);
  const mAfter = buildLocalMatrix(tAfter);
  const tlAfter = applyMatrixToPoint(mAfter, { x: 0, y: 0 });
  const brAfter = applyMatrixToPoint(mAfter, { x: 100, y: 100 });

  assert.equal(tAfter.anchorX, 10);
  assert.equal(tAfter.anchorY, 90);
  assert.ok(Math.abs(tlBefore.x - tlAfter.x) < 0.05);
  assert.ok(Math.abs(tlBefore.y - tlAfter.y) < 0.05);
  assert.ok(Math.abs(brBefore.x - brAfter.x) < 0.05);
  assert.ok(Math.abs(brBefore.y - brAfter.y) < 0.05);
});

test('screenToComposition and compositionToScreen invert cleanly with zoom, pan, and rotation', () => {
  const viewport = { x: 640, y: 410, zoom: 1.4, rotation: -27 };
  const original = { x: 312.5, y: 789.25 };
  const screen = compositionToScreen(original, viewport, 1080, 1920);
  const roundTrip = screenToComposition(screen, viewport, 1080, 1920);

  assert.ok(Math.abs(roundTrip.x - original.x) < 1e-6);
  assert.ok(Math.abs(roundTrip.y - original.y) < 1e-6);
});
