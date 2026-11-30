import type { TextStyle } from '../types/qamar';

export interface FontOption {
  id: string;
  label: string;
  family: string;
  script: 'Latin' | 'Arabic + Latin';
}

export const QAMAR_FONTS: FontOption[] = [
  {
    id: 'plus-jakarta',
    label: 'Plus Jakarta Sans',
    family: "'Plus Jakarta Sans', 'DM Sans', sans-serif",
    script: 'Latin',
  },
  {
    id: 'cairo',
    label: 'Cairo (العربية)',
    family: "'Cairo', 'Tahoma', 'Arial', sans-serif",
    script: 'Arabic + Latin',
  },
  {
    id: 'tajawal',
    label: 'Tajawal (العربية)',
    family: "'Tajawal', 'Tahoma', 'Arial', sans-serif",
    script: 'Arabic + Latin',
  },
  {
    id: 'amiri',
    label: 'Amiri Serif (العربية)',
    family: "'Amiri', 'Georgia', serif",
    script: 'Arabic + Latin',
  },
  {
    id: 'noto-kufi',
    label: 'Noto Kufi Arabic (العربية)',
    family: "'Noto Kufi Arabic', 'Tahoma', sans-serif",
    script: 'Arabic + Latin',
  },
  {
    id: 'outfit',
    label: 'Outfit Display',
    family: "'Outfit', 'DM Sans', sans-serif",
    script: 'Latin',
  },
  {
    id: 'playfair',
    label: 'Playfair Display',
    family: "'Playfair Display', 'Georgia', serif",
    script: 'Latin',
  },
  {
    id: 'dm-sans',
    label: 'DM Sans',
    family: "'DM Sans', sans-serif",
    script: 'Latin',
  },
];

export const DEFAULT_TEXT_STYLE: TextStyle = {
  content: 'قمر · Qamar',
  fontFamily: QAMAR_FONTS[1].family,
  fontSize: 72,
  fontWeight: 700,
  letterSpacing: 0,
  lineHeight: 1.25,
  align: 'center',
  fillColor: '#F8FAFC',
  strokeColor: '#8B5CF6',
  strokeWidth: 0,
  shadowEnabled: true,
  shadowColor: '#0B0F19',
  shadowBlur: 14,
  shadowOffsetX: 0,
  shadowOffsetY: 6,
};

interface CachedTextEntry {
  signature: string;
  canvas: HTMLCanvasElement;
}

/**
 * Renders rich multilingual (English + Arabic RTL) text layers onto crisp
 * offscreen HTMLCanvasElement buffers for PixiJS v8 CanvasSource textures.
 */
class TextCanvasCache {
  private entries = new Map<string, CachedTextEntry>();

  public getOrRender(
    layerId: string,
    width: number,
    height: number,
    style: TextStyle
  ): { canvas: HTMLCanvasElement; changed: boolean } {
    const safeW = Math.max(64, Math.round(width));
    const safeH = Math.max(40, Math.round(height));
    const sig = `${safeW}x${safeH}|${JSON.stringify(style)}`;
    const existing = this.entries.get(layerId);
    if (existing && existing.signature === sig) {
      return { canvas: existing.canvas, changed: false };
    }

    const canvas = existing?.canvas ?? document.createElement('canvas');
    // Render at 1.5x supersampling (capped at 2048px) for crisp mobile typography
    const dpr = Math.min(2, Math.max(1, Math.min(2048 / safeW, 2048 / safeH, 1.5)));
    canvas.width = Math.max(1, Math.round(safeW * dpr));
    canvas.height = Math.max(1, Math.round(safeH * dpr));

    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, safeW, safeH);

      const lines = (style.content || ' ').split('\n');
      const lineStep = style.fontSize * Math.max(0.8, style.lineHeight || 1.25);
      const totalH = lines.length * lineStep;
      const startY = (safeH - totalH) / 2 + lineStep / 2;

      ctx.font = `${style.fontWeight} ${style.fontSize}px ${style.fontFamily}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = style.align;

      // Apply letterSpacing if supported by CanvasRenderingContext2D (Chrome/WebKit/Android)
      if ('letterSpacing' in ctx) {
        (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing =
          `${style.letterSpacing || 0}px`;
      }

      const anchorX =
        style.align === 'left' ? 16 : style.align === 'right' ? safeW - 16 : safeW / 2;

      if (style.shadowEnabled) {
        ctx.shadowColor = style.shadowColor || 'rgba(0,0,0,0.6)';
        ctx.shadowBlur = Math.max(0, style.shadowBlur);
        ctx.shadowOffsetX = style.shadowOffsetX;
        ctx.shadowOffsetY = style.shadowOffsetY;
      }

      lines.forEach((line, idx) => {
        const y = startY + idx * lineStep;
        if (style.strokeWidth > 0) {
          ctx.lineJoin = 'round';
          ctx.lineWidth = style.strokeWidth * 2;
          ctx.strokeStyle = style.strokeColor || '#0B0F19';
          ctx.strokeText(line, anchorX, y);
        }
        ctx.fillStyle = style.fillColor || '#F8FAFC';
        ctx.fillText(line, anchorX, y);
      });

      ctx.restore();
    }

    this.entries.set(layerId, { signature: sig, canvas });
    return { canvas, changed: true };
  }

  public clear(): void {
    this.entries.clear();
  }
}

export const textCanvasCache = new TextCanvasCache();
