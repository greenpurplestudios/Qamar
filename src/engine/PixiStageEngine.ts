import {
  Application,
  CanvasSource,
  Container,
  Graphics,
  Matrix,
  RenderTexture,
  Sprite,
  Texture,
  TilingSprite,
} from 'pixi.js';
import 'pixi.js/advanced-blend-modes';
import type {
  Composition,
  Layer,
  Project,
  ShapeKind,
  ToolType,
  ViewportTransform,
} from '../types/qamar';
import {
  compositionDeltaToParentDelta,
  compositionToLayerLocal,
  compositionToScreen,
  DEG_TO_RAD,
  getLayerWorldCorners,
  getLayerWorldMatrix,
  hitTestLayer,
  normalizeAngle,
  RAD_TO_DEG,
  roundTo,
  screenToComposition,
  type Point2D,
} from './transformMath';
import {
  evaluateCompositionLayersAtFrame,
  getActiveAssetId,
  isLayerActiveAtFrame,
} from './animationEvaluator';
import { DEFAULT_TEXT_STYLE, textCanvasCache } from './textRenderer';
import { rasterCache } from './rasterCache';
import { shaderFilterPool } from './shaderFilters';
import { fitRect, paintGradient, resolveBackground } from './background';

type DragMode =
  | { kind: 'none' }
  | { kind: 'pan'; startScreen: Point2D; startViewport: ViewportTransform }
  | {
      kind: 'move';
      layerId: string;
      startComp: Point2D;
      startLocalX: number;
      startLocalY: number;
      moved: boolean;
    }
  | {
      kind: 'rotate';
      layerId: string;
      anchorScreen: Point2D;
      startAngleDeg: number;
      startLayerRotation: number;
    }
  | {
      kind: 'scale';
      layerId: string;
      corner: 'tl' | 'tr' | 'br' | 'bl';
      anchorComp: Point2D;
      startDist: number;
      startLocalDelta: Point2D;
      startScaleX: number;
      startScaleY: number;
    }
  | {
      kind: 'anchor';
      layerId: string;
    }
  | {
      kind: 'paint';
      layerId: string;
      assetId: string;
      alphaLock: boolean;
      mode: 'brush' | 'eraser';
      lastLocal: Point2D;
      hasDrawn: boolean;
      dirty: boolean;
    }
  | {
      kind: 'lasso';
      layerId: string;
      points: Point2D[];
    };

export interface StageEngineCallbacks {
  getProject: () => Project | null;
  getActiveComposition: () => Composition | null;
  getSelectedLayerId: () => string | null;
  getTool: () => ToolType;
  getBrush: () => { color: string; size: number; opacity: number };
  getLockUniformScale: () => boolean;
  getViewport: () => ViewportTransform;
  getCurrentFrame: () => number;
  getOnionSkinEnabled: () => boolean;
  getFocusMode: () => boolean;
  setViewport: (next: Partial<ViewportTransform>) => void;
  setStageSize: (w: number, h: number) => void;
  selectLayer: (id: string | null) => void;
  enterGroup: (compositionId: string) => void;
  onEditTextLayer: (layerId: string) => void;
  pushHistory: (label: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  updateTransform: (layerId: string, patch: Partial<Layer['transform']>) => void;
  repositionAnchor: (layerId: string, anchorX: number, anchorY: number) => void;
  ensureDrawableLayer: () => Layer | null;
  commitRaster: (assetId: string, dataUrl: string, label: string) => void;
  updateThumbnail: (dataUrl: string) => void;
  setBrushColor: (hex: string) => void;
  setTool: (tool: ToolType) => void;
  liftLasso: (layerId: string, polygonLocal: Point2D[]) => void;
  /** Shows a toast; `msg` is an English key translated by the host (vars fill `{name}` slots). */
  notify: (msg: string, vars?: Record<string, string>) => void;
}

const HANDLE_HIT_RADIUS = 24;
const ROTATE_STEM_PX = 34;

function parseHexColor(hex: string | undefined, fallback = 0x8b5cf6): number {
  if (!hex) return fallback;
  const clean = hex.replace('#', '').trim();
  const parsed = Number.parseInt(clean, 16);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function buildCheckerboardCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#161B26';
    ctx.fillRect(0, 0, 32, 32);
    ctx.fillStyle = '#1E2433';
    ctx.fillRect(0, 0, 16, 16);
    ctx.fillRect(16, 16, 16, 16);
  }
  return c;
}

function drawShapeGraphics(
  g: Graphics,
  layer: Layer,
  tintOverride?: number
): void {
  const w = Math.max(1, layer.width);
  const h = Math.max(1, layer.height);
  const fill = tintOverride ?? parseHexColor(layer.fillColor, 0x8b5cf6);
  const stroke = tintOverride ?? parseHexColor(layer.strokeColor, 0xf8fafc);
  const strokeW = layer.strokeWidth ?? 0;
  const kind: ShapeKind = layer.shapeKind ?? 'roundedRect';

  if (kind === 'rectangle') {
    g.rect(0, 0, w, h).fill({ color: fill });
  } else if (kind === 'roundedRect') {
    const r = Math.min(layer.cornerRadius ?? 28, w / 2, h / 2);
    g.roundRect(0, 0, w, h, r).fill({ color: fill });
  } else if (kind === 'ellipse') {
    g.ellipse(w / 2, h / 2, w / 2, h / 2).fill({ color: fill });
  } else if (kind === 'star') {
    const cx = w / 2;
    const cy = h / 2;
    const outerR = Math.min(w, h) / 2;
    const innerR = outerR * 0.44;
    const pts: number[] = [];
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const angle = (i * Math.PI) / 5 - Math.PI / 2;
      pts.push(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
    }
    g.poly(pts, true).fill({ color: fill });
  } else if (kind === 'crescent') {
    const cx = w / 2;
    const cy = h / 2;
    const R = Math.min(w, h) * 0.46;
    const r = R * 0.82;
    const d = R * 0.44;
    const cosAlpha = Math.max(-1, Math.min(1, (R * R + d * d - r * r) / (2 * R * d)));
    const alpha = Math.acos(cosAlpha);
    const cosBeta = Math.max(-1, Math.min(1, (r * r + d * d - R * R) / (2 * r * d)));
    const beta = Math.acos(cosBeta);

    const pts: number[] = [];
    const steps = 42;
    const outerStart = alpha;
    const outerEnd = Math.PI * 2 - alpha;
    for (let i = 0; i <= steps; i++) {
      const a = outerStart + ((outerEnd - outerStart) * i) / steps;
      pts.push(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
    }
    const innerStart = Math.PI + beta;
    const innerEnd = Math.PI - beta;
    for (let i = 1; i < steps; i++) {
      const a = innerStart + ((innerEnd - innerStart) * i) / steps;
      pts.push(cx + d + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    g.poly(pts, true).fill({ color: fill });
  }

  if (strokeW > 0) {
    if (kind === 'rectangle') {
      g.rect(0, 0, w, h).stroke({ color: stroke, width: strokeW });
    } else if (kind === 'roundedRect') {
      const r = Math.min(layer.cornerRadius ?? 28, w / 2, h / 2);
      g.roundRect(0, 0, w, h, r).stroke({ color: stroke, width: strokeW });
    } else if (kind === 'ellipse') {
      g.ellipse(w / 2, h / 2, w / 2, h / 2).stroke({ color: stroke, width: strokeW });
    }
  }
}

export class PixiStageEngine {
  private host: HTMLElement;
  private cb: StageEngineCallbacks;
  private app: Application | null = null;
  private destroyed = false;
  private ready = false;
  private rafPending = false;

  private worldContainer = new Container();
  private artboardBorder = new Graphics();
  private checkerboardTexture: Texture | null = null;
  private gradientCache: { key: string; texture: Texture } | null = null;
  /** True while rendering export frames: suppresses editor-only overlays (group outlines, gizmos). */
  private exporting = false;
  private artboardBgContainer = new Container();
  private onionSkinContainer = new Container();
  private compContentContainer = new Container();
  private artboardMask = new Graphics();
  private gizmoContainer = new Container();
  private gizmoGraphics = new Graphics();

  private assetTextures = new Map<string, Texture>();
  private textTextures = new Map<string, Texture>();
  private resizeObserver: ResizeObserver | null = null;

  // Pointer / Multi-touch state
  private pointers = new Map<number, Point2D>();
  private gestureStartPts = new Map<number, Point2D>();
  private gestureStartTime = 0;
  private gestureMaxPointers = 0;
  private gestureMaxTravel = 0;
  private pinchStart: {
    mid: Point2D;
    dist: number;
    angle: number;
    viewport: ViewportTransform;
  } | null = null;
  private dragMode: DragMode = { kind: 'none' };
  private lastTap: { time: number; layerId: string | null } = { time: 0, layerId: null };
  private spacePressed = false;
  private thumbnailTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(host: HTMLElement, callbacks: StageEngineCallbacks) {
    this.host = host;
    this.cb = callbacks;
  }

  public async mount(): Promise<void> {
    const rect = this.host.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width));
    const height = Math.max(1, Math.floor(rect.height));

    const app = new Application();
    await app.init({
      width,
      height,
      preference: 'webgl',
      autoStart: false,
      antialias: true,
      backgroundAlpha: 0,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
      preserveDrawingBuffer: true,
      useBackBuffer: true,
    });

    if (this.destroyed) {
      app.destroy(true, { children: true });
      return;
    }

    this.app = app;
    const canvas = app.canvas;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';
    canvas.style.overscrollBehavior = 'none';
    canvas.dataset.testid = 'qamar-pixi-canvas';
    this.host.appendChild(canvas);

    this.checkerboardTexture = new Texture({
      source: new CanvasSource({ resource: buildCheckerboardCanvas() }),
    });

    this.worldContainer.addChild(this.artboardBgContainer);
    this.onionSkinContainer.mask = this.artboardMask;
    this.compContentContainer.mask = this.artboardMask;
    this.worldContainer.addChild(this.artboardMask);
    this.worldContainer.addChild(this.onionSkinContainer);
    this.worldContainer.addChild(this.compContentContainer);
    this.worldContainer.addChild(this.artboardBorder);

    this.gizmoContainer.addChild(this.gizmoGraphics);

    app.stage.addChild(this.worldContainer);
    app.stage.addChild(this.gizmoContainer);

    this.cb.setStageSize(width, height);
    this.attachEvents(canvas);

    let lastW = width;
    let lastH = height;
    this.resizeObserver = new ResizeObserver((entries) => {
      if (this.destroyed || !this.app) return;
      for (const entry of entries) {
        const w = Math.max(1, Math.floor(entry.contentRect.width));
        const h = Math.max(1, Math.floor(entry.contentRect.height));
        if (w === lastW && h === lastH) continue;
        const dx = (w - lastW) / 2;
        const dy = (h - lastH) / 2;
        const majorResize = Math.abs(w - lastW) > 120 || Math.abs(h - lastH) > 120;
        lastW = w;
        lastH = h;

        this.app.renderer.resize(w, h);
        this.cb.setStageSize(w, h);

        const comp = this.cb.getActiveComposition();
        if (comp && majorResize) {
          const pad = w < 500 ? 36 : 88;
          const fitZoom = Math.max(
            0.1,
            Math.min(
              (w - pad) / Math.max(1, comp.width),
              (h - pad) / Math.max(1, comp.height),
              1.25
            )
          );
          this.cb.setViewport({ x: w / 2, y: h / 2, zoom: fitZoom });
        } else {
          const vp = this.cb.getViewport();
          this.cb.setViewport({ x: vp.x + dx, y: vp.y + dy });
        }

        this.syncViewportAndGizmo();
        this.scheduleRender();
      }
    });
    this.resizeObserver.observe(this.host);

    // Trigger re-render once web fonts finish loading so Arabic/English text layers look crisp
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!this.destroyed) {
          textCanvasCache.clear();
          this.rebuildScene();
        }
      });
    }

    this.ready = true;
    this.rebuildScene();
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.thumbnailTimer) clearTimeout(this.thumbnailTimer);
    this.resizeObserver?.disconnect();
    this.detachEvents();

    for (const tex of this.assetTextures.values()) {
      tex.destroy(true);
    }
    this.assetTextures.clear();
    for (const tex of this.textTextures.values()) {
      tex.destroy(true);
    }
    this.textTextures.clear();
    shaderFilterPool.clear();
    this.checkerboardTexture?.destroy(true);
    this.checkerboardTexture = null;
    this.gradientCache?.texture.destroy(true);
    this.gradientCache = null;

    if (this.app) {
      const canvas = this.app.canvas;
      this.app.destroy(true, { children: true });
      canvas.remove();
      this.app = null;
    }
  }

  public scheduleRender(): void {
    if (!this.ready || this.destroyed || !this.app || this.rafPending) return;
    this.rafPending = true;
    requestAnimationFrame(() => {
      this.rafPending = false;
      if (this.destroyed || !this.app) return;
      this.app.render();
    });
  }

  private getEvaluatedCompLayers(comp: Composition, project: Project, frame: number): Layer[] {
    return evaluateCompositionLayersAtFrame(comp.layers, frame, project.fps);
  }

  public rebuildScene(): void {
    if (!this.ready || this.destroyed || !this.app) return;
    const project = this.cb.getProject();
    const comp = this.cb.getActiveComposition();
    if (!project || !comp) return;

    const frame = this.cb.getCurrentFrame();
    const onionSkin = this.cb.getOnionSkinEnabled();

    // 1. Artboard background & mask (nested group comps always show the checkerboard)
    this.artboardBgContainer.removeChildren();
    const bgNode =
      comp.id !== project.rootCompositionId
        ? this.buildCheckerboard(comp.width, comp.height)
        : this.buildBackgroundNode(project, comp.width, comp.height, true);
    if (bgNode) this.artboardBgContainer.addChild(bgNode);

    this.artboardMask.clear();
    this.artboardMask.rect(0, 0, comp.width, comp.height).fill({ color: 0xffffff });

    this.artboardBorder.clear();
    this.artboardBorder
      .rect(0, 0, comp.width, comp.height)
      .stroke({ color: 0x222c40, width: 2, alignment: 0 });

    // 2. Onion Skinning Ghosts (Previous frames in Electric Purple, Next frames in Mint Aurora)
    this.onionSkinContainer.removeChildren();
    if (onionSkin) {
      const ghosts: Array<{ offset: number; alpha: number; tint: number }> = [
        { offset: -6, alpha: 0.14, tint: 0x8b5cf6 },
        { offset: -3, alpha: 0.26, tint: 0xa78bfa },
        { offset: 3, alpha: 0.24, tint: 0x34d399 },
        { offset: 6, alpha: 0.13, tint: 0x34d399 },
      ];
      for (const ghost of ghosts) {
        const ghostFrame = frame + ghost.offset;
        if (ghostFrame < 0 || ghostFrame >= project.durationFrames) continue;
        const ghostLayerContainer = new Container();
        ghostLayerContainer.alpha = ghost.alpha;
        const evalLayers = this.getEvaluatedCompLayers(comp, project, ghostFrame);
        this.buildCompositionLayers(
          ghostLayerContainer,
          evalLayers,
          project,
          ghostFrame,
          0,
          ghost.tint
        );
        this.onionSkinContainer.addChild(ghostLayerContainer);
      }
    }

    // 3. Live Layers evaluated at currentFrame
    this.compContentContainer.removeChildren();
    const evaluatedLayers = this.getEvaluatedCompLayers(comp, project, frame);
    this.buildCompositionLayers(
      this.compContentContainer,
      evaluatedLayers,
      project,
      frame,
      0
    );

    // 4. Viewport & Gizmo
    this.syncViewportAndGizmo();
    this.scheduleRender();
    this.scheduleThumbnailCapture();
  }

  public syncViewportAndGizmo(): void {
    if (!this.ready || this.destroyed || !this.app) return;
    const project = this.cb.getProject();
    const comp = this.cb.getActiveComposition();
    if (!project || !comp) return;
    const vp = this.cb.getViewport();

    this.worldContainer.position.set(vp.x, vp.y);
    this.worldContainer.pivot.set(comp.width / 2, comp.height / 2);
    this.worldContainer.scale.set(vp.zoom, vp.zoom);
    this.worldContainer.rotation = vp.rotation * DEG_TO_RAD;

    const evaluatedLayers = this.getEvaluatedCompLayers(
      comp,
      project,
      this.cb.getCurrentFrame()
    );
    this.drawTransformGizmo(comp, evaluatedLayers, vp);
    this.scheduleRender();
  }

  private buildClippingMaskNode(
    baseLayer: Layer,
    layers: Layer[],
    project: Project
  ): Graphics | Sprite | null {
    const worldMat = getLayerWorldMatrix(baseLayer.id, layers);
    const pixiMat = new Matrix(
      worldMat.a,
      worldMat.b,
      worldMat.c,
      worldMat.d,
      worldMat.tx,
      worldMat.ty
    );

    if (baseLayer.type === 'shape') {
      const g = new Graphics();
      drawShapeGraphics(g, baseLayer, 0xffffff);
      g.setFromMatrix(pixiMat);
      return g;
    }

    if (baseLayer.type === 'paint' || baseLayer.type === 'image') {
      const baseAsset = getActiveAssetId(baseLayer, this.cb.getCurrentFrame());
      if (baseAsset && project.assets[baseAsset]) {
        const tex = this.getOrCreateAssetTexture(project.assets[baseAsset]);
        const sprite = new Sprite(tex);
        sprite.width = baseLayer.width;
        sprite.height = baseLayer.height;
        sprite.setFromMatrix(pixiMat);
        return sprite;
      }
      return null;
    }

    if (baseLayer.type === 'text') {
      const tex = this.getOrCreateTextTexture(baseLayer);
      const sprite = new Sprite(tex);
      sprite.width = baseLayer.width;
      sprite.height = baseLayer.height;
      sprite.setFromMatrix(pixiMat);
      return sprite;
    }

    if (baseLayer.type === 'group') {
      const g = new Graphics();
      g.rect(0, 0, baseLayer.width, baseLayer.height).fill({ color: 0xffffff });
      g.setFromMatrix(pixiMat);
      return g;
    }

    return null;
  }

  private findClippingBaseLayer(layers: Layer[], index: number): Layer | null {
    for (let j = index - 1; j >= 0; j--) {
      const candidate = layers[j];
      if (!candidate.clipToBelow) {
        return candidate.visible ? candidate : null;
      }
    }
    return null;
  }

  private buildCompositionLayers(
    target: Container,
    layers: Layer[],
    project: Project,
    frame: number,
    depth: number,
    tintOverride?: number,
    onlyIds?: Set<string>
  ): void {
    if (depth > 8) return;

    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i];
      if (!layer.visible) continue;
      if (onlyIds && !onlyIds.has(layer.id)) continue;
      if (!isLayerActiveAtFrame(layer, frame)) continue;

      let clippingBase: Layer | null = null;
      if (layer.clipToBelow) {
        clippingBase = this.findClippingBaseLayer(layers, i);
        // If base layer below is hidden, clipped layers attached to it are hidden too (ibisPaint behavior)
        if (!clippingBase) continue;
      }

      const wrapper = new Container();
      const worldMat = getLayerWorldMatrix(layer.id, layers);
      wrapper.setFromMatrix(
        new Matrix(
          worldMat.a,
          worldMat.b,
          worldMat.c,
          worldMat.d,
          worldMat.tx,
          worldMat.ty
        )
      );
      wrapper.alpha = Math.max(0, Math.min(1, layer.opacity));

      if (tintOverride === undefined) {
        wrapper.blendMode = layer.blendMode ?? 'normal';
        const activeFilters = shaderFilterPool.buildForLayer(layer.effects, frame, project.fps);
        if (activeFilters.length > 0) {
          wrapper.filters = activeFilters;
        }
      }

      if (layer.type === 'shape') {
        const g = new Graphics();
        drawShapeGraphics(g, layer, tintOverride);
        wrapper.addChild(g);
      } else if (layer.type === 'paint' || layer.type === 'image') {
        const shownAsset = getActiveAssetId(layer, frame);
        if (shownAsset && project.assets[shownAsset]) {
          const asset = project.assets[shownAsset];
          const tex = this.getOrCreateAssetTexture(asset);
          const sprite = new Sprite(tex);
          sprite.width = layer.width;
          sprite.height = layer.height;
          if (tintOverride !== undefined) sprite.tint = tintOverride;
          wrapper.addChild(sprite);
        }
      } else if (layer.type === 'text') {
        const tex = this.getOrCreateTextTexture(layer);
        const sprite = new Sprite(tex);
        sprite.width = layer.width;
        sprite.height = layer.height;
        if (tintOverride !== undefined) sprite.tint = tintOverride;
        wrapper.addChild(sprite);
      } else if (layer.type === 'group' && layer.compositionId) {
        const nested = project.compositions[layer.compositionId];
        if (nested) {
          const nestedContainer = new Container();
          const nestedMask = new Graphics();
          nestedMask.rect(0, 0, layer.width, layer.height).fill({ color: 0xffffff });
          nestedContainer.mask = nestedMask;
          wrapper.addChild(nestedMask);
          wrapper.addChild(nestedContainer);
          const nestedEvaluated = this.getEvaluatedCompLayers(nested, project, frame);
          this.buildCompositionLayers(
            nestedContainer,
            nestedEvaluated,
            project,
            frame,
            depth + 1,
            tintOverride
          );

          if (tintOverride === undefined && !this.cb.getFocusMode() && !this.exporting) {
            const frameOutline = new Graphics();
            frameOutline
              .rect(0, 0, layer.width, layer.height)
              .stroke({ color: 0x8b5cf6, width: 1.5, alpha: 0.35 });
            wrapper.addChild(frameOutline);
          }
        }
      }

      if (clippingBase) {
        const maskNode = this.buildClippingMaskNode(clippingBase, layers, project);
        if (maskNode) {
          // Wrap in a container so mask coordinates stay in composition space while wrapper retains filters/blendMode
          const clipHost = new Container();
          clipHost.addChild(maskNode);
          clipHost.addChild(wrapper);
          clipHost.mask = maskNode;
          target.addChild(clipHost);
          continue;
        }
      }

      target.addChild(wrapper);
    }
  }

  private buildCheckerboard(w: number, h: number): Container | null {
    if (!this.checkerboardTexture) return null;
    return new TilingSprite({ texture: this.checkerboardTexture, width: w, height: h });
  }

  /**
   * Scene background for the editor (transparent → checkerboard) or for exports
   * (transparent → nothing, so alpha is preserved).
   */
  private buildBackgroundNode(project: Project, w: number, h: number, editor: boolean): Container | null {
    const bg = resolveBackground(project);
    if (bg.kind === 'transparent') return editor ? this.buildCheckerboard(w, h) : null;

    const root = new Container();
    const base = new Graphics();
    base.rect(0, 0, w, h).fill({ color: parseHexColor(bg.color, 0x070a10) });
    root.addChild(base);

    if (bg.kind === 'gradient') {
      const key = `${bg.gradientType}|${bg.gradientFrom}|${bg.gradientTo}|${bg.gradientAngle}|${w}x${h}`;
      if (!this.gradientCache || this.gradientCache.key !== key) {
        this.gradientCache?.texture.destroy(true);
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(w));
        c.height = Math.max(1, Math.round(h));
        const ctx = c.getContext('2d');
        if (ctx) paintGradient(ctx, c.width, c.height, bg);
        this.gradientCache = { key, texture: new Texture({ source: new CanvasSource({ resource: c }) }) };
      }
      const sprite = new Sprite(this.gradientCache.texture);
      sprite.width = w;
      sprite.height = h;
      root.addChild(sprite);
    } else if (bg.kind === 'image' && bg.imageAssetId && project.assets[bg.imageAssetId]) {
      const asset = project.assets[bg.imageAssetId];
      const sprite = new Sprite(this.getOrCreateAssetTexture(asset));
      const r = fitRect(asset.width, asset.height, w, h, bg.imageFit);
      sprite.position.set(r.x, r.y);
      sprite.width = r.width;
      sprite.height = r.height;
      const mask = new Graphics();
      mask.rect(0, 0, w, h).fill({ color: 0xffffff });
      root.addChild(mask);
      sprite.mask = mask;
      root.addChild(sprite);
    }
    return root;
  }

  /**
   * Renders one clean frame of a composition offscreen (no gizmos, onion skin, outlines or
   * viewport transform) at the requested pixel size. Used by video/GIF/PNG export and OC thumbnails.
   */
  public renderFrame(
    frame: number,
    opts: {
      width: number;
      height: number;
      /** Composition to render (defaults to the project root) */
      compId?: string;
      /** Draw the project background (false = transparent, e.g. OC thumbnails) */
      background?: boolean;
      /** Only render these layer ids (parents still drive transforms) */
      onlyIds?: Set<string>;
    }
  ): HTMLCanvasElement | null {
    const app = this.app;
    const project = this.cb.getProject();
    if (!app || !project) return null;
    const comp = project.compositions[opts.compId ?? project.rootCompositionId];
    if (!comp) return null;

    const w = Math.max(1, Math.round(opts.width));
    const h = Math.max(1, Math.round(opts.height));
    const root = new Container();
    const scene = new Container();
    scene.scale.set(w / comp.width, h / comp.height);
    root.addChild(scene);

    this.exporting = true;
    try {
      if (opts.background !== false) {
        const bgNode = this.buildBackgroundNode(project, comp.width, comp.height, false);
        if (bgNode) scene.addChild(bgNode);
      }
      const content = new Container();
      const mask = new Graphics();
      mask.rect(0, 0, comp.width, comp.height).fill({ color: 0xffffff });
      scene.addChild(mask);
      content.mask = mask;
      scene.addChild(content);
      this.buildCompositionLayers(
        content,
        this.getEvaluatedCompLayers(comp, project, frame),
        project,
        frame,
        0,
        undefined,
        opts.onlyIds
      );

      const rt = RenderTexture.create({ width: w, height: h, resolution: 1 });
      app.renderer.render({ container: root, target: rt, clear: true, clearColor: [0, 0, 0, 0] });
      const extracted = app.renderer.extract.canvas(rt) as HTMLCanvasElement;
      // Copy into a plain 2D canvas we own (the extract canvas may be reused by Pixi)
      const out = document.createElement('canvas');
      out.width = w;
      out.height = h;
      out.getContext('2d')?.drawImage(extracted, 0, 0);
      rt.destroy(true);
      return out;
    } finally {
      this.exporting = false;
      root.destroy({ children: true });
    }
  }

  private getOrCreateTextTexture(layer: Layer): Texture {
    const style = layer.textStyle ?? DEFAULT_TEXT_STYLE;
    const { canvas, changed } = textCanvasCache.getOrRender(
      layer.id,
      layer.width,
      layer.height,
      style
    );

    let tex = this.textTextures.get(layer.id);
    if (!tex) {
      tex = new Texture({
        source: new CanvasSource({ resource: canvas }),
      });
      this.textTextures.set(layer.id, tex);
    } else if (tex.source.resource !== canvas) {
      tex.destroy(true);
      tex = new Texture({
        source: new CanvasSource({ resource: canvas }),
      });
      this.textTextures.set(layer.id, tex);
    } else if (changed) {
      tex.source.update();
    }
    return tex;
  }

  private getOrCreateAssetTexture(asset: Project['assets'][string]): Texture {
    const canvas = rasterCache.getOrCreate(asset, () => {
      const existing = this.assetTextures.get(asset.id);
      if (existing) {
        existing.source.update();
        this.scheduleRender();
      }
    });

    let tex = this.assetTextures.get(asset.id);
    if (!tex) {
      tex = new Texture({
        source: new CanvasSource({ resource: canvas }),
      });
      this.assetTextures.set(asset.id, tex);
    } else if (tex.source.resource !== canvas) {
      tex.destroy(true);
      tex = new Texture({
        source: new CanvasSource({ resource: canvas }),
      });
      this.assetTextures.set(asset.id, tex);
    } else {
      tex.source.update();
    }
    return tex;
  }

  private drawTransformGizmo(
    comp: Composition,
    evaluatedLayers: Layer[],
    vp: ViewportTransform
  ): void {
    const g = this.gizmoGraphics;
    g.clear();

    if (this.cb.getFocusMode()) return;

    if (this.dragMode.kind === 'lasso' && this.dragMode.points.length > 1) {
      const pts = this.dragMode.points;
      const flat: number[] = [];
      for (const p of pts) flat.push(p.x, p.y);
      g.poly(flat, true)
        .fill({ color: 0x8b5cf6, alpha: 0.12 })
        .stroke({ color: 0xfbbf24, width: 1.5, alpha: 0.95 });
    }

    const selectedId = this.cb.getSelectedLayerId();
    const tool = this.cb.getTool();
    if (!selectedId) return;
    if (tool === 'hand') return;

    const layer = evaluatedLayers.find((l) => l.id === selectedId);
    if (!layer || !layer.visible) return;

    const corners = getLayerWorldCorners(layer, evaluatedLayers);
    const tl = compositionToScreen(corners.tl, vp, comp.width, comp.height);
    const tr = compositionToScreen(corners.tr, vp, comp.width, comp.height);
    const br = compositionToScreen(corners.br, vp, comp.width, comp.height);
    const bl = compositionToScreen(corners.bl, vp, comp.width, comp.height);
    const anchor = compositionToScreen(corners.anchor, vp, comp.width, comp.height);
    const topMid = compositionToScreen(corners.topMid, vp, comp.width, comp.height);

    // Parent-child rig connector bone in Starlight Amber
    if (layer.parentId) {
      const parent = evaluatedLayers.find((l) => l.id === layer.parentId);
      if (parent) {
        const parentCorners = getLayerWorldCorners(parent, evaluatedLayers);
        const parentAnchor = compositionToScreen(
          parentCorners.anchor,
          vp,
          comp.width,
          comp.height
        );
        g.moveTo(parentAnchor.x, parentAnchor.y)
          .lineTo(anchor.x, anchor.y)
          .stroke({ color: 0xfbbf24, width: 2, alpha: 0.72 });
        g.circle(parentAnchor.x, parentAnchor.y, 5)
          .fill({ color: 0x0d121d })
          .stroke({ color: 0xfbbf24, width: 2 });
      }
    }

    const isDrawingTool =
      tool === 'brush' ||
      tool === 'eraser' ||
      tool === 'lasso' ||
      tool === 'fill' ||
      tool === 'eyedropper';
    g.poly([tl.x, tl.y, tr.x, tr.y, br.x, br.y, bl.x, bl.y], true).stroke({
      color: layer.locked ? 0x94a3b8 : 0x8b5cf6,
      width: isDrawingTool ? 1 : 2,
      alpha: isDrawingTool ? 0.55 : 0.95,
    });

    if (isDrawingTool) return;

    const edgeDx = tr.x - tl.x;
    const edgeDy = tr.y - tl.y;
    const edgeLen = Math.hypot(edgeDx, edgeDy) || 1;
    const nx = edgeDy / edgeLen;
    const ny = -edgeDx / edgeLen;
    const rotHandle: Point2D = {
      x: topMid.x + nx * ROTATE_STEM_PX,
      y: topMid.y + ny * ROTATE_STEM_PX,
    };

    if (!layer.locked && tool === 'select') {
      g.moveTo(topMid.x, topMid.y)
        .lineTo(rotHandle.x, rotHandle.y)
        .stroke({ color: 0x8b5cf6, width: 2 });
      g.circle(rotHandle.x, rotHandle.y, 8)
        .fill({ color: 0x0d121d })
        .stroke({ color: 0x8b5cf6, width: 2.5 });

      const handleSize = 11;
      for (const pt of [tl, tr, br, bl]) {
        g.roundRect(
          pt.x - handleSize / 2,
          pt.y - handleSize / 2,
          handleSize,
          handleSize,
          2
        )
          .fill({ color: 0xf8fafc })
          .stroke({ color: 0x8b5cf6, width: 2 });
      }
    }

    const isAnchorTool = tool === 'anchor';
    const ringRadius = isAnchorTool ? 11 : 8;
    const crossLen = isAnchorTool ? 16 : 12;
    const pivotColor = isAnchorTool ? 0xfbbf24 : 0x8b5cf6;

    g.circle(anchor.x, anchor.y, ringRadius)
      .fill({ color: 0x070a10, alpha: 0.75 })
      .stroke({ color: pivotColor, width: 2.2 });
    g.moveTo(anchor.x - crossLen, anchor.y)
      .lineTo(anchor.x + crossLen, anchor.y)
      .stroke({ color: 0xf8fafc, width: 1.5 });
    g.moveTo(anchor.x, anchor.y - crossLen)
      .lineTo(anchor.x, anchor.y + crossLen)
      .stroke({ color: 0xf8fafc, width: 1.5 });
    g.circle(anchor.x, anchor.y, 2.5).fill({ color: 0xfbbf24 });
  }

  private getGizmoHandlesScreen(
    layer: Layer,
    evaluatedLayers: Layer[],
    comp: Composition,
    vp: ViewportTransform
  ) {
    const corners = getLayerWorldCorners(layer, evaluatedLayers);
    const tl = compositionToScreen(corners.tl, vp, comp.width, comp.height);
    const tr = compositionToScreen(corners.tr, vp, comp.width, comp.height);
    const br = compositionToScreen(corners.br, vp, comp.width, comp.height);
    const bl = compositionToScreen(corners.bl, vp, comp.width, comp.height);
    const anchor = compositionToScreen(corners.anchor, vp, comp.width, comp.height);
    const topMid = compositionToScreen(corners.topMid, vp, comp.width, comp.height);

    const edgeDx = tr.x - tl.x;
    const edgeDy = tr.y - tl.y;
    const edgeLen = Math.hypot(edgeDx, edgeDy) || 1;
    const nx = edgeDy / edgeLen;
    const ny = -edgeDx / edgeLen;
    const rotate = {
      x: topMid.x + nx * ROTATE_STEM_PX,
      y: topMid.y + ny * ROTATE_STEM_PX,
    };

    return { tl, tr, br, bl, anchor, rotate, anchorComp: corners.anchor };
  }

  private scheduleThumbnailCapture(): void {
    if (this.thumbnailTimer) clearTimeout(this.thumbnailTimer);
    this.thumbnailTimer = setTimeout(() => {
      if (this.destroyed || !this.app) return;
      try {
        this.app.render();
        const src = this.app.canvas;
        if (!src || src.width === 0 || src.height === 0) return;
        const thumb = document.createElement('canvas');
        thumb.width = 320;
        thumb.height = 200;
        const ctx = thumb.getContext('2d');
        if (!ctx) return;
        ctx.fillStyle = '#070A10';
        ctx.fillRect(0, 0, thumb.width, thumb.height);
        const scale = Math.min(thumb.width / src.width, thumb.height / src.height);
        const drawW = src.width * scale;
        const drawH = src.height * scale;
        ctx.drawImage(
          src,
          (thumb.width - drawW) / 2,
          (thumb.height - drawH) / 2,
          drawW,
          drawH
        );
        this.cb.updateThumbnail(thumb.toDataURL('image/jpeg', 0.72));
      } catch {
        // Non-fatal thumbnail skip
      }
    }, 1500);
  }

  private getCanvasPoint(e: PointerEvent | WheelEvent): Point2D {
    const rect = this.host.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  }

  private attachEvents(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
  }

  private detachEvents(): void {
    if (this.app?.canvas) {
      const c = this.app.canvas;
      c.removeEventListener('pointerdown', this.onPointerDown);
      c.removeEventListener('pointermove', this.onPointerMove);
      c.removeEventListener('pointerup', this.onPointerUp);
      c.removeEventListener('pointercancel', this.onPointerUp);
      c.removeEventListener('wheel', this.onWheel);
    }
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Space' && !isTypingTarget(e.target)) {
      this.spacePressed = true;
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'Space') {
      this.spacePressed = false;
    }
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const pt = this.getCanvasPoint(e);
    const vp = this.cb.getViewport();

    if (e.altKey || e.shiftKey) {
      const deltaDeg = e.deltaY > 0 ? 5 : -5;
      this.cb.setViewport({ rotation: normalizeAngle(vp.rotation + deltaDeg) });
      return;
    }

    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    const nextZoom = Math.max(0.1, Math.min(12, vp.zoom * factor));
    const ratio = nextZoom / vp.zoom;
    this.cb.setViewport({
      zoom: nextZoom,
      x: pt.x - (pt.x - vp.x) * ratio,
      y: pt.y - (pt.y - vp.y) * ratio,
    });
  };

  /**
   * Cancels any uncommitted single-pointer stroke or drag when a second finger
   * touches down so two-finger pinch-zoom / pan / rotate or 2/3-finger tap Undo/Redo
   * never leaves stray brush marks.
   */
  private cancelSinglePointerGesture(): void {
    if (this.dragMode.kind === 'paint') {
      const reverted = rasterCache.cancelStroke(this.dragMode.assetId);
      if (reverted) {
        this.assetTextures.get(this.dragMode.assetId)?.source.update();
        this.scheduleRender();
      }
    }
    const wasLasso = this.dragMode.kind === 'lasso';
    this.dragMode = { kind: 'none' };
    if (wasLasso) this.syncViewportAndGizmo();
  }

  /** Reads the rendered colour under a canvas-space point (Eyedropper). */
  private samplePixelHex(pt: Point2D): string | null {
    if (!this.app) return null;
    try {
      this.app.render();
      const src = this.app.canvas;
      const scaleX = src.width / Math.max(1, this.host.clientWidth);
      const scaleY = src.height / Math.max(1, this.host.clientHeight);
      const probe = document.createElement('canvas');
      probe.width = 1;
      probe.height = 1;
      const ctx = probe.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(src, Math.floor(pt.x * scaleX), Math.floor(pt.y * scaleY), 1, 1, 0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      if (a === 0) return null;
      return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    } catch {
      return null;
    }
  }

  private onPointerDown = (e: PointerEvent): void => {
    const canvas = this.app?.canvas;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);

    const pt = this.getCanvasPoint(e);
    if (this.pointers.size === 0) {
      this.gestureStartTime = performance.now();
      this.gestureMaxPointers = 0;
      this.gestureMaxTravel = 0;
      this.gestureStartPts.clear();
    }

    this.pointers.set(e.pointerId, pt);
    this.gestureStartPts.set(e.pointerId, pt);
    this.gestureMaxPointers = Math.max(this.gestureMaxPointers, this.pointers.size);

    if (this.pointers.size >= 2) {
      // Immediately revert any single-pointer stroke so multi-touch never leaves stray marks
      this.cancelSinglePointerGesture();
      if (this.pointers.size === 2) {
        const [p1, p2] = Array.from(this.pointers.values());
        this.pinchStart = {
          mid: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 },
          dist: Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y)),
          angle: Math.atan2(p2.y - p1.y, p2.x - p1.x) * RAD_TO_DEG,
          viewport: { ...this.cb.getViewport() },
        };
      }
      return;
    }

    const project = this.cb.getProject();
    const comp = this.cb.getActiveComposition();
    if (!project || !comp) return;
    const vp = this.cb.getViewport();
    const tool = this.cb.getTool();
    const frame = this.cb.getCurrentFrame();
    const evaluatedLayers = this.getEvaluatedCompLayers(comp, project, frame);

    if (tool === 'hand' || this.spacePressed || e.button === 1 || this.cb.getFocusMode()) {
      this.dragMode = {
        kind: 'pan',
        startScreen: pt,
        startViewport: { ...vp },
      };
      return;
    }

    if (tool === 'eyedropper') {
      const hex = this.samplePixelHex(pt);
      if (hex) {
        this.cb.setBrushColor(hex);
        this.cb.notify('Picked {hex}', { hex: hex.toUpperCase() });
      }
      return;
    }

    if (tool === 'fill') {
      const drawable = this.cb.ensureDrawableLayer();
      const fillAsset = drawable ? getActiveAssetId(drawable, frame) : undefined;
      if (!drawable || !fillAsset || drawable.locked) return;
      const latestComp = this.cb.getActiveComposition();
      if (!latestComp) return;
      const latestEval = this.getEvaluatedCompLayers(latestComp, project, frame);
      const compPt = screenToComposition(pt, vp, latestComp.width, latestComp.height);
      const localPt = compositionToLayerLocal(compPt, drawable.id, latestEval);
      const brush = this.cb.getBrush();
      const ok = rasterCache.floodFill(
        fillAsset,
        localPt.x,
        localPt.y,
        brush.color,
        brush.opacity,
        drawable.alphaLock
      );
      if (ok) {
        this.assetTextures.get(fillAsset)?.source.update();
        this.scheduleRender();
        this.cb.pushHistory('Bucket Fill');
        const dataUrl = rasterCache.commitToDataUrl(fillAsset);
        if (dataUrl) this.cb.commitRaster(fillAsset, dataUrl, 'Bucket Fill');
      }
      return;
    }

    if (tool === 'lasso') {
      const selected = evaluatedLayers.find((l) => l.id === this.cb.getSelectedLayerId());
      if (!selected || !getActiveAssetId(selected, frame) || (selected.type !== 'paint' && selected.type !== 'image')) {
        this.cb.notify('Lasso: select a Paint or Image layer first.');
        return;
      }
      if (selected.locked) {
        this.cb.notify('Selected layer is locked.');
        return;
      }
      this.dragMode = { kind: 'lasso', layerId: selected.id, points: [pt] };
      return;
    }

    if (tool === 'brush' || tool === 'eraser') {
      const drawable = this.cb.ensureDrawableLayer();
      if (!drawable || !drawable.assetId || drawable.locked) return;
      const latestComp = this.cb.getActiveComposition();
      if (!latestComp) return;
      const latestEval = this.getEvaluatedCompLayers(latestComp, project, frame);

      const compPt = screenToComposition(pt, vp, latestComp.width, latestComp.height);
      const localPt = compositionToLayerLocal(compPt, drawable.id, latestEval);

      // Snapshot the raster canvas before drawing so if a 2nd finger lands we can revert cleanly
      rasterCache.beginStroke(drawable.assetId);

      this.dragMode = {
        kind: 'paint',
        layerId: drawable.id,
        assetId: drawable.assetId,
        alphaLock: drawable.alphaLock,
        mode: tool,
        lastLocal: localPt,
        hasDrawn: false,
        dirty: false,
      };
      return;
    }

    const selectedId = this.cb.getSelectedLayerId();
    const selectedLayer = selectedId
      ? evaluatedLayers.find((l) => l.id === selectedId)
      : undefined;

    if (tool === 'anchor' && selectedLayer && !selectedLayer.locked) {
      this.cb.pushHistory('Move Anchor Point');
      this.dragMode = { kind: 'anchor', layerId: selectedLayer.id };
      const compPt = screenToComposition(pt, vp, comp.width, comp.height);
      const localPt = compositionToLayerLocal(compPt, selectedLayer.id, evaluatedLayers);
      this.cb.repositionAnchor(selectedLayer.id, localPt.x, localPt.y);
      return;
    }

    if (selectedLayer && selectedLayer.visible && !selectedLayer.locked) {
      const handles = this.getGizmoHandlesScreen(selectedLayer, evaluatedLayers, comp, vp);

      if (Math.hypot(pt.x - handles.anchor.x, pt.y - handles.anchor.y) <= HANDLE_HIT_RADIUS) {
        this.cb.pushHistory('Move Anchor Point');
        this.dragMode = { kind: 'anchor', layerId: selectedLayer.id };
        return;
      }

      if (Math.hypot(pt.x - handles.rotate.x, pt.y - handles.rotate.y) <= HANDLE_HIT_RADIUS) {
        this.cb.pushHistory('Rotate Layer');
        const startAngleDeg =
          Math.atan2(pt.y - handles.anchor.y, pt.x - handles.anchor.x) * RAD_TO_DEG;
        this.dragMode = {
          kind: 'rotate',
          layerId: selectedLayer.id,
          anchorScreen: handles.anchor,
          startAngleDeg,
          startLayerRotation: selectedLayer.transform.rotation,
        };
        return;
      }

      const corners: Array<['tl' | 'tr' | 'br' | 'bl', Point2D]> = [
        ['tl', handles.tl],
        ['tr', handles.tr],
        ['br', handles.br],
        ['bl', handles.bl],
      ];
      for (const [cornerKey, cornerPt] of corners) {
        if (Math.hypot(pt.x - cornerPt.x, pt.y - cornerPt.y) <= HANDLE_HIT_RADIUS) {
          this.cb.pushHistory('Scale Layer');
          const compPt = screenToComposition(pt, vp, comp.width, comp.height);
          const localPt = compositionToLayerLocal(compPt, selectedLayer.id, evaluatedLayers);
          const startLocalDelta = {
            x: localPt.x - selectedLayer.transform.anchorX,
            y: localPt.y - selectedLayer.transform.anchorY,
          };
          const startDist = Math.max(
            8,
            Math.hypot(compPt.x - handles.anchorComp.x, compPt.y - handles.anchorComp.y)
          );
          this.dragMode = {
            kind: 'scale',
            layerId: selectedLayer.id,
            corner: cornerKey,
            anchorComp: handles.anchorComp,
            startDist,
            startLocalDelta,
            startScaleX: selectedLayer.transform.scaleX,
            startScaleY: selectedLayer.transform.scaleY,
          };
          return;
        }
      }
    }

    // Layer hit testing (top-to-bottom on evaluated frame positions)
    const compPt = screenToComposition(pt, vp, comp.width, comp.height);
    let hitLayer: Layer | null = null;
    for (let i = evaluatedLayers.length - 1; i >= 0; i--) {
      const candidate = evaluatedLayers[i];
      if (!isLayerActiveAtFrame(candidate, frame)) continue;
      if (hitTestLayer(compPt, candidate, evaluatedLayers)) {
        hitLayer = candidate;
        break;
      }
    }

    if (hitLayer) {
      const now = Date.now();
      const isDoubleTap =
        this.lastTap.layerId === hitLayer.id && now - this.lastTap.time < 340;
      if (isDoubleTap && hitLayer.type === 'group' && hitLayer.compositionId) {
        this.lastTap = { time: 0, layerId: null };
        this.cb.enterGroup(hitLayer.compositionId);
        return;
      }
      if (isDoubleTap && hitLayer.type === 'text') {
        this.lastTap = { time: 0, layerId: null };
        this.cb.selectLayer(hitLayer.id);
        this.cb.onEditTextLayer(hitLayer.id);
        return;
      }
      this.lastTap = { time: now, layerId: hitLayer.id };
      this.cb.selectLayer(hitLayer.id);

      this.dragMode = {
        kind: 'move',
        layerId: hitLayer.id,
        startComp: compPt,
        startLocalX: hitLayer.transform.x,
        startLocalY: hitLayer.transform.y,
        moved: false,
      };
    } else {
      this.cb.selectLayer(null);
      this.dragMode = { kind: 'none' };
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.pointers.has(e.pointerId)) return;
    const pt = this.getCanvasPoint(e);
    this.pointers.set(e.pointerId, pt);

    const startPt = this.gestureStartPts.get(e.pointerId);
    if (startPt) {
      const travel = Math.hypot(pt.x - startPt.x, pt.y - startPt.y);
      this.gestureMaxTravel = Math.max(this.gestureMaxTravel, travel);
    }

    if (this.pointers.size >= 2 && this.pinchStart) {
      // Wait for tiny deadzone so a quick 2-finger tap for Undo doesn't jitter viewport
      if (this.gestureMaxTravel < 6) return;

      const [p1, p2] = Array.from(this.pointers.values());
      const curMid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      const curDist = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      const curAngle = Math.atan2(p2.y - p1.y, p2.x - p1.x) * RAD_TO_DEG;

      const scaleFactor = curDist / this.pinchStart.dist;
      const deltaAngle = curAngle - this.pinchStart.angle;
      const startVp = this.pinchStart.viewport;
      const nextZoom = Math.max(0.1, Math.min(12, startVp.zoom * scaleFactor));
      const actualScale = nextZoom / startVp.zoom;

      const vx = startVp.x - this.pinchStart.mid.x;
      const vy = startVp.y - this.pinchStart.mid.y;
      const rad = deltaAngle * DEG_TO_RAD;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const rx = (vx * cos - vy * sin) * actualScale;
      const ry = (vx * sin + vy * cos) * actualScale;

      this.cb.setViewport({
        x: curMid.x + rx,
        y: curMid.y + ry,
        zoom: nextZoom,
        rotation: normalizeAngle(startVp.rotation + deltaAngle),
      });
      return;
    }

    // Ignore residual single-pointer movement after a multi-touch gesture started
    if (this.gestureMaxPointers >= 2) return;

    const project = this.cb.getProject();
    const comp = this.cb.getActiveComposition();
    if (!project || !comp) return;
    const vp = this.cb.getViewport();
    const evaluatedLayers = this.getEvaluatedCompLayers(
      comp,
      project,
      this.cb.getCurrentFrame()
    );
    const mode = this.dragMode;

    if (mode.kind === 'pan') {
      this.cb.setViewport({
        x: mode.startViewport.x + (pt.x - mode.startScreen.x),
        y: mode.startViewport.y + (pt.y - mode.startScreen.y),
      });
      return;
    }

    if (mode.kind === 'lasso') {
      const last = mode.points[mode.points.length - 1];
      if (Math.hypot(pt.x - last.x, pt.y - last.y) >= 3) {
        mode.points.push(pt);
        this.drawTransformGizmo(comp, evaluatedLayers, vp);
        this.scheduleRender();
      }
      return;
    }

    if (mode.kind === 'paint') {
      const compPt = screenToComposition(pt, vp, comp.width, comp.height);
      const localPt = compositionToLayerLocal(compPt, mode.layerId, evaluatedLayers);
      const brush = this.cb.getBrush();
      rasterCache.drawStrokeSegment(
        mode.assetId,
        mode.lastLocal,
        localPt,
        {
          mode: mode.mode,
          color: brush.color,
          size: brush.size,
          opacity: brush.opacity,
          alphaLock: mode.alphaLock,
        }
      );
      mode.lastLocal = localPt;
      mode.hasDrawn = true;
      mode.dirty = true;
      this.assetTextures.get(mode.assetId)?.source.update();
      this.scheduleRender();
      return;
    }

    if (mode.kind === 'move') {
      const layer = evaluatedLayers.find((l) => l.id === mode.layerId);
      if (!layer) return;
      const compPt = screenToComposition(pt, vp, comp.width, comp.height);
      const compDelta = {
        x: compPt.x - mode.startComp.x,
        y: compPt.y - mode.startComp.y,
      };
      if (!mode.moved && Math.hypot(compDelta.x, compDelta.y) > 2) {
        mode.moved = true;
        this.cb.pushHistory('Move Layer');
      }
      if (!mode.moved) return;

      const parentDelta = compositionDeltaToParentDelta(compDelta, layer, evaluatedLayers);
      this.cb.updateTransform(layer.id, {
        x: roundTo(mode.startLocalX + parentDelta.x, 1),
        y: roundTo(mode.startLocalY + parentDelta.y, 1),
      });
      return;
    }

    if (mode.kind === 'rotate') {
      const curAngle =
        Math.atan2(
          pt.y - mode.anchorScreen.y,
          pt.x - mode.anchorScreen.x
        ) * RAD_TO_DEG;
      const delta = curAngle - mode.startAngleDeg;
      this.cb.updateTransform(mode.layerId, {
        rotation: normalizeAngle(roundTo(mode.startLayerRotation + delta, 1)),
      });
      return;
    }

    if (mode.kind === 'scale') {
      const layer = evaluatedLayers.find((l) => l.id === mode.layerId);
      if (!layer) return;
      const compPt = screenToComposition(pt, vp, comp.width, comp.height);
      const uniform = this.cb.getLockUniformScale();

      if (uniform) {
        const curDist = Math.max(
          4,
          Math.hypot(
            compPt.x - mode.anchorComp.x,
            compPt.y - mode.anchorComp.y
          )
        );
        const ratio = curDist / mode.startDist;
        this.cb.updateTransform(layer.id, {
          scaleX: roundTo(Math.max(0.05, Math.min(10, mode.startScaleX * ratio)), 3),
          scaleY: roundTo(Math.max(0.05, Math.min(10, mode.startScaleY * ratio)), 3),
        });
      } else {
        const localPt = compositionToLayerLocal(compPt, layer.id, evaluatedLayers);
        const curDx = localPt.x - layer.transform.anchorX;
        const curDy = localPt.y - layer.transform.anchorY;
        const rx =
          Math.abs(mode.startLocalDelta.x) > 4
            ? curDx / mode.startLocalDelta.x
            : 1;
        const ry =
          Math.abs(mode.startLocalDelta.y) > 4
            ? curDy / mode.startLocalDelta.y
            : 1;
        this.cb.updateTransform(layer.id, {
          scaleX: roundTo(Math.max(0.05, Math.min(10, mode.startScaleX * Math.abs(rx))), 3),
          scaleY: roundTo(Math.max(0.05, Math.min(10, mode.startScaleY * Math.abs(ry))), 3),
        });
      }
      return;
    }

    if (mode.kind === 'anchor') {
      const layer = evaluatedLayers.find((l) => l.id === mode.layerId);
      if (!layer) return;
      const compPt = screenToComposition(pt, vp, comp.width, comp.height);
      const localPt = compositionToLayerLocal(compPt, layer.id, evaluatedLayers);
      this.cb.repositionAnchor(
        layer.id,
        roundTo(localPt.x, 1),
        roundTo(localPt.y, 1)
      );
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) {
      this.pinchStart = null;
    }
    if (this.pointers.size === 0) {
      const elapsed = performance.now() - this.gestureStartTime;
      if (this.gestureMaxPointers === 2 && elapsed <= 360 && this.gestureMaxTravel <= 22) {
        this.cancelSinglePointerGesture();
        this.cb.onUndo();
      } else if (this.gestureMaxPointers === 3 && elapsed <= 380 && this.gestureMaxTravel <= 26) {
        this.cancelSinglePointerGesture();
        this.cb.onRedo();
      } else if (this.gestureMaxPointers === 1) {
        // If single-pointer tap with brush/eraser, stamp the dot before committing
        if (this.dragMode.kind === 'paint' && !this.dragMode.hasDrawn) {
          const brush = this.cb.getBrush();
          rasterCache.drawStrokeSegment(
            this.dragMode.assetId,
            this.dragMode.lastLocal,
            this.dragMode.lastLocal,
            {
              mode: this.dragMode.mode,
              color: brush.color,
              size: brush.size,
              opacity: brush.opacity,
              alphaLock: this.dragMode.alphaLock,
            }
          );
          this.dragMode.hasDrawn = true;
          this.dragMode.dirty = true;
          this.assetTextures.get(this.dragMode.assetId)?.source.update();
          this.scheduleRender();
        }
        this.finishCurrentDrag();
      } else {
        this.cancelSinglePointerGesture();
      }

      this.gestureMaxPointers = 0;
      this.gestureMaxTravel = 0;
      this.gestureStartPts.clear();
    }
  };

  private finishCurrentDrag(): void {
    if (this.dragMode.kind === 'lasso') {
      const mode = this.dragMode;
      this.dragMode = { kind: 'none' };
      const project = this.cb.getProject();
      const comp = this.cb.getActiveComposition();
      if (project && comp && mode.points.length >= 3) {
        const vp = this.cb.getViewport();
        const evalLayers = this.getEvaluatedCompLayers(comp, project, this.cb.getCurrentFrame());
        const local = mode.points.map((p) =>
          compositionToLayerLocal(
            screenToComposition(p, vp, comp.width, comp.height),
            mode.layerId,
            evalLayers
          )
        );
        this.cb.liftLasso(mode.layerId, local);
        this.cb.setTool('select');
      }
      this.syncViewportAndGizmo();
      return;
    }
    if (this.dragMode.kind === 'paint' && this.dragMode.dirty) {
      const label = this.dragMode.mode === 'brush' ? 'Brush Stroke' : 'Eraser Stroke';
      this.cb.pushHistory(label);
      const dataUrl = rasterCache.commitToDataUrl(this.dragMode.assetId);
      if (dataUrl) {
        this.cb.commitRaster(
          this.dragMode.assetId,
          dataUrl,
          label
        );
      }
    }
    this.dragMode = { kind: 'none' };
  }
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}
