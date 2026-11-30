import { create } from 'zustand';
import type { ViewportTransform } from '../types/qamar';
import { normalizeAngle } from '../engine/transformMath';

interface ViewportStoreState extends ViewportTransform {
  stageWidth: number;
  stageHeight: number;
  setStageSize: (width: number, height: number) => void;
  setViewport: (next: Partial<ViewportTransform>) => void;
  resetView: (compWidth: number, compHeight: number) => void;
  zoomBy: (factor: number, focalScreenX?: number, focalScreenY?: number) => void;
  rotateBy: (deltaDeg: number) => void;
}

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 12;

export function computeFitViewport(
  stageWidth: number,
  stageHeight: number,
  compWidth: number,
  compHeight: number
): ViewportTransform {
  const safeW = Math.max(120, stageWidth);
  const safeH = Math.max(120, stageHeight);
  const padding = safeW < 500 ? 48 : 88;
  const zoom = Math.min(
    (safeW - padding) / Math.max(1, compWidth),
    (safeH - padding) / Math.max(1, compHeight),
    1.25
  );
  return {
    x: safeW / 2,
    y: safeH / 2,
    zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom)),
    rotation: 0,
  };
}

export const useViewportStore = create<ViewportStoreState>((set, get) => ({
  x: 400,
  y: 300,
  zoom: 0.6,
  rotation: 0,
  stageWidth: 800,
  stageHeight: 600,
  setStageSize: (stageWidth, stageHeight) => set({ stageWidth, stageHeight }),
  setViewport: (next) =>
    set((s) => ({
      x: next.x ?? s.x,
      y: next.y ?? s.y,
      zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, next.zoom ?? s.zoom)),
      rotation: next.rotation !== undefined ? normalizeAngle(next.rotation) : s.rotation,
    })),
  resetView: (compWidth, compHeight) => {
    const { stageWidth, stageHeight } = get();
    set(computeFitViewport(stageWidth, stageHeight, compWidth, compHeight));
  },
  zoomBy: (factor, focalScreenX, focalScreenY) => {
    const s = get();
    const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, s.zoom * factor));
    const ratio = nextZoom / s.zoom;
    const fx = focalScreenX ?? s.stageWidth / 2;
    const fy = focalScreenY ?? s.stageHeight / 2;
    set({
      zoom: nextZoom,
      x: fx - (fx - s.x) * ratio,
      y: fy - (fy - s.y) * ratio,
    });
  },
  rotateBy: (deltaDeg) =>
    set((s) => ({
      rotation: normalizeAngle(s.rotation + deltaDeg),
    })),
}));
