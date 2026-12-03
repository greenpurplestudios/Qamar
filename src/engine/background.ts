import type { Project, ProjectBackground } from '../types/qamar';

export const DEFAULT_BACKGROUND: ProjectBackground = {
  kind: 'solid',
  color: '#070A10',
  gradientType: 'linear',
  gradientFrom: '#141C2B',
  gradientTo: '#8B5CF6',
  gradientAngle: 90,
  imageFit: 'cover',
};

/** Quick presets offered in Background & Canvas settings. */
export const BACKGROUND_PRESETS: Array<{ label: string; color: string }> = [
  { label: 'Obsidian Dark', color: '#070A10' },
  { label: 'Pure White', color: '#FFFFFF' },
  { label: 'Chroma Green', color: '#00FF00' },
  { label: 'Chroma Blue', color: '#0000FF' },
];

/** Effective background, falling back to the legacy backgroundColor / transparentBackground fields. */
export function resolveBackground(
  project: Pick<Project, 'background' | 'backgroundColor' | 'transparentBackground'>
): ProjectBackground {
  if (project.background) return { ...DEFAULT_BACKGROUND, ...project.background };
  return {
    ...DEFAULT_BACKGROUND,
    kind: project.transparentBackground ? 'transparent' : 'solid',
    color: project.backgroundColor || DEFAULT_BACKGROUND.color,
  };
}

/** Legacy mirror fields kept in sync so hub cards and old readers still work. */
export function legacyBackgroundFields(bg: ProjectBackground): {
  backgroundColor: string;
  transparentBackground: boolean;
} {
  return {
    backgroundColor: bg.kind === 'gradient' ? bg.gradientFrom : bg.color,
    transparentBackground: bg.kind === 'transparent',
  };
}

/** Endpoints of a linear gradient across a w×h box for an angle in degrees (CSS-like, centered). */
export function linearGradientPoints(
  w: number,
  h: number,
  angleDeg: number
): { x0: number; y0: number; x1: number; y1: number } {
  const rad = (angleDeg * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
  return { x0: w / 2 - dx * half, y0: h / 2 - dy * half, x1: w / 2 + dx * half, y1: h / 2 + dy * half };
}

/** Paints a two-colour gradient onto a canvas (browser only). */
export function paintGradient(ctx: CanvasRenderingContext2D, w: number, h: number, bg: ProjectBackground): void {
  const grad =
    bg.gradientType === 'radial'
      ? ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) / 2)
      : (() => {
          const p = linearGradientPoints(w, h, bg.gradientAngle);
          return ctx.createLinearGradient(p.x0, p.y0, p.x1, p.y1);
        })();
  grad.addColorStop(0, bg.gradientFrom);
  grad.addColorStop(1, bg.gradientTo);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
}

/** Cover / contain placement of an image of size iw×ih inside a w×h frame. */
export function fitRect(
  iw: number,
  ih: number,
  w: number,
  h: number,
  fit: 'cover' | 'contain'
): { x: number; y: number; width: number; height: number } {
  const scale = fit === 'cover' ? Math.max(w / iw, h / ih) : Math.min(w / iw, h / ih);
  const width = iw * scale;
  const height = ih * scale;
  return { x: (w - width) / 2, y: (h - height) / 2, width, height };
}
