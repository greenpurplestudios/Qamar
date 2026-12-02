import { create } from 'zustand';
import type {
  AnimatableProperty,
  EasingCurve,
  SelectedKeyframeRef,
} from '../types/qamar';

export const MIN_PX_PER_SEC = 1.5;
export const MAX_PX_PER_SEC = 6000;
export const DEFAULT_PX_PER_SEC = 180;

export interface CopiedKeyframePayload {
  property: AnimatableProperty;
  value: number;
  easing: EasingCurve;
}

interface TimelineStoreState {
  currentFrame: number;
  isPlaying: boolean;
  loop: boolean;
  onionSkinEnabled: boolean;
  autoKeyframe: boolean;
  magneticSnap: boolean;
  /** Timeline zoom in pixels per second (≈1.5 px/s shows minutes, 6000 px/s shows milliseconds) */
  timelineZoom: number;
  timelineExpanded: boolean;
  focusMode: boolean;

  selectedKeyframe: SelectedKeyframeRef | null;
  copiedKeyframe: CopiedKeyframePayload | null;
  copiedCurve: EasingCurve | null;
  graphEditorOpen: boolean;

  setCurrentFrame: (frame: number, durationFrames?: number) => void;
  stepFrame: (delta: number, durationFrames: number) => void;
  setIsPlaying: (playing: boolean) => void;
  togglePlay: () => void;
  toggleLoop: () => void;
  toggleOnionSkin: () => void;
  toggleAutoKeyframe: () => void;
  toggleMagneticSnap: () => void;
  setTimelineZoom: (zoom: number) => void;
  setTimelineExpanded: (expanded: boolean) => void;
  toggleFocusMode: () => void;
  setFocusMode: (focus: boolean) => void;

  setSelectedKeyframe: (ref: SelectedKeyframeRef | null) => void;
  setCopiedKeyframe: (payload: CopiedKeyframePayload | null) => void;
  setCopiedCurve: (curve: EasingCurve | null) => void;
  openGraphEditor: (ref: SelectedKeyframeRef) => void;
  closeGraphEditor: () => void;
  resetTimeline: () => void;
}

export const useTimelineStore = create<TimelineStoreState>((set) => ({
  currentFrame: 0,
  isPlaying: false,
  loop: true,
  onionSkinEnabled: false,
  autoKeyframe: false,
  magneticSnap: true,
  timelineZoom: DEFAULT_PX_PER_SEC,
  timelineExpanded: true,
  focusMode: false,

  selectedKeyframe: null,
  copiedKeyframe: null,
  copiedCurve: null,
  graphEditorOpen: false,

  setCurrentFrame: (frame, durationFrames) =>
    set(() => {
      const max = durationFrames ? Math.max(0, durationFrames - 1) : frame;
      const clamped = Math.max(0, Math.min(Math.round(frame), max));
      return { currentFrame: clamped };
    }),

  stepFrame: (delta, durationFrames) =>
    set((s) => {
      const total = Math.max(1, durationFrames);
      if (s.loop) {
        const next = ((s.currentFrame + delta) % total + total) % total;
        return { currentFrame: next };
      }
      const next = s.currentFrame + delta;
      if (next >= total) {
        return { currentFrame: total - 1, isPlaying: false };
      }
      if (next < 0) {
        return { currentFrame: 0 };
      }
      return { currentFrame: next };
    }),

  setIsPlaying: (isPlaying) => set({ isPlaying }),
  togglePlay: () => set((s) => ({ isPlaying: !s.isPlaying })),
  toggleLoop: () => set((s) => ({ loop: !s.loop })),
  toggleOnionSkin: () => set((s) => ({ onionSkinEnabled: !s.onionSkinEnabled })),
  toggleAutoKeyframe: () => set((s) => ({ autoKeyframe: !s.autoKeyframe })),
  toggleMagneticSnap: () => set((s) => ({ magneticSnap: !s.magneticSnap })),
  setTimelineZoom: (zoom) =>
    set({ timelineZoom: Math.max(MIN_PX_PER_SEC, Math.min(MAX_PX_PER_SEC, zoom)) }),
  setTimelineExpanded: (timelineExpanded) => set({ timelineExpanded }),
  toggleFocusMode: () => set((s) => ({ focusMode: !s.focusMode })),
  setFocusMode: (focusMode) => set({ focusMode }),

  setSelectedKeyframe: (selectedKeyframe) => set({ selectedKeyframe }),
  setCopiedKeyframe: (copiedKeyframe) => set({ copiedKeyframe }),
  setCopiedCurve: (copiedCurve) => set({ copiedCurve: copiedCurve ? structuredClone(copiedCurve) : null }),
  openGraphEditor: (ref) => set({ selectedKeyframe: ref, graphEditorOpen: true }),
  closeGraphEditor: () => set({ graphEditorOpen: false }),

  resetTimeline: () =>
    set({
      currentFrame: 0,
      isPlaying: false,
      selectedKeyframe: null,
      graphEditorOpen: false,
      focusMode: false,
    }),
}));
