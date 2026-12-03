import type { Composition, Keyframe, Layer, OCCharacter, Project, RasterAsset } from '../types/qamar';
import { reparentLayerTransform } from './transformMath';

let idCounter = 0;
export function makeOcId(prefix: string): string {
  idCounter = (idCounter + 1) % 1_000_000;
  return `${prefix}_${Date.now().toString(36)}_${idCounter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Ids of the chosen layers plus every descendant (children follow their rig parent). */
export function expandWithDescendants(layers: Layer[], chosen: Iterable<string>): Set<string> {
  const out = new Set(chosen);
  let grew = true;
  while (grew) {
    grew = false;
    for (const l of layers) {
      if (!out.has(l.id) && l.parentId && out.has(l.parentId)) {
        out.add(l.id);
        grew = true;
      }
    }
  }
  return out;
}

function collectAssetIds(layer: Layer, into: Set<string>): void {
  if (layer.assetId) into.add(layer.assetId);
  for (const c of layer.clips ?? []) into.add(c.assetId);
}

/**
 * Captures a character rig from a composition: the selected layers (+descendants) in stacking
 * order, the raster assets and nested group compositions they use. Layers whose parent is not part
 * of the rig get their parent baked into their transform so they don't jump.
 */
export function collectRig(
  project: Project,
  comp: Composition,
  chosen: Iterable<string>
): Pick<OCCharacter, 'layers' | 'assets' | 'compositions' | 'sourceWidth' | 'sourceHeight'> {
  const ids = expandWithDescendants(comp.layers, chosen);
  const layers: Layer[] = [];
  const assetIds = new Set<string>();
  const compositions: Record<string, Composition> = {};

  const visitComp = (c: Composition, depth: number) => {
    if (depth > 8) return;
    for (const l of c.layers) {
      collectAssetIds(l, assetIds);
      if (l.type === 'group' && l.compositionId && project.compositions[l.compositionId] && !compositions[l.compositionId]) {
        compositions[l.compositionId] = structuredClone(project.compositions[l.compositionId]);
        visitComp(project.compositions[l.compositionId], depth + 1);
      }
    }
  };

  for (const layer of comp.layers) {
    if (!ids.has(layer.id)) continue;
    let copy = structuredClone(layer);
    if (copy.parentId && !ids.has(copy.parentId)) {
      copy = { ...copy, parentId: null, transform: reparentLayerTransform(layer, null, comp.layers) };
    }
    layers.push(copy);
  }
  visitComp({ ...comp, layers }, 0);

  const assets: Record<string, RasterAsset> = {};
  for (const id of assetIds) if (project.assets[id]) assets[id] = { ...project.assets[id] };
  return { layers, assets, compositions, sourceWidth: comp.width, sourceHeight: comp.height };
}

function remapKeyframes<T extends Record<string, Keyframe[] | undefined>>(tracks: T | undefined): T | undefined {
  if (!tracks) return tracks;
  const out: Record<string, Keyframe[] | undefined> = {};
  for (const [k, track] of Object.entries(tracks)) {
    out[k] = track?.map((kf) => ({ ...kf, id: makeOcId('kf') }));
  }
  return out as T;
}

function remapLayer(
  layer: Layer,
  layerIds: Map<string, string>,
  assetIds: Map<string, string>,
  compIds: Map<string, string>
): Layer {
  return {
    ...layer,
    id: layerIds.get(layer.id) ?? makeOcId('layer'),
    parentId: layer.parentId ? layerIds.get(layer.parentId) ?? null : null,
    assetId: layer.assetId ? assetIds.get(layer.assetId) ?? layer.assetId : undefined,
    compositionId: layer.compositionId ? compIds.get(layer.compositionId) ?? layer.compositionId : undefined,
    clips: layer.clips?.map((c) => ({ ...c, id: makeOcId('clip'), assetId: assetIds.get(c.assetId) ?? c.assetId })),
    keyframes: remapKeyframes(layer.keyframes),
    effects: layer.effects?.map((fx) => ({ ...fx, id: makeOcId('fx'), keyframes: remapKeyframes(fx.keyframes) })),
    modifiers: layer.modifiers?.map((m) => ({ ...m, id: makeOcId('mod') })),
  };
}

/**
 * Deep-clones a library character with fresh unique ids for layers, assets, nested comps,
 * clips, effects, modifiers and keyframes, centred into a destination composition size.
 * The library master is never mutated.
 */
export function instantiateRig(
  oc: Pick<OCCharacter, 'id' | 'layers' | 'assets' | 'compositions' | 'sourceWidth' | 'sourceHeight'>,
  destWidth: number,
  destHeight: number
): { layers: Layer[]; assets: Record<string, RasterAsset>; compositions: Record<string, Composition>; rootIds: string[] } {
  const assetIds = new Map<string, string>();
  for (const id of Object.keys(oc.assets)) assetIds.set(id, makeOcId('asset'));
  const compIds = new Map<string, string>();
  for (const id of Object.keys(oc.compositions)) compIds.set(id, makeOcId('comp'));

  const layerIds = new Map<string, string>();
  for (const l of oc.layers) layerIds.set(l.id, makeOcId('layer'));
  const dx = (destWidth - oc.sourceWidth) / 2;
  const dy = (destHeight - oc.sourceHeight) / 2;

  const rootIds: string[] = [];
  const layers = oc.layers.map((src) => {
    const l = remapLayer(structuredClone(src), layerIds, assetIds, compIds);
    if (!l.parentId) {
      rootIds.push(l.id);
      l.ocId = oc.id;
      // Keep the rig's position relative to the frame centre when canvas sizes differ
      l.transform = { ...l.transform, x: l.transform.x + dx, y: l.transform.y + dy };
      if (l.keyframes?.x) l.keyframes.x = l.keyframes.x.map((k) => ({ ...k, value: k.value + dx }));
      if (l.keyframes?.y) l.keyframes.y = l.keyframes.y.map((k) => ({ ...k, value: k.value + dy }));
    } else {
      delete l.ocId;
    }
    return l;
  });

  const assets: Record<string, RasterAsset> = {};
  for (const [oldId, asset] of Object.entries(oc.assets)) {
    const id = assetIds.get(oldId)!;
    assets[id] = { ...asset, id };
  }

  const compositions: Record<string, Composition> = {};
  for (const [oldId, comp] of Object.entries(oc.compositions)) {
    const nestedLayerIds = new Map<string, string>();
    for (const l of comp.layers) nestedLayerIds.set(l.id, makeOcId('layer'));
    const id = compIds.get(oldId)!;
    compositions[id] = {
      ...structuredClone(comp),
      id,
      layers: comp.layers.map((l) => remapLayer(structuredClone(l), nestedLayerIds, assetIds, compIds)),
    };
  }
  return { layers, assets, compositions, rootIds };
}

/** Explicit colours used by a rig (shape/text fills & strokes, glow colours). */
export function explicitRigColors(layers: Layer[]): string[] {
  const out: string[] = [];
  for (const l of layers) {
    if (l.type === 'shape') {
      if (l.fillColor) out.push(l.fillColor);
      if (l.strokeColor && (l.strokeWidth ?? 0) > 0) out.push(l.strokeColor);
    }
    if (l.type === 'text' && l.textStyle) {
      out.push(l.textStyle.fillColor);
      if (l.textStyle.strokeWidth > 0) out.push(l.textStyle.strokeColor);
    }
    for (const fx of l.effects ?? []) if (fx.color) out.push(fx.color);
  }
  return out;
}

/** Normalises and de-duplicates colours, merging near-identical ones, capped at `max`. */
export function dedupeColors(colors: string[], max = 8): string[] {
  const out: string[] = [];
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  for (const raw of colors) {
    const c = raw.trim().toUpperCase();
    if (!/^#[0-9A-F]{6}$/.test(c)) continue;
    const [r, g, b] = rgb(c);
    const close = out.some((o) => {
      const [r2, g2, b2] = rgb(o);
      return Math.abs(r - r2) + Math.abs(g - g2) + Math.abs(b - b2) < 36;
    });
    if (!close) out.push(c);
    if (out.length >= max) break;
  }
  return out;
}

/** Dominant colours of raster assets (browser only), most common first. */
export async function sampleAssetColors(assets: RasterAsset[], perAsset = 4): Promise<string[]> {
  const results: string[] = [];
  for (const asset of assets.slice(0, 12)) {
    const img = await new Promise<HTMLImageElement | null>((resolve) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => resolve(null);
      i.src = asset.dataUrl;
    });
    if (!img) continue;
    const c = document.createElement('canvas');
    c.width = 48;
    c.height = 48;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) continue;
    ctx.drawImage(img, 0, 0, 48, 48);
    const { data } = ctx.getImageData(0, 0, 48, 48);
    const buckets = new Map<string, { n: number; r: number; g: number; b: number }>();
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 160) continue;
      const key = `${data[i] >> 5}-${data[i + 1] >> 5}-${data[i + 2] >> 5}`;
      const bk = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
      bk.n++;
      bk.r += data[i];
      bk.g += data[i + 1];
      bk.b += data[i + 2];
      buckets.set(key, bk);
    }
    const top = [...buckets.values()].sort((a, b) => b.n - a.n).slice(0, perAsset);
    for (const bk of top) {
      const hex = [bk.r, bk.g, bk.b].map((v) => Math.round(v / bk.n).toString(16).padStart(2, '0')).join('');
      results.push(`#${hex}`.toUpperCase());
    }
  }
  return results;
}

/** Crops a transparent render to its visible pixels and fits it into a square thumbnail. */
export function trimToThumbnail(source: HTMLCanvasElement, size = 256, pad = 12): string {
  const ctx = source.getContext('2d', { willReadFrequently: true });
  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const octx = out.getContext('2d');
  if (!ctx || !octx) return '';
  const { width: w, height: h } = source;
  const { data } = ctx.getImageData(0, 0, w, h);
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 8) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return out.toDataURL('image/png');
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const scale = Math.min((size - pad * 2) / bw, (size - pad * 2) / bh);
  octx.drawImage(source, minX, minY, bw, bh, (size - bw * scale) / 2, (size - bh * scale) / 2, bw * scale, bh * scale);
  return out.toDataURL('image/png');
}
