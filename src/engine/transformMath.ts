import type { Layer, LayerTransform, ViewportTransform } from '../types/qamar';

/**
 * 2D affine matrix in column-major-like PixiJS convention:
 * | a  c  tx |
 * | b  d  ty |
 * | 0  0   1 |
 */
export interface Mat2D {
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export const DEG_TO_RAD = Math.PI / 180;
export const RAD_TO_DEG = 180 / Math.PI;

export function identityMatrix(): Mat2D {
  return { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
}

export function multiplyMatrices(m1: Mat2D, m2: Mat2D): Mat2D {
  return {
    a: m1.a * m2.a + m1.c * m2.b,
    b: m1.b * m2.a + m1.d * m2.b,
    c: m1.a * m2.c + m1.c * m2.d,
    d: m1.b * m2.c + m1.d * m2.d,
    tx: m1.a * m2.tx + m1.c * m2.ty + m1.tx,
    ty: m1.b * m2.tx + m1.d * m2.ty + m1.ty,
  };
}

export function invertMatrix(m: Mat2D): Mat2D {
  const det = m.a * m.d - m.b * m.c;
  if (Math.abs(det) < 1e-10) {
    return identityMatrix();
  }
  const invDet = 1 / det;
  return {
    a: m.d * invDet,
    b: -m.b * invDet,
    c: -m.c * invDet,
    d: m.a * invDet,
    tx: (m.c * m.ty - m.d * m.tx) * invDet,
    ty: (m.b * m.tx - m.a * m.ty) * invDet,
  };
}

export function applyMatrixToPoint(m: Mat2D, p: Point2D): Point2D {
  return {
    x: m.a * p.x + m.c * p.y + m.tx,
    y: m.b * p.x + m.d * p.y + m.ty,
  };
}

/**
 * Matches PixiJS Container local transform (including skew):
 * T(x, y) * R(rotation) * K(skewX, skewY) * S(scaleX, scaleY) * T(-anchorX, -anchorY)
 * using Pixi's convention a = cos(r + ky) * sx, b = sin(r + ky) * sx,
 * c = -sin(r - kx) * sy, d = cos(r - kx) * sy.
 */
export function buildLinearPart(t: LayerTransform): { a: number; b: number; c: number; d: number } {
  const rad = t.rotation * DEG_TO_RAD;
  const kx = (t.skewX ?? 0) * DEG_TO_RAD;
  const ky = (t.skewY ?? 0) * DEG_TO_RAD;
  return {
    a: Math.cos(rad + ky) * t.scaleX,
    b: Math.sin(rad + ky) * t.scaleX,
    c: -Math.sin(rad - kx) * t.scaleY,
    d: Math.cos(rad - kx) * t.scaleY,
  };
}

export function buildLocalMatrix(t: LayerTransform): Mat2D {
  const { a, b, c, d } = buildLinearPart(t);
  const tx = t.x - (a * t.anchorX + c * t.anchorY);
  const ty = t.y - (b * t.anchorX + d * t.anchorY);
  return { a, b, c, d, tx, ty };
}

/**
 * Computes the world (composition-space) matrix of a layer, resolving its
 * parentId chain while safely guarding against accidental cycles.
 */
export function getLayerWorldMatrix(layerId: string, layers: Layer[]): Mat2D {
  const map = new Map<string, Layer>();
  for (const layer of layers) {
    map.set(layer.id, layer);
  }

  const chain: Layer[] = [];
  const visited = new Set<string>();
  let current = map.get(layerId);
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    chain.push(current);
    current = current.parentId ? map.get(current.parentId) : undefined;
  }

  let world = identityMatrix();
  for (let i = chain.length - 1; i >= 0; i--) {
    world = multiplyMatrices(world, buildLocalMatrix(chain[i].transform));
  }
  return world;
}

/**
 * Computes the parent's world matrix (identity if layer has no parent).
 */
export function getParentWorldMatrix(layer: Layer, layers: Layer[]): Mat2D {
  if (!layer.parentId) return identityMatrix();
  return getLayerWorldMatrix(layer.parentId, layers);
}

/**
 * Checks whether setting `childId.parentId = candidateParentId` would create a cycle.
 */
export function wouldCreateCycle(
  childId: string,
  candidateParentId: string | null,
  layers: Layer[]
): boolean {
  if (!candidateParentId) return false;
  if (candidateParentId === childId) return true;

  const map = new Map<string, Layer>();
  for (const l of layers) map.set(l.id, l);

  const visited = new Set<string>();
  let current = map.get(candidateParentId);
  while (current && !visited.has(current.id)) {
    if (current.id === childId) return true;
    visited.add(current.id);
    current = current.parentId ? map.get(current.parentId) : undefined;
  }
  return false;
}

/**
 * Decomposes an affine matrix M = T(tx, ty) * R(rot) * S(sx, sy) * T(-ax, -ay)
 * back into a LayerTransform given the desired local anchor (anchorX, anchorY).
 */
export function decomposeMatrixToTransform(
  m: Mat2D,
  anchorX: number,
  anchorY: number
): LayerTransform {
  const scaleX = Math.hypot(m.a, m.b);
  const det = m.a * m.d - m.b * m.c;
  const scaleYSign = det < 0 ? -1 : 1;
  const scaleY = Math.hypot(m.c, m.d) * scaleYSign;

  const rotation = Math.atan2(m.b, m.a) * RAD_TO_DEG;
  // Residual shear expressed as skewX (skewY is folded into rotation)
  const safeSy = scaleY || 1;
  const phi = Math.atan2(-m.c / safeSy, m.d / safeSy) * RAD_TO_DEG;
  let skewX = normalizeAngle(rotation - phi);
  if (Math.abs(skewX) < 1e-4) skewX = 0;

  // Position is where local (anchorX, anchorY) lands under M
  const pos = applyMatrixToPoint(m, { x: anchorX, y: anchorY });

  const result: LayerTransform = {
    x: roundTo(pos.x, 2),
    y: roundTo(pos.y, 2),
    scaleX: roundTo(scaleX || 1, 4),
    scaleY: roundTo(scaleY || 1, 4),
    rotation: normalizeAngle(roundTo(rotation, 2)),
    anchorX,
    anchorY,
  };
  if (skewX !== 0) {
    result.skewX = roundTo(skewX, 2);
    result.skewY = 0;
  }
  return result;
}

/**
 * Converts a layer's transform when changing its parentId so that its visual
 * position, scale, and rotation on the composition remain unchanged.
 */
export function reparentLayerTransform(
  layer: Layer,
  newParentId: string | null,
  layers: Layer[]
): LayerTransform {
  const currentWorld = getLayerWorldMatrix(layer.id, layers);
  const newParentWorld = newParentId ? getLayerWorldMatrix(newParentId, layers) : identityMatrix();
  const invNewParent = invertMatrix(newParentWorld);
  const newLocal = multiplyMatrices(invNewParent, currentWorld);

  return decomposeMatrixToTransform(
    newLocal,
    layer.transform.anchorX,
    layer.transform.anchorY
  );
}

/**
 * Moves a layer's local anchor point to (newAnchorX, newAnchorY) while adjusting
 * (x, y) so the layer's rendered pixels do not shift on the canvas.
 */
export function repositionAnchorPreservingVisual(
  t: LayerTransform,
  newAnchorX: number,
  newAnchorY: number
): LayerTransform {
  const dx = newAnchorX - t.anchorX;
  const dy = newAnchorY - t.anchorY;
  const { a, b, c, d } = buildLinearPart(t);

  const worldDx = a * dx + c * dy;
  const worldDy = b * dx + d * dy;

  return {
    ...t,
    x: roundTo(t.x + worldDx, 2),
    y: roundTo(t.y + worldDy, 2),
    anchorX: roundTo(newAnchorX, 2),
    anchorY: roundTo(newAnchorY, 2),
  };
}

/**
 * Builds the viewport matrix mapping composition/artboard coordinates to screen CSS pixels.
 * Pivots rotation & zoom around the artboard center (compWidth/2, compHeight/2) positioned at viewport (x, y).
 */
export function buildViewportMatrix(
  viewport: ViewportTransform,
  compWidth: number,
  compHeight: number
): Mat2D {
  const rad = viewport.rotation * DEG_TO_RAD;
  const cos = Math.cos(rad) * viewport.zoom;
  const sin = Math.sin(rad) * viewport.zoom;
  const cx = compWidth / 2;
  const cy = compHeight / 2;

  return {
    a: cos,
    b: sin,
    c: -sin,
    d: cos,
    tx: viewport.x - (cos * cx - sin * cy),
    ty: viewport.y - (sin * cx + cos * cy),
  };
}

export function screenToComposition(
  screenPt: Point2D,
  viewport: ViewportTransform,
  compWidth: number,
  compHeight: number
): Point2D {
  const inv = invertMatrix(buildViewportMatrix(viewport, compWidth, compHeight));
  return applyMatrixToPoint(inv, screenPt);
}

export function compositionToScreen(
  compPt: Point2D,
  viewport: ViewportTransform,
  compWidth: number,
  compHeight: number
): Point2D {
  const mat = buildViewportMatrix(viewport, compWidth, compHeight);
  return applyMatrixToPoint(mat, compPt);
}

/**
 * Converts a point in composition coordinates to a layer's local pixel coordinates.
 */
export function compositionToLayerLocal(
  compPt: Point2D,
  layerId: string,
  layers: Layer[]
): Point2D {
  const world = getLayerWorldMatrix(layerId, layers);
  return applyMatrixToPoint(invertMatrix(world), compPt);
}

/**
 * Returns the 4 corners (TL, TR, BR, BL) and anchor point of a layer in composition coordinates.
 */
export function getLayerWorldCorners(layer: Layer, layers: Layer[]): {
  tl: Point2D;
  tr: Point2D;
  br: Point2D;
  bl: Point2D;
  anchor: Point2D;
  topMid: Point2D;
} {
  const m = getLayerWorldMatrix(layer.id, layers);
  return {
    tl: applyMatrixToPoint(m, { x: 0, y: 0 }),
    tr: applyMatrixToPoint(m, { x: layer.width, y: 0 }),
    br: applyMatrixToPoint(m, { x: layer.width, y: layer.height }),
    bl: applyMatrixToPoint(m, { x: 0, y: layer.height }),
    anchor: applyMatrixToPoint(m, { x: layer.transform.anchorX, y: layer.transform.anchorY }),
    topMid: applyMatrixToPoint(m, { x: layer.width / 2, y: 0 }),
  };
}

/**
 * Hit-tests a composition point against a layer's local bounding box [0..width, 0..height].
 */
export function hitTestLayer(compPt: Point2D, layer: Layer, layers: Layer[]): boolean {
  if (!layer.visible || layer.locked) return false;
  const local = compositionToLayerLocal(compPt, layer.id, layers);
  return local.x >= 0 && local.x <= layer.width && local.y >= 0 && local.y <= layer.height;
}

/**
 * Converts a composition-space translation delta (dx, dy) into a layer's parent-space delta.
 */
export function compositionDeltaToParentDelta(
  delta: Point2D,
  layer: Layer,
  layers: Layer[]
): Point2D {
  const parentWorld = getParentWorldMatrix(layer, layers);
  const inv = invertMatrix(parentWorld);
  // Linear part only (ignore tx, ty)
  return {
    x: inv.a * delta.x + inv.c * delta.y,
    y: inv.b * delta.x + inv.d * delta.y,
  };
}

export function normalizeAngle(deg: number): number {
  let a = ((deg + 180) % 360 + 360) % 360 - 180;
  if (Object.is(a, -0)) a = 0;
  return a;
}

export function roundTo(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  const res = Math.round(value * factor) / factor;
  return Object.is(res, -0) ? 0 : res;
}
