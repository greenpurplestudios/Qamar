import type { RasterAsset } from '../types/qamar';

interface CachedRaster {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  sourceDataUrl: string;
  revision: number;
}

/**
 * Maintains offscreen HTMLCanvasElement buffers per raster asset ID so
 * PixiJS v8 textures update instantaneously on touch brush/eraser strokes
 * and stay synchronized with Undo/Redo snapshots.
 */
class RasterCache {
  private entries = new Map<string, CachedRaster>();
  private loading = new Map<string, Promise<HTMLCanvasElement>>();

  public getOrCreate(asset: RasterAsset, onLoaded?: () => void): HTMLCanvasElement {
    const existing = this.entries.get(asset.id);
    if (existing) {
      if (existing.sourceDataUrl !== asset.dataUrl) {
        existing.sourceDataUrl = asset.dataUrl;
        void this.loadDataUrlIntoCanvas(asset.id, existing, asset.dataUrl, onLoaded);
      }
      return existing.canvas;
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, asset.width);
    canvas.height = Math.max(1, asset.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: false });
    if (!ctx) {
      throw new Error('Could not acquire 2D context for raster layer.');
    }

    const entry: CachedRaster = {
      canvas,
      ctx,
      sourceDataUrl: asset.dataUrl,
      revision: 1,
    };
    this.entries.set(asset.id, entry);

    if (asset.dataUrl) {
      void this.loadDataUrlIntoCanvas(asset.id, entry, asset.dataUrl, onLoaded);
    }

    return canvas;
  }

  private loadDataUrlIntoCanvas(
    assetId: string,
    entry: CachedRaster,
    dataUrl: string,
    onLoaded?: () => void
  ): Promise<HTMLCanvasElement> {
    const p = new Promise<HTMLCanvasElement>((resolve) => {
      const img = new Image();
      img.onload = () => {
        if (entry.canvas.width !== img.naturalWidth && img.naturalWidth > 0) {
          // Keep asset logical dimensions while fitting image cleanly
        }
        entry.ctx.clearRect(0, 0, entry.canvas.width, entry.canvas.height);
        entry.ctx.drawImage(img, 0, 0, entry.canvas.width, entry.canvas.height);
        entry.revision += 1;
        this.loading.delete(assetId);
        onLoaded?.();
        resolve(entry.canvas);
      };
      img.onerror = () => {
        this.loading.delete(assetId);
        resolve(entry.canvas);
      };
      img.src = dataUrl;
    });
    this.loading.set(assetId, p);
    return p;
  }

  /** Resolves once every raster that is currently decoding has been drawn (used before export). */
  public async waitForPending(): Promise<void> {
    await Promise.all(Array.from(this.loading.values()));
  }

  public getContext(assetId: string): CanvasRenderingContext2D | null {
    return this.entries.get(assetId)?.ctx ?? null;
  }

  public getCanvas(assetId: string): HTMLCanvasElement | null {
    return this.entries.get(assetId)?.canvas ?? null;
  }

  /**
   * Draws a smooth brush or eraser stroke segment between two local pixel points.
   */
  public drawStrokeSegment(
    assetId: string,
    from: { x: number; y: number },
    to: { x: number; y: number },
    options: {
      mode: 'brush' | 'eraser';
      color: string;
      size: number;
      opacity: number;
      alphaLock: boolean;
    }
  ): boolean {
    const entry = this.entries.get(assetId);
    if (!entry) return false;
    const { ctx } = entry;

    ctx.save();
    if (options.mode === 'eraser') {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = `rgba(0,0,0,${options.opacity})`;
      ctx.fillStyle = `rgba(0,0,0,${options.opacity})`;
    } else {
      ctx.globalCompositeOperation = options.alphaLock ? 'source-atop' : 'source-over';
      ctx.globalAlpha = options.opacity;
      ctx.strokeStyle = options.color;
      ctx.fillStyle = options.color;
    }

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1, options.size);

    const dist = Math.hypot(to.x - from.x, to.y - from.y);
    if (dist < 0.5) {
      ctx.beginPath();
      ctx.arc(to.x, to.y, Math.max(0.5, options.size / 2), 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
    }

    ctx.restore();
    entry.revision += 1;
    return true;
  }

  private strokeBackups = new Map<string, ImageData>();

  /**
   * Captures a pre-stroke ImageData snapshot so if a second finger touches down
   * for a two-finger pinch/rotate/tap gesture, any partial stroke can be cleanly reverted.
   */
  public beginStroke(assetId: string): void {
    const entry = this.entries.get(assetId);
    if (!entry) return;
    try {
      const snap = entry.ctx.getImageData(0, 0, entry.canvas.width, entry.canvas.height);
      this.strokeBackups.set(assetId, snap);
    } catch {
      // Ignore if canvas is empty or tainted
    }
  }

  /**
   * Reverts an uncommitted stroke back to its pre-stroke ImageData buffer.
   */
  public cancelStroke(assetId: string): boolean {
    const entry = this.entries.get(assetId);
    const snap = this.strokeBackups.get(assetId);
    this.strokeBackups.delete(assetId);
    if (!entry || !snap) return false;
    entry.ctx.putImageData(snap, 0, 0);
    entry.revision += 1;
    return true;
  }

  /**
   * Captures the current offscreen canvas as a PNG data URL and marks it synced
   * so updating Zustand does not reload the image unnecessarily.
   */
  public commitToDataUrl(assetId: string): string | null {
    this.strokeBackups.delete(assetId);
    const entry = this.entries.get(assetId);
    if (!entry) return null;
    const dataUrl = entry.canvas.toDataURL('image/png');
    entry.sourceDataUrl = dataUrl;
    return dataUrl;
  }

  /**
   * Scanline-free stack flood fill (Bucket Fill) at a local pixel coordinate.
   * Respects Alpha Lock by never filling fully transparent pixels.
   */
  public floodFill(
    assetId: string,
    x: number,
    y: number,
    color: string,
    opacity: number,
    alphaLock: boolean,
    tolerance = 40
  ): boolean {
    const entry = this.entries.get(assetId);
    if (!entry) return false;
    const { canvas, ctx } = entry;
    const w = canvas.width;
    const h = canvas.height;
    const sx = Math.floor(x);
    const sy = Math.floor(y);
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) return false;

    let img: ImageData;
    try {
      img = ctx.getImageData(0, 0, w, h);
    } catch {
      return false;
    }
    const data = img.data;
    const start = (sy * w + sx) * 4;
    const tr = data[start];
    const tg = data[start + 1];
    const tb = data[start + 2];
    const ta = data[start + 3];
    if (alphaLock && ta === 0) return false;

    const hex = color.replace('#', '');
    const fr = Number.parseInt(hex.slice(0, 2), 16) || 0;
    const fg = Number.parseInt(hex.slice(2, 4), 16) || 0;
    const fb = Number.parseInt(hex.slice(4, 6), 16) || 0;
    const fa = Math.round(Math.max(0, Math.min(1, opacity)) * 255);
    const tol = tolerance * tolerance * 4;

    const visited = new Uint8Array(w * h);
    const stack: number[] = [sy * w + sx];
    let filled = 0;
    while (stack.length > 0) {
      const idx = stack.pop()!;
      if (visited[idx]) continue;
      visited[idx] = 1;
      const o = idx * 4;
      const dr = data[o] - tr;
      const dg = data[o + 1] - tg;
      const db = data[o + 2] - tb;
      const da = data[o + 3] - ta;
      if (dr * dr + dg * dg + db * db + da * da > tol) continue;
      if (alphaLock && data[o + 3] === 0) continue;

      const k = fa / 255;
      data[o] = Math.round(data[o] * (1 - k) + fr * k);
      data[o + 1] = Math.round(data[o + 1] * (1 - k) + fg * k);
      data[o + 2] = Math.round(data[o + 2] * (1 - k) + fb * k);
      if (!alphaLock) data[o + 3] = Math.max(data[o + 3], fa);
      filled++;

      const px = idx % w;
      const py = (idx - px) / w;
      if (px > 0) stack.push(idx - 1);
      if (px < w - 1) stack.push(idx + 1);
      if (py > 0) stack.push(idx - w);
      if (py < h - 1) stack.push(idx + w);
    }

    if (filled === 0) return false;
    ctx.putImageData(img, 0, 0);
    entry.revision += 1;
    return true;
  }

  /**
   * Cuts the pixels inside a local-space polygon out of an asset.
   * Returns PNG data URLs for the lifted pixels and the remaining source.
   */
  public extractPolygon(
    assetId: string,
    polygon: Array<{ x: number; y: number }>
  ): { liftedDataUrl: string; remainingDataUrl: string } | null {
    const entry = this.entries.get(assetId);
    if (!entry || polygon.length < 3) return null;
    const { canvas, ctx } = entry;

    const lifted = document.createElement('canvas');
    lifted.width = canvas.width;
    lifted.height = canvas.height;
    const lctx = lifted.getContext('2d');
    if (!lctx) return null;

    const tracePath = (c: CanvasRenderingContext2D) => {
      c.beginPath();
      c.moveTo(polygon[0].x, polygon[0].y);
      for (let i = 1; i < polygon.length; i++) c.lineTo(polygon[i].x, polygon[i].y);
      c.closePath();
    };

    lctx.save();
    tracePath(lctx);
    lctx.clip();
    lctx.drawImage(canvas, 0, 0);
    lctx.restore();

    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    tracePath(ctx);
    ctx.fillStyle = '#000';
    ctx.fill();
    ctx.restore();
    entry.revision += 1;

    const remainingDataUrl = canvas.toDataURL('image/png');
    entry.sourceDataUrl = remainingDataUrl;
    return { liftedDataUrl: lifted.toDataURL('image/png'), remainingDataUrl };
  }

  public clearAll(): void {
    this.entries.clear();
    this.loading.clear();
    this.strokeBackups.clear();
  }
}

export const rasterCache = new RasterCache();
