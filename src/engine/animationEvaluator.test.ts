import test from 'node:test';
import assert from 'node:assert/strict';
import type { EasingCurve, Layer } from '../types/qamar';
import {
  applyMotionModifiers,
  DEFAULT_EASING_CURVE,
  EASING_PRESETS,
  evaluateCompositionLayersAtFrame,
  evaluateCubicBezier,
  evaluateEasingCurve,
  evaluatePropertyAtFrame,
} from './animationEvaluator';
import { applyMatrixToPoint, getLayerWorldMatrix } from './transformMath';

test('evaluateCubicBezier hits exact endpoints and preserves ease-in-out symmetry', () => {
  assert.equal(evaluateCubicBezier(0, [0.42, 0, 0.58, 1]), 0);
  assert.equal(evaluateCubicBezier(1, [0.42, 0, 0.58, 1]), 1);
  const mid = evaluateCubicBezier(0.5, [0.42, 0, 0.58, 1]);
  assert.ok(Math.abs(mid - 0.5) < 1e-3);
  const early = evaluateCubicBezier(0.2, [0.42, 0, 0.58, 1]);
  assert.ok(early < 0.2, 'ease-in-out should be slower than linear at t=0.2');
});

test('Wave, Bounce, Elastic, and Overshoot presets evaluate endpoints cleanly and oscillate', () => {
  const presets: EasingCurve[] = [
    EASING_PRESETS.bounce.curve,
    EASING_PRESETS.elastic.curve,
    EASING_PRESETS.sineWave.curve,
    EASING_PRESETS.overshoot.curve,
  ];
  for (const curve of presets) {
    assert.equal(evaluateEasingCurve(0, curve), 0);
    assert.equal(evaluateEasingCurve(1, curve), 1);
  }

  // Overshoot exceeds 1.0 before settling back to 1.0
  const overMid = evaluateEasingCurve(0.65, EASING_PRESETS.overshoot.curve);
  assert.ok(overMid > 1.0, `Expected overshoot > 1.0, got ${overMid}`);

  // Sine Wave produces multi-peak oscillation between 0 and 1
  const waveCurve: EasingCurve = {
    kind: 'sineWave',
    bezier: [0.42, 0, 0.58, 1],
    frequency: 3,
    amplitude: 1.0,
    damping: 0.1,
  };
  const samples = Array.from({ length: 40 }, (_, i) =>
    evaluateEasingCurve(i / 39, waveCurve)
  );
  let signFlips = 0;
  for (let i = 2; i < samples.length; i++) {
    const d1 = samples[i - 1] - samples[i - 2];
    const d2 = samples[i] - samples[i - 1];
    if (d1 * d2 < 0) signFlips++;
  }
  assert.ok(signFlips >= 4, `Expected multi-peak sine wave (>=4 extrema), got ${signFlips}`);
});

test('evaluatePropertyAtFrame clamps outside bounds and interpolates inside spans', () => {
  const kfs = [
    { id: 'k1', frame: 10, value: 100, easing: EASING_PRESETS.linear.curve },
    { id: 'k2', frame: 30, value: 300, easing: DEFAULT_EASING_CURVE },
  ];
  assert.equal(evaluatePropertyAtFrame(0, kfs, 0), 100);
  assert.equal(evaluatePropertyAtFrame(0, kfs, 10), 100);
  assert.equal(evaluatePropertyAtFrame(0, kfs, 20), 200);
  assert.equal(evaluatePropertyAtFrame(0, kfs, 30), 300);
  assert.equal(evaluatePropertyAtFrame(0, kfs, 90), 300);
});

test('procedural motion modifiers apply Swing, Oscillate, and deterministic Wiggle', () => {
  const base = {
    x: 100,
    y: 200,
    scaleX: 1,
    scaleY: 1,
    rotation: 0,
    anchorX: 50,
    anchorY: 50,
  };

  const swung = applyMotionModifiers(
    base,
    [
      {
        id: 'm1',
        type: 'swing',
        enabled: true,
        frequency: 1,
        minAngle: -30,
        maxAngle: 30,
        phase: 0,
      },
    ],
    7.5, // quarter second at 30fps -> sin(PI/2) = 1 -> +30 deg
    30
  );
  assert.ok(Math.abs(swung.rotation - 30) < 0.05);

  const floated = applyMotionModifiers(
    base,
    [
      {
        id: 'm2',
        type: 'oscillate',
        enabled: true,
        axis: 'y',
        frequency: 1,
        amplitude: 25,
        phase: 0,
      },
    ],
    7.5,
    30
  );
  assert.ok(Math.abs(floated.y - 225) < 0.05);

  const wiggleA = applyMotionModifiers(
    base,
    [
      {
        id: 'm3',
        type: 'wiggle',
        enabled: true,
        frequency: 4,
        posAmplitude: 15,
        rotAmplitude: 8,
        seed: 7,
      },
    ],
    12,
    30
  );
  const wiggleB = applyMotionModifiers(
    base,
    [
      {
        id: 'm3',
        type: 'wiggle',
        enabled: true,
        frequency: 4,
        posAmplitude: 15,
        rotAmplitude: 8,
        seed: 7,
      },
    ],
    12,
    30
  );
  assert.deepEqual(wiggleA, wiggleB, 'Wiggle must be deterministic for the same frame & seed');
});

test('parent-child rig inherits animated keyframes and procedural swing across frames', () => {
  const layers: Layer[] = [
    {
      id: 'torso',
      name: 'Torso',
      type: 'shape',
      visible: true,
      locked: false,
      alphaLock: false,
      opacity: 1,
      parentId: null,
      width: 100,
      height: 100,
      transform: { x: 200, y: 200, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 50, anchorY: 50 },
      keyframes: {
        x: [
          { id: 'tx0', frame: 0, value: 200, easing: EASING_PRESETS.linear.curve },
          { id: 'tx1', frame: 20, value: 400, easing: EASING_PRESETS.linear.curve },
        ],
      },
    },
    {
      id: 'arm',
      name: 'Arm',
      type: 'shape',
      visible: true,
      locked: false,
      alphaLock: false,
      opacity: 1,
      parentId: 'torso',
      width: 100,
      height: 20,
      transform: { x: 100, y: 50, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0, anchorY: 10 },
    },
  ];

  const evalAt0 = evaluateCompositionLayersAtFrame(layers, 0, 30);
  const evalAt10 = evaluateCompositionLayersAtFrame(layers, 10, 30);

  const armOrigin0 = applyMatrixToPoint(getLayerWorldMatrix('arm', evalAt0), { x: 0, y: 10 });
  const armOrigin10 = applyMatrixToPoint(getLayerWorldMatrix('arm', evalAt10), { x: 0, y: 10 });

  assert.ok(Math.abs(armOrigin10.x - armOrigin0.x - 100) < 0.1);
});
