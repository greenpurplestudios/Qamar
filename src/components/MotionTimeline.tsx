import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ClipboardPaste,
  Copy,
  Diamond,
  Film,
  Ghost,
  ImagePlus,
  Magnet,
  Maximize2,
  Mic,
  Minus,
  Music,
  Music2,
  Pause,
  Play,
  Plus,
  Scissors,
  Spline,
  StepBack,
  StepForward,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AnimatableProperty, AudioClip, Keyframe, Layer, LayerClip } from '../types/qamar';
import { useProjectStore } from '../store/useProjectStore';
import { useTimelineStore } from '../store/useTimelineStore';
import {
  ANIMATABLE_PROPERTIES,
  evaluateLayerAtFrame,
  getAllLayerKeyframeFrames,
  sortKeyframes,
} from '../engine/animationEvaluator';
import { SHADER_EFFECT_CATALOG } from '../engine/shaderFilters';
import {
  decodeLocalAudioFile,
  extractAudioFromVideo,
  separateAudio,
  snapFrameToBeat,
} from '../engine/audioEngine';
import { chooseTickSteps, formatRulerTime, formatStepLabel, formatTimecodeMs } from '../engine/timelineScale';
import { t } from '../i18n';
import { shaderLabel, shaderParamLabel } from '../i18n/labels';

const RULER_H = 24;
const AUDIO_ROW_H = 40;
const LAYER_ROW_H = 38;
const PROP_ROW_H = 26;
const LONG_PRESS_MS = 250;

const PROP_SHORT: Record<AnimatableProperty, string> = {
  x: 'Pos X',
  y: 'Pos Y',
  scaleX: 'Scale X',
  scaleY: 'Scale Y',
  rotation: 'Rotation',
  skewX: 'Skew X',
  skewY: 'Skew Y',
  opacity: 'Opacity',
  anchorX: 'Pivot X',
  anchorY: 'Pivot Y',
};

const LAYER_TYPE_COLOR: Record<Layer['type'], string> = {
  shape: 'var(--accent)',
  paint: 'var(--mint)',
  image: 'var(--accent-soft)',
  text: 'var(--amber)',
  group: 'var(--rose)',
};

/** Legacy frame-based timecode (mm:ss:ff) kept for other callers. */
export function formatTimecode(frame: number, fps: number): string {
  const safeFps = Math.max(1, fps);
  const f = Math.max(0, Math.round(frame));
  const totalSeconds = Math.floor(f / safeFps);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  const rem = f % safeFps;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

interface TrackRow {
  key: string;
  label: string;
  layerId: string;
  property: string;
  effectId?: string;
  keyframes: Keyframe[];
}

type ClipSelection =
  | { kind: 'audio'; id: string }
  | { kind: 'image'; layerId: string; id: string }
  | null;

type DragTarget =
  | { kind: 'scrub' }
  | { kind: 'layer'; layerId: string; row: number }
  | { kind: 'reorder'; fromRow: number; overRow: number }
  | { kind: 'kf'; row: TrackRow; kf: Keyframe }
  | { kind: 'trim'; layerId: string; edge: 'in' | 'out'; startIn: number; startOut: number }
  | { kind: 'audioClip'; clip: AudioClip; mode: 'move' | 'trimL' | 'trimR' | 'select' }
  | { kind: 'imageClip'; layerId: string; clip: LayerClip; mode: 'move' | 'trimL' | 'trimR' | 'select' };

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  startFrame: number;
  startScroll: number;
  axis: 'none' | 'x' | 'y';
  moved: boolean;
  target: DragTarget;
  historyPushed: boolean;
}

/* ------------------------------------------------------------------ */
/* Small drag-scrub value used by the clip toolbars                    */
/* ------------------------------------------------------------------ */

const ScrubValue: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  /** Typed numbers are divided by this (e.g. 100 when the value is shown as a percentage) */
  displayScale?: number;
  onStart?: () => void;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, step, format, displayScale = 1, onStart, onChange }) => {
  const ref = useRef<{ id: number; x: number; v: number; moved: boolean } | null>(null);
  const [editing, setEditing] = useState(false);
  const clamp = (v: number) => Math.max(min, Math.min(max, Math.round(v / step) * step));
  if (editing) {
    return (
      <input
        autoFocus
        type="number"
        defaultValue={Number((value * displayScale).toFixed(2))}
        aria-label={label}
        onBlur={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n)) {
            onStart?.();
            onChange(clamp(n / displayScale));
          }
          setEditing(false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
        className="w-[72px] h-[30px] px-1.5 rounded-[2px] bg-[var(--bg-app)] border border-[var(--accent)] font-mono tabular-nums text-[11px] text-[var(--text-main)]"
      />
    );
  }
  return (
    <div
      role="slider"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        ref.current = { id: e.pointerId, x: e.clientX, v: value, moved: false };
      }}
      onPointerMove={(e) => {
        const st = ref.current;
        if (!st || st.id !== e.pointerId) return;
        const dx = e.clientX - st.x;
        if (!st.moved && Math.abs(dx) > 4) {
          st.moved = true;
          onStart?.();
        }
        if (st.moved) onChange(clamp(st.v + (dx / 3) * step));
      }}
      onPointerUp={(e) => {
        const st = ref.current;
        ref.current = null;
        if (st && st.id === e.pointerId && !st.moved) setEditing(true);
      }}
      onPointerCancel={() => {
        ref.current = null;
      }}
      className="h-[30px] min-w-[72px] px-1.5 flex flex-col justify-center rounded-[2px] border border-[var(--border)] bg-[var(--bg-app)] cursor-ew-resize touch-none select-none shrink-0"
    >
      <span className="text-[8px] font-semibold uppercase tracking-[0.1em] text-[var(--text-muted)] leading-none">
        {label}
      </span>
      <span className="font-mono tabular-nums text-[11px] text-[var(--text-main)] leading-tight">{format(value)}</span>
    </div>
  );
};

interface MotionTimelineProps {
  /** Called when a layer bar is tapped (opens the slide-up property sheet). */
  onLayerTap: (layerId: string) => void;
}

export const MotionTimeline: React.FC<MotionTimelineProps> = ({ onLayerTap }) => {
  const activeProject = useProjectStore((s) => s.activeProject);
  const compositionStack = useProjectStore((s) => s.compositionStack);
  const selectedLayerId = useProjectStore((s) => s.selectedLayerId);
  const selectLayer = useProjectStore((s) => s.selectLayer);
  const keyframeAllAtFrame = useProjectStore((s) => s.keyframeAllAtFrame);
  const setKeyframe = useProjectStore((s) => s.setKeyframe);
  const deleteKeyframe = useProjectStore((s) => s.deleteKeyframe);
  const moveKeyframeFrame = useProjectStore((s) => s.moveKeyframeFrame);
  const deleteShaderEffectKeyframe = useProjectStore((s) => s.deleteShaderEffectKeyframe);
  const moveShaderEffectKeyframe = useProjectStore((s) => s.moveShaderEffectKeyframe);
  const updateLayer = useProjectStore((s) => s.updateLayer);
  const reorderLayer = useProjectStore((s) => s.reorderLayer);
  const addAudioSource = useProjectStore((s) => s.addAudioSource);
  const updateAudioClip = useProjectStore((s) => s.updateAudioClip);
  const removeAudioClip = useProjectStore((s) => s.removeAudioClip);
  const splitAudioClip = useProjectStore((s) => s.splitAudioClip);
  const replaceAudioClipSource = useProjectStore((s) => s.replaceAudioClipSource);
  const addImageClips = useProjectStore((s) => s.addImageClips);
  const updateLayerClip = useProjectStore((s) => s.updateLayerClip);
  const splitLayerClip = useProjectStore((s) => s.splitLayerClip);
  const removeLayerClip = useProjectStore((s) => s.removeLayerClip);
  const toggleBeatMarkerAtFrame = useProjectStore((s) => s.toggleBeatMarkerAtFrame);
  const pushHistorySnapshot = useProjectStore((s) => s.pushHistorySnapshot);
  const setNotice = useProjectStore((s) => s.setNotice);

  const currentFrame = useTimelineStore((s) => s.currentFrame);
  const isPlaying = useTimelineStore((s) => s.isPlaying);
  const onionSkinEnabled = useTimelineStore((s) => s.onionSkinEnabled);
  const magneticSnap = useTimelineStore((s) => s.magneticSnap);
  const pxPerSec = useTimelineStore((s) => s.timelineZoom);
  const selectedKeyframe = useTimelineStore((s) => s.selectedKeyframe);
  const copiedKeyframe = useTimelineStore((s) => s.copiedKeyframe);
  const setCurrentFrame = useTimelineStore((s) => s.setCurrentFrame);
  const stepFrame = useTimelineStore((s) => s.stepFrame);
  const togglePlay = useTimelineStore((s) => s.togglePlay);
  const setIsPlaying = useTimelineStore((s) => s.setIsPlaying);
  const toggleOnionSkin = useTimelineStore((s) => s.toggleOnionSkin);
  const toggleMagneticSnap = useTimelineStore((s) => s.toggleMagneticSnap);
  const setTimelineZoom = useTimelineStore((s) => s.setTimelineZoom);
  const setSelectedKeyframe = useTimelineStore((s) => s.setSelectedKeyframe);
  const setCopiedKeyframe = useTimelineStore((s) => s.setCopiedKeyframe);
  const openGraphEditor = useTimelineStore((s) => s.openGraphEditor);

  const areaRef = useRef<HTMLDivElement | null>(null);
  const rowsRef = useRef<HTMLDivElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const imagesInputRef = useRef<HTMLInputElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const longPressTimer = useRef<number | null>(null);
  const autoScrollRaf = useRef<number | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ dist: number; zoom: number } | null>(null);

  const [viewW, setViewW] = useState(360);
  const [rowsH, setRowsH] = useState(200);
  const [scrubFrame, setScrubFrame] = useState<number | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [clipSel, setClipSel] = useState<ClipSelection>(null);
  const [reorderUi, setReorderUi] = useState<{ fromRow: number; overRow: number } | null>(null);
  const [audioMenuOpen, setAudioMenuOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setViewW(Math.max(1, entry.contentRect.width));
        setRowsH(Math.max(1, entry.contentRect.height - RULER_H));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(
    () => () => {
      if (longPressTimer.current) window.clearTimeout(longPressTimer.current);
      if (autoScrollRaf.current) cancelAnimationFrame(autoScrollRaf.current);
    },
    []
  );

  const fps = activeProject?.fps ?? 30;
  const durationFrames = activeProject?.durationFrames ?? 120;
  const lastFrame = Math.max(0, durationFrames - 1);
  const beatMarkers = activeProject?.beatMarkers ?? [];
  const audioClips = activeProject?.audioClips ?? [];
  const audioSources = activeProject?.audioSources ?? {};
  const audioLanes = audioClips.length > 0 ? Math.max(...audioClips.map((c) => c.track)) + 1 : 0;
  const ppf = pxPerSec / fps;

  const compId = activeProject
    ? compositionStack[compositionStack.length - 1] ?? activeProject.rootCompositionId
    : null;
  const comp = activeProject && compId ? activeProject.compositions[compId] : null;
  const layersTopFirst = useMemo(() => (comp ? [...comp.layers].reverse() : []), [comp]);
  const selectedLayer = comp?.layers.find((l) => l.id === selectedLayerId) ?? null;

  // Property sub-tracks shown under the selected layer's bar
  const propertyRows = useMemo<TrackRow[]>(() => {
    if (!selectedLayer) return [];
    const rows: TrackRow[] = [];
    for (const prop of ANIMATABLE_PROPERTIES) {
      const track = selectedLayer.keyframes?.[prop];
      if (!track || track.length === 0) continue;
      rows.push({
        key: `${selectedLayer.id}:${prop}`,
        label: t(PROP_SHORT[prop]),
        layerId: selectedLayer.id,
        property: prop,
        keyframes: sortKeyframes(track),
      });
    }
    for (const fx of selectedLayer.effects ?? []) {
      const meta = SHADER_EFFECT_CATALOG[fx.type];
      for (const spec of meta.params) {
        const track = fx.keyframes?.[spec.key];
        if (!track || track.length === 0) continue;
        rows.push({
          key: `${fx.id}:${spec.key}`,
          label: `${shaderLabel(fx.type, 'catalog')} · ${shaderParamLabel(spec.label)}`,
          layerId: selectedLayer.id,
          property: spec.key,
          effectId: fx.id,
          keyframes: sortKeyframes(track),
        });
      }
    }
    return rows;
  }, [selectedLayer]);

  if (!activeProject || !comp) return null;

  const displayFrame = scrubFrame ?? currentFrame;
  const center = viewW / 2;
  const offsetX = center - displayFrame * ppf;
  const contentW = durationFrames * ppf;
  const leftEdgeX = -offsetX;

  const selectedAudio = clipSel?.kind === 'audio' ? audioClips.find((c) => c.id === clipSel.id) ?? null : null;
  const selectedImageClip =
    clipSel?.kind === 'image'
      ? comp.layers.find((l) => l.id === clipSel.layerId)?.clips?.find((c) => c.id === clipSel.id) ?? null
      : null;

  const allKeyedHere =
    selectedLayer !== null &&
    (['x', 'y', 'scaleX', 'scaleY', 'rotation', 'opacity'] as AnimatableProperty[]).every((p) =>
      selectedLayer.keyframes?.[p]?.some((k) => k.frame === currentFrame)
    );

  const layerKeyFrames = (layer: Layer): number[] => {
    const set = new Set(getAllLayerKeyframeFrames(layer));
    for (const fx of layer.effects ?? []) {
      for (const track of Object.values(fx.keyframes ?? {})) {
        for (const kf of track) set.add(kf.frame);
      }
    }
    return Array.from(set);
  };

  const audioBlockH = audioLanes * AUDIO_ROW_H;
  const rowsTotalH =
    audioBlockH + layersTopFirst.length * LAYER_ROW_H + (reorderUi ? 0 : propertyRows.length * PROP_ROW_H);
  const maxScroll = Math.max(0, rowsTotalH - rowsH);

  const clampFrame = (f: number) => Math.max(0, Math.min(lastFrame, f));

  /** Snap candidates: beats, playhead, keyframes, and other clip edges (≈8 px tolerance). */
  const snapCandidates = (excludeId?: string): number[] => {
    const c = [...beatMarkers, currentFrame, 0, lastFrame];
    if (selectedLayer) c.push(...layerKeyFrames(selectedLayer));
    for (const a of audioClips) {
      if (a.id === excludeId) continue;
      c.push(a.startFrame, Math.round(a.startFrame + a.durationSec * fps));
    }
    for (const l of comp.layers) {
      for (const clip of l.clips ?? []) {
        if (clip.id === excludeId) continue;
        c.push(clip.startFrame, clip.endFrame + 1);
      }
    }
    return c;
  };
  const snapTol = Math.max(1, Math.round(8 / Math.max(0.01, ppf)));
  const snapFrame = (f: number, excludeId?: string): number =>
    magneticSnap ? snapFrameToBeat(f, snapCandidates(excludeId), snapTol).frame : Math.round(f);

  const snapScrubFrame = (f: number): number => {
    const rounded = Math.round(clampFrame(f));
    if (!magneticSnap) return rounded;
    const candidates = [...beatMarkers];
    if (selectedLayer) candidates.push(...layerKeyFrames(selectedLayer));
    return snapFrameToBeat(rounded, candidates, Math.min(2, snapTol)).frame;
  };

  const rowFromClientY = (clientY: number): number => {
    const el = document
      .elementsFromPoint(viewW > 0 ? (areaRef.current?.getBoundingClientRect().left ?? 0) + 4 : 0, clientY)
      .find((n) => (n as HTMLElement).dataset?.layerRow !== undefined) as HTMLElement | undefined;
    if (el) return Number(el.dataset.layerRow);
    const rect = rowsRef.current?.getBoundingClientRect();
    if (!rect) return 0;
    const y = clientY - rect.top + scrollTop - audioBlockH;
    return Math.max(0, Math.min(layersTopFirst.length - 1, Math.floor(y / LAYER_ROW_H)));
  };

  const stopAutoScroll = () => {
    if (autoScrollRaf.current) cancelAnimationFrame(autoScrollRaf.current);
    autoScrollRaf.current = null;
  };

  /** While reordering, scroll the rows when the finger nears the top or bottom edge. */
  const runAutoScroll = (clientY: number) => {
    stopAutoScroll();
    const rect = rowsRef.current?.getBoundingClientRect();
    if (!rect) return;
    const edge = 32;
    const dir = clientY < rect.top + edge ? -1 : clientY > rect.bottom - edge ? 1 : 0;
    if (dir === 0) return;
    const tick = () => {
      setScrollTop((s) => Math.max(0, Math.min(maxScroll, s + dir * 6)));
      const st = dragRef.current;
      if (st?.target.kind === 'reorder') {
        const over = rowFromClientY(clientY);
        st.target.overRow = over;
        setReorderUi({ fromRow: st.target.fromRow, overRow: over });
        autoScrollRaf.current = requestAnimationFrame(tick);
      }
    };
    autoScrollRaf.current = requestAnimationFrame(tick);
  };

  // -------- Pointer handling --------
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const area = areaRef.current;
    if (!area) return;
    area.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      const [a, b] = Array.from(pointersRef.current.values());
      pinchRef.current = { dist: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)), zoom: pxPerSec };
      dragRef.current = null;
      if (longPressTimer.current) window.clearTimeout(longPressTimer.current);
      setScrubFrame(null);
      setReorderUi(null);
      return;
    }
    if (pointersRef.current.size > 2) return;

    const el = e.target as HTMLElement;
    let target: DragTarget = { kind: 'scrub' };
    const trimEl = el.closest<HTMLElement>('[data-trim]');
    const kfEl = el.closest<HTMLElement>('[data-kf-row]');
    const audioEl = el.closest<HTMLElement>('[data-audio-clip]');
    const imgClipEl = el.closest<HTMLElement>('[data-image-clip]');
    const barEl = el.closest<HTMLElement>('[data-layer-bar]');
    const edge = (el.closest<HTMLElement>('[data-edge]')?.dataset.edge ?? 'move') as 'trimL' | 'trimR' | 'move';

    if (audioEl) {
      const clip = audioClips.find((c) => c.id === audioEl.dataset.audioClip);
      if (clip) {
        const isSel = clipSel?.kind === 'audio' && clipSel.id === clip.id;
        target = { kind: 'audioClip', clip, mode: isSel ? edge : 'select' };
      }
    } else if (imgClipEl) {
      const layerId = imgClipEl.dataset.layerId ?? '';
      const clip = comp.layers.find((l) => l.id === layerId)?.clips?.find((c) => c.id === imgClipEl.dataset.imageClip);
      if (clip) {
        const isSel = clipSel?.kind === 'image' && clipSel.id === clip.id;
        target = { kind: 'imageClip', layerId, clip, mode: isSel ? edge : 'select' };
      }
    } else if (trimEl) {
      const layer = comp.layers.find((l) => l.id === trimEl.dataset.layerId);
      if (layer && !layer.locked) {
        target = {
          kind: 'trim',
          layerId: layer.id,
          edge: trimEl.dataset.trim === 'in' ? 'in' : 'out',
          startIn: layer.inFrame ?? 0,
          startOut: layer.outFrame ?? lastFrame,
        };
      }
    } else if (kfEl) {
      const row = propertyRows.find((r) => r.key === kfEl.dataset.kfRow);
      const kf = row?.keyframes.find((k) => k.id === kfEl.dataset.kfId);
      if (row && kf) target = { kind: 'kf', row, kf };
    } else if (barEl?.dataset.layerBar) {
      target = { kind: 'layer', layerId: barEl.dataset.layerBar, row: Number(barEl.dataset.row ?? 0) };
    }

    // Long-press (≈250 ms) on a layer bar or image clip picks the layer up for reordering
    const reorderRowEl = el.closest<HTMLElement>('[data-layer-row]');
    if ((target.kind === 'layer' || (target.kind === 'imageClip' && target.mode === 'select')) && reorderRowEl) {
      const row = Number(reorderRowEl.dataset.layerRow);
      if (longPressTimer.current) window.clearTimeout(longPressTimer.current);
      longPressTimer.current = window.setTimeout(() => {
        const st = dragRef.current;
        if (!st || st.moved || st.pointerId !== e.pointerId) return;
        st.target = { kind: 'reorder', fromRow: row, overRow: row };
        st.moved = true;
        st.axis = 'y';
        setReorderUi({ fromRow: row, overRow: row });
        try {
          navigator.vibrate?.(15);
        } catch {
          // vibration unsupported
        }
      }, LONG_PRESS_MS);
    }

    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startFrame: displayFrame,
      startScroll: scrollTop,
      axis: 'none',
      moved: false,
      target,
      historyPushed: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size >= 2 && pinchRef.current) {
      const [a, b] = Array.from(pointersRef.current.values());
      const dist = Math.max(10, Math.hypot(a.x - b.x, a.y - b.y));
      setTimelineZoom(pinchRef.current.zoom * (dist / pinchRef.current.dist));
      return;
    }

    const st = dragRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    const tt = st.target;

    if (tt.kind === 'reorder') {
      const over = rowFromClientY(e.clientY);
      tt.overRow = over;
      setReorderUi({ fromRow: tt.fromRow, overRow: over });
      runAutoScroll(e.clientY);
      return;
    }

    if (!st.moved && Math.hypot(dx, dy) > 6) {
      st.moved = true;
      st.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
      if (longPressTimer.current) window.clearTimeout(longPressTimer.current);
    }
    if (!st.moved) return;
    const dFrames = dx / ppf;

    if (tt.kind === 'audioClip' && tt.mode !== 'select' && st.axis === 'x') {
      if (!st.historyPushed) {
        pushHistorySnapshot('Edit Audio Clip');
        st.historyPushed = true;
      }
      const c = tt.clip;
      const src = audioSources[c.sourceId];
      const srcDur = src?.durationSec ?? c.durationSec;
      if (tt.mode === 'move') {
        let start = Math.max(0, c.startFrame + dFrames);
        const snappedStart = snapFrame(start, c.id);
        const endF = start + c.durationSec * fps;
        const snappedEnd = snapFrame(endF, c.id);
        start = Math.abs(snappedStart - start) <= Math.abs(snappedEnd - endF) ? snappedStart : snappedEnd - c.durationSec * fps;
        // Vertical drag while moving changes lane
        const laneDelta = Math.round(dy / AUDIO_ROW_H);
        updateAudioClip(c.id, { startFrame: Math.max(0, Math.round(start)), track: Math.max(0, c.track + laneDelta) }, false);
      } else if (tt.mode === 'trimL') {
        const maxShift = c.durationSec - 0.05;
        let shiftSec = Math.max(-c.sourceInSec, Math.min(maxShift, dFrames / fps));
        const snappedStart = snapFrame(c.startFrame + shiftSec * fps, c.id);
        shiftSec = Math.max(-c.sourceInSec, Math.min(maxShift, (snappedStart - c.startFrame) / fps));
        updateAudioClip(
          c.id,
          {
            startFrame: Math.max(0, Math.round(c.startFrame + shiftSec * fps)),
            sourceInSec: c.sourceInSec + shiftSec,
            durationSec: c.durationSec - shiftSec,
          },
          false
        );
      } else {
        const endF = snapFrame(c.startFrame + c.durationSec * fps + dFrames, c.id);
        const dur = Math.max(0.05, Math.min(srcDur - c.sourceInSec, (endF - c.startFrame) / fps));
        updateAudioClip(c.id, { durationSec: dur }, false);
      }
      return;
    }

    if (tt.kind === 'imageClip' && tt.mode !== 'select' && st.axis === 'x') {
      if (!st.historyPushed) {
        pushHistorySnapshot('Edit Clip');
        st.historyPushed = true;
      }
      const c = tt.clip;
      const len = c.endFrame - c.startFrame;
      if (tt.mode === 'move') {
        const start = clampFrame(snapFrame(c.startFrame + dFrames, c.id));
        const s2 = Math.min(start, lastFrame - len);
        updateLayerClip(tt.layerId, c.id, { startFrame: Math.max(0, s2), endFrame: Math.max(0, s2) + len }, false);
      } else if (tt.mode === 'trimL') {
        const start = Math.min(c.endFrame, clampFrame(snapFrame(c.startFrame + dFrames, c.id)));
        updateLayerClip(tt.layerId, c.id, { startFrame: start }, false);
      } else {
        const end = Math.max(c.startFrame, clampFrame(snapFrame(c.endFrame + 1 + dFrames, c.id) - 1));
        updateLayerClip(tt.layerId, c.id, { endFrame: end }, false);
      }
      return;
    }

    if (tt.kind === 'kf' && st.axis === 'x') {
      const nextFrame = clampFrame(Math.round(tt.kf.frame + dFrames));
      if (!st.historyPushed) {
        pushHistorySnapshot('Move Keyframe');
        st.historyPushed = true;
      }
      if (tt.row.effectId) {
        moveShaderEffectKeyframe(tt.row.layerId, tt.row.effectId, tt.row.property, tt.kf.id, nextFrame, false);
      } else {
        moveKeyframeFrame(tt.row.layerId, tt.row.property as AnimatableProperty, tt.kf.id, nextFrame, false);
      }
      return;
    }

    if (tt.kind === 'trim' && st.axis === 'x') {
      const deltaFrames = Math.round(dFrames);
      if (!st.historyPushed) {
        pushHistorySnapshot('Trim Layer');
        st.historyPushed = true;
      }
      if (tt.edge === 'in') {
        updateLayer(tt.layerId, { inFrame: Math.max(0, Math.min(tt.startOut - 1, tt.startIn + deltaFrames)) }, false);
      } else {
        updateLayer(tt.layerId, { outFrame: Math.min(lastFrame, Math.max(tt.startIn + 1, tt.startOut + deltaFrames)) }, false);
      }
      return;
    }

    if (st.axis === 'y') {
      setScrollTop(Math.max(0, Math.min(maxScroll, st.startScroll - dy)));
      return;
    }

    // Horizontal scrub under the fixed center playhead
    if (isPlaying) setIsPlaying(false);
    const next = clampFrame(st.startFrame - dFrames);
    setScrubFrame(next);
    const rounded = Math.round(next);
    if (rounded !== useTimelineStore.getState().currentFrame) setCurrentFrame(rounded, durationFrames);
  };

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    if (longPressTimer.current) window.clearTimeout(longPressTimer.current);
    stopAutoScroll();

    const st = dragRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    dragRef.current = null;

    if (scrubFrame !== null) {
      setCurrentFrame(snapScrubFrame(scrubFrame), durationFrames);
      setScrubFrame(null);
    }

    const tt = st.target;
    if (tt.kind === 'reorder') {
      setReorderUi(null);
      if (!cancelled && tt.overRow !== tt.fromRow) {
        const n = comp.layers.length;
        reorderLayer(n - 1 - tt.fromRow, n - 1 - tt.overRow);
      }
      return;
    }
    if (cancelled || st.moved) return;

    // Tap actions
    if (tt.kind === 'kf') {
      const isSame = selectedKeyframe?.keyframeId === tt.kf.id && selectedKeyframe.layerId === tt.row.layerId;
      const ref = { layerId: tt.row.layerId, property: tt.row.property, effectId: tt.row.effectId, keyframeId: tt.kf.id };
      setCurrentFrame(tt.kf.frame, durationFrames);
      setClipSel(null);
      if (isSame) openGraphEditor(ref);
      else setSelectedKeyframe(ref);
    } else if (tt.kind === 'audioClip') {
      setClipSel({ kind: 'audio', id: tt.clip.id });
      setSelectedKeyframe(null);
    } else if (tt.kind === 'imageClip') {
      const alreadySelected = clipSel?.kind === 'image' && clipSel.id === tt.clip.id;
      selectLayer(tt.layerId);
      setClipSel({ kind: 'image', layerId: tt.layerId, id: tt.clip.id });
      setSelectedKeyframe(null);
      // Second tap on a selected clip opens the layer's property sheet
      if (alreadySelected) onLayerTap(tt.layerId);
    } else if (tt.kind === 'layer' || tt.kind === 'trim') {
      selectLayer(tt.layerId);
      setClipSel(null);
      if (tt.kind === 'layer') onLayerTap(tt.layerId);
    } else {
      setSelectedKeyframe(null);
      setClipSel(null);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) {
      setTimelineZoom(pxPerSec * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
      return;
    }
    const horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey;
    if (horizontal) {
      const delta = e.shiftKey ? e.deltaY : e.deltaX;
      if (isPlaying) setIsPlaying(false);
      setCurrentFrame(clampFrame(Math.round(currentFrame + delta / ppf)), durationFrames);
    } else {
      setScrollTop((s) => Math.max(0, Math.min(maxScroll, s + e.deltaY)));
    }
  };

  const zoomFit = () => setTimelineZoom(((viewW - 24) / Math.max(0.1, durationFrames / fps)) * 0.95);

  // -------- Keyframe actions --------
  const selectedKfInfo = (() => {
    if (!selectedKeyframe || !selectedLayer || selectedKeyframe.layerId !== selectedLayer.id) return null;
    const row = propertyRows.find(
      (r) => r.property === selectedKeyframe.property && (r.effectId ?? null) === (selectedKeyframe.effectId ?? null)
    );
    const kf = row?.keyframes.find((k) => k.id === selectedKeyframe.keyframeId);
    return row && kf ? { row, kf } : null;
  })();

  const deleteSelectedKf = () => {
    if (!selectedKfInfo) return;
    const { row, kf } = selectedKfInfo;
    if (row.effectId) deleteShaderEffectKeyframe(row.layerId, row.effectId, row.property, kf.id);
    else deleteKeyframe(row.layerId, row.property as AnimatableProperty, kf.id);
    setSelectedKeyframe(null);
  };

  const copySelectedKf = () => {
    if (!selectedKfInfo || selectedKfInfo.row.effectId) return;
    setCopiedKeyframe({
      property: selectedKfInfo.row.property as AnimatableProperty,
      value: selectedKfInfo.kf.value,
      easing: selectedKfInfo.kf.easing,
    });
    setNotice(t('Copied {name} keyframe.', { name: selectedKfInfo.row.label }));
  };

  const pasteKf = () => {
    if (!selectedLayer || !copiedKeyframe) return;
    setKeyframe(selectedLayer.id, copiedKeyframe.property, currentFrame, copiedKeyframe.value, copiedKeyframe.easing, true);
    setNotice(t('Pasted keyframe at frame {frame}.', { frame: currentFrame }));
  };

  // -------- Audio import / extraction / separation --------
  const handleAudioFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    setAudioMenuOpen(false);
    for (const file of files) {
      try {
        setBusy(t('Decoding audio…'));
        const source = await decodeLocalAudioFile(file);
        addAudioSource(source);
      } catch {
        setNotice(t('Could not decode that audio file. Try an .mp3 or .wav.'));
      } finally {
        setBusy(null);
      }
    }
  };

  const handleVideoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setAudioMenuOpen(false);
    if (!file) return;
    try {
      setBusy(t('Extracting audio from video…'));
      const source = await extractAudioFromVideo(file, (pct) =>
        setBusy(`${t('Extracting audio from video…')} ${Math.round(pct * 100)}%`)
      );
      addAudioSource(source);
    } catch {
      setNotice(t('Could not extract audio from that video.'));
    } finally {
      setBusy(null);
    }
  };

  const runSeparation = async (mode: 'vocals' | 'instrumental') => {
    if (!selectedAudio) return;
    const src = audioSources[selectedAudio.sourceId];
    if (!src) return;
    if (mode === 'instrumental' && src.channels === 1) {
      setNotice(t('Vocal removal needs a stereo source; this clip is mono.'));
      return;
    }
    try {
      setBusy(mode === 'vocals' ? t('Isolating vocals…') : t('Removing vocals…'));
      const processed = await separateAudio(src, mode);
      replaceAudioClipSource(selectedAudio.id, processed, mode === 'vocals' ? 'Isolate Vocals' : 'Music Only');
      setNotice(mode === 'vocals' ? t('Vocals isolated.') : t('Vocals removed — music only.'));
    } catch {
      setNotice(t('Audio processing failed in this browser.'));
    } finally {
      setBusy(null);
    }
  };

  const handleImagesFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    const target =
      selectedLayer && (selectedLayer.type === 'image' || selectedLayer.type === 'paint') ? selectedLayer.id : null;
    await addImageClips(files, target);
  };

  // -------- Ruler ticks (dynamic ms → minutes) --------
  const { major, minor } = chooseTickSteps(pxPerSec);
  const durationSec = durationFrames / fps;
  const leftSec = Math.max(0, leftEdgeX / pxPerSec);
  const rightSec = Math.min(durationSec, (leftEdgeX + viewW) / pxPerSec);
  const ticks: Array<{ sec: number; major: boolean }> = [];
  if (rightSec >= leftSec) {
    const first = Math.floor(leftSec / minor) * minor;
    for (let i = 0, sec = first; sec <= rightSec + 1e-9 && i < 600; i++, sec = first + i * minor) {
      const isMajor = Math.abs(sec / major - Math.round(sec / major)) < 1e-6;
      ticks.push({ sec, major: isMajor });
    }
  }
  const showFrameTicks = ppf >= 12;
  const frameTicks: number[] = [];
  if (showFrameTicks) {
    const fa = Math.max(0, Math.floor(leftEdgeX / ppf));
    const fb = Math.min(lastFrame, Math.ceil((leftEdgeX + viewW) / ppf));
    for (let f = fa; f <= fb && frameTicks.length < 400; f++) frameTicks.push(f);
  }

  const evaluatedSelected = selectedLayer ? evaluateLayerAtFrame(selectedLayer, currentFrame, fps) : null;

  const barFor = (layer: Layer) => {
    const inF = Math.max(0, layer.inFrame ?? 0);
    const outF = Math.min(lastFrame, layer.outFrame ?? lastFrame);
    return { left: inF * ppf, width: Math.max(ppf, (outF - inF + 1) * ppf), inF };
  };

  /** Waveform path for the visible part of an audio clip (bars every 2 px). */
  const waveformPath = (clip: AudioClip, clipLeftScreen: number, widthPx: number, h: number): string => {
    const src = audioSources[clip.sourceId];
    if (!src || src.peaks.length === 0 || src.durationSec <= 0) return '';
    const from = Math.max(0, -clipLeftScreen);
    const to = Math.min(widthPx, viewW - clipLeftScreen);
    const mid = h / 2;
    const gain = Math.min(1, clip.volume);
    let d = '';
    for (let x = Math.floor(from / 2) * 2; x <= to; x += 2) {
      const sec = clip.sourceInSec + x / pxPerSec;
      const idx = Math.min(src.peaks.length - 1, Math.floor((sec / src.durationSec) * src.peaks.length));
      const amp = Math.max(0.5, src.peaks[idx] * gain * (mid - 2));
      d += `M${x} ${mid - amp}V${mid + amp}`;
    }
    return d;
  };

  const headerBtn =
    'min-h-[34px] min-w-[34px] px-1.5 flex items-center justify-center gap-1 rounded-[2px] border transition-colors shrink-0';
  const idleBtn = 'bg-[var(--bg-panel)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)]';
  const toolBtn = `${headerBtn} px-2 ${idleBtn}`;

  const audioActive = Boolean(selectedAudio);
  const imageClipActive = Boolean(selectedImageClip && clipSel?.kind === 'image');

  return (
    <div
      dir="ltr"
      className="h-full w-full flex flex-col bg-[var(--bg-panel)] border-t border-[var(--border)] min-h-0 select-none"
      data-testid="motion-timeline"
    >
      {/* Transport header */}
      <div className="h-11 shrink-0 flex items-center gap-1 px-1.5 border-b border-[var(--border)] bg-[var(--bg-elevated)] overflow-x-auto qamar-no-scrollbar">
        <button
          type="button"
          onClick={() => {
            if (!selectedLayer) {
              setNotice(t('Select a layer, then tap + Keyframe.'));
              return;
            }
            keyframeAllAtFrame(selectedLayer.id, currentFrame);
          }}
          aria-label={t('Add keyframe at playhead')}
          title={t('Add keyframe at playhead')}
          className={`${headerBtn} px-2 ${
            allKeyedHere
              ? 'bg-[var(--amber)] border-[var(--amber)] text-[var(--bg-app)]'
              : 'bg-[var(--bg-panel)] border-[var(--amber)] text-[var(--amber)]'
          }`}
        >
          <span className="text-sm font-semibold leading-none">+</span>
          <Diamond className={`w-3.5 h-3.5 ${allKeyedHere ? 'fill-current' : ''}`} />
        </button>

        <div className="px-1.5 min-w-[92px] shrink-0 leading-tight">
          <div className="font-mono tabular-nums text-[13px] font-semibold text-[var(--text-main)]" data-testid="timeline-timecode">
            {formatTimecodeMs(displayFrame / fps)}
          </div>
          <div className="font-mono tabular-nums text-[9px] text-[var(--text-muted)]">
            F {Math.round(displayFrame)} / {lastFrame} · {formatStepLabel(major)}
          </div>
        </div>

        <div className="w-px h-6 bg-[var(--border)] shrink-0" />

        <button type="button" onClick={() => stepFrame(-1, durationFrames)} aria-label={t('Previous frame')} className={`${headerBtn} ${idleBtn}`}>
          <StepBack className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={togglePlay}
          aria-label={isPlaying ? t('Pause') : t('Play')}
          className={`${headerBtn} bg-[var(--accent)] border-[var(--accent)] text-[var(--on-accent)]`}
        >
          {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
        </button>
        <button type="button" onClick={() => stepFrame(1, durationFrames)} aria-label={t('Next frame')} className={`${headerBtn} ${idleBtn}`}>
          <StepForward className="w-4 h-4" />
        </button>

        <div className="w-px h-6 bg-[var(--border)] shrink-0" />

        <button
          type="button"
          onClick={() => toggleBeatMarkerAtFrame(currentFrame)}
          aria-label={t('Mark Beat (M)')}
          title={t('Mark Beat (M)')}
          className={`${headerBtn} px-2 ${
            beatMarkers.includes(currentFrame) ? 'bg-[var(--amber)]/20 border-[var(--amber)] text-[var(--amber)]' : idleBtn
          }`}
        >
          <span className="font-mono text-[10px] font-semibold">{t("M")}</span>
          <span className="text-[10px] font-semibold uppercase tracking-[0.08em]">{t('Beat')}</span>
        </button>
        <button
          type="button"
          onClick={toggleOnionSkin}
          aria-pressed={onionSkinEnabled}
          aria-label={t('Onion Skin')}
          title={t('Onion Skin')}
          className={`${headerBtn} ${onionSkinEnabled ? 'bg-[var(--mint)]/15 border-[var(--mint)] text-[var(--mint)]' : idleBtn}`}
        >
          <Ghost className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={toggleMagneticSnap}
          aria-pressed={magneticSnap}
          aria-label={t('Snap')}
          title={t('Snap')}
          className={`${headerBtn} ${magneticSnap ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)]' : idleBtn}`}
        >
          <Magnet className="w-4 h-4" />
        </button>

        {/* + Audio menu */}
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => setAudioMenuOpen((v) => !v)}
            aria-expanded={audioMenuOpen}
            aria-label={t('+ Audio')}
            className={`${headerBtn} px-2 ${audioLanes > 0 ? 'border-[var(--mint)] text-[var(--mint)] bg-[var(--bg-panel)]' : idleBtn}`}
          >
            <Music className="w-4 h-4" />
            <span className="text-[10px] font-semibold uppercase tracking-[0.08em]">{t('+ Audio')}</span>
          </button>
        </div>
        <button
          type="button"
          onClick={() => imagesInputRef.current?.click()}
          aria-label={t('Add images to layer row')}
          title={t('Add images to layer row')}
          className={`${headerBtn} ${idleBtn}`}
        >
          <ImagePlus className="w-4 h-4" />
        </button>

        <input ref={audioInputRef} type="file" multiple accept="audio/*,.mp3,.wav,.ogg,.m4a,.aac" className="hidden" aria-label={t('Import audio')} onChange={handleAudioFile} />
        <input ref={videoInputRef} type="file" accept="video/*,.mp4,.mov,.webm" className="hidden" aria-label={t('Extract audio from video')} onChange={handleVideoFile} />
        <input ref={imagesInputRef} type="file" multiple accept="image/*" className="hidden" aria-label={t('Add images to layer row')} onChange={handleImagesFile} />

        <div className="ml-auto flex items-center gap-1 shrink-0 pl-1">
          <button type="button" onClick={() => setTimelineZoom(pxPerSec / 1.6)} aria-label={t('Zoom timeline out')} className={`${headerBtn} ${idleBtn}`}>
            <Minus className="w-4 h-4" />
          </button>
          <button type="button" onClick={zoomFit} aria-label={t('Fit timeline')} title={t('Fit timeline')} className={`${headerBtn} px-2 ${idleBtn}`}>
            <Maximize2 className="w-3.5 h-3.5" />
            <span className="text-[10px] font-semibold uppercase tracking-[0.08em]">{t('Fit')}</span>
          </button>
          <button type="button" onClick={() => setTimelineZoom(pxPerSec * 1.6)} aria-label={t('Zoom timeline in')} className={`${headerBtn} ${idleBtn}`}>
            <Plus className="w-4 h-4" />
          </button>
        </div>
      </div>

      {audioMenuOpen && (
        <div className="shrink-0 flex items-center gap-1 px-1.5 py-1 border-b border-[var(--border)] bg-[var(--bg-panel)] overflow-x-auto qamar-no-scrollbar" role="menu">
          <button type="button" role="menuitem" onClick={() => audioInputRef.current?.click()} className={toolBtn}>
            <Music2 className="w-3.5 h-3.5 text-[var(--mint)]" />
            <span className="text-[11px] font-semibold">{t('Import audio file')}</span>
          </button>
          <button type="button" role="menuitem" onClick={() => videoInputRef.current?.click()} className={toolBtn}>
            <Film className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span className="text-[11px] font-semibold">{t('Extract audio from video')}</span>
          </button>
          <button type="button" onClick={() => setAudioMenuOpen(false)} aria-label={t('Close')} className={`${headerBtn} ${idleBtn} ml-auto`}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Track area */}
      <div
        ref={areaRef}
        className="relative flex-1 min-h-0 overflow-clip touch-none overscroll-none cursor-grab active:cursor-grabbing bg-[var(--bg-app)]"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishPointer(e, false)}
        onPointerCancel={(e) => finishPointer(e, true)}
        onWheel={handleWheel}
        data-testid="timeline-track-area"
      >
        {/* Ruler */}
        <div className="absolute inset-x-0 top-0 border-b border-[var(--border)] bg-[var(--bg-panel)] z-10 overflow-clip" style={{ height: RULER_H }}>
          <div className="absolute top-0 bottom-0" style={{ left: offsetX, width: contentW }}>
            {frameTicks.map((f) => (
              <div key={`f${f}`} className="absolute bottom-0 w-px h-[4px] bg-[var(--accent)]/45" style={{ left: f * ppf }} />
            ))}
            {ticks.map(({ sec, major: isMajor }) => (
              <div key={sec.toFixed(4)} className="absolute bottom-0" style={{ left: sec * pxPerSec, height: isMajor ? RULER_H : 7 }}>
                <div className={`w-px h-full ${isMajor ? 'bg-[var(--text-muted)]' : 'bg-[var(--border)]'}`} />
                {isMajor && (
                  <span className="absolute top-0.5 left-1 font-mono tabular-nums text-[9px] text-[var(--text-muted)] whitespace-nowrap">
                    {formatRulerTime(sec, major)}
                  </span>
                )}
              </div>
            ))}
            {beatMarkers.map((b) => (
              <div key={`beat-${b}`} className="absolute bottom-0 w-[7px] h-[7px] -translate-x-1/2 rotate-45 bg-[var(--amber)]" style={{ left: b * ppf }} title={`${t('Beat')} F ${b}`} />
            ))}
          </div>
        </div>

        {/* Rows */}
        <div ref={rowsRef} className="absolute inset-x-0 bottom-0 overflow-clip" style={{ top: RULER_H }}>
          <div className="relative" style={{ transform: `translateY(${-scrollTop}px)` }}>
            <div className="pointer-events-none absolute top-0" style={{ left: offsetX, height: rowsTotalH }}>
              {beatMarkers.map((b) => (
                <div key={`bl-${b}`} className="absolute top-0 bottom-0 w-px bg-[var(--amber)]/30" style={{ left: b * ppf, height: rowsTotalH }} />
              ))}
            </div>

            {/* Audio lanes */}
            {Array.from({ length: audioLanes }, (_, lane) => (
              <div key={`lane-${lane}`} className="relative border-b border-[var(--border)] bg-[var(--mint)]/[0.03]" style={{ height: AUDIO_ROW_H }}>
                <span className="absolute left-1 top-0.5 z-[4] px-1 text-[8px] font-semibold uppercase tracking-[0.1em] text-[var(--text-muted)] bg-[var(--bg-app)]/80 pointer-events-none">
                  {t('Audio')} {lane + 1}
                </span>
                {audioClips
                  .filter((c) => c.track === lane)
                  .map((clip) => {
                    const left = offsetX + clip.startFrame * ppf;
                    const width = Math.max(4, clip.durationSec * pxPerSec);
                    const sel = clipSel?.kind === 'audio' && clipSel.id === clip.id;
                    const h = AUDIO_ROW_H - 8;
                    const fadeInW = clip.fadeInSec * pxPerSec;
                    const fadeOutW = clip.fadeOutSec * pxPerSec;
                    return (
                      <div
                        key={clip.id}
                        data-audio-clip={clip.id}
                        className={`absolute top-1 bottom-1 border ${sel ? 'border-[var(--mint)] bg-[var(--mint)]/20' : 'border-[var(--mint)]/45 bg-[var(--mint)]/10'} ${clip.muted ? 'opacity-40' : ''}`}
                        style={{ left, width }}
                      >
                        <svg className="absolute inset-0 pointer-events-none" width={width} height={h} aria-hidden="true">
                          <path d={waveformPath(clip, left, width, h)} stroke="var(--mint)" strokeWidth={1.2} opacity={0.9} />
                          {fadeInW > 0 && <path d={`M0 ${h} L${fadeInW} 0`} stroke="var(--amber)" strokeWidth={1} fill="none" />}
                          {fadeOutW > 0 && <path d={`M${width - fadeOutW} 0 L${width} ${h}`} stroke="var(--amber)" strokeWidth={1} fill="none" />}
                        </svg>
                        <span
                          className="absolute top-0 px-1 truncate text-[9px] font-semibold text-[var(--text-main)] bg-[var(--bg-app)]/70 pointer-events-none"
                          style={{
                            left: Math.max(0, Math.min(width - 60, -left + 4)),
                            maxWidth: Math.max(0, Math.min(160, width - 4)),
                          }}
                        >
                          {clip.solo ? 'S · ' : ''}
                          {clip.name}
                        </span>
                        {sel && (
                          <>
                            <div data-edge="trimL" aria-label={t('Trim clip start')} className="absolute -left-px top-0 bottom-0 w-[12px] bg-[var(--mint)] cursor-ew-resize" />
                            <div data-edge="trimR" aria-label={t('Trim clip end')} className="absolute -right-px top-0 bottom-0 w-[12px] bg-[var(--mint)] cursor-ew-resize" />
                          </>
                        )}
                      </div>
                    );
                  })}
              </div>
            ))}

            {layersTopFirst.length === 0 && (
              <div className="px-4 py-6 text-center text-xs text-[var(--text-muted)]">
                {t('No layers yet — tap + on the stage to add one.')}
              </div>
            )}

            {layersTopFirst.map((layer, rowIndex) => {
              const isSelected = layer.id === selectedLayerId;
              const { left, width, inF } = barFor(layer);
              const color = LAYER_TYPE_COLOR[layer.type];
              const labelShift = Math.max(0, Math.min(width - 72, leftEdgeX - left + 4));
              const frames = layerKeyFrames(layer);
              const isDragged = reorderUi?.fromRow === rowIndex;
              const isDropTarget = reorderUi && reorderUi.overRow === rowIndex && reorderUi.fromRow !== rowIndex;
              const dropAbove = reorderUi ? reorderUi.overRow < reorderUi.fromRow : false;
              return (
                <React.Fragment key={layer.id}>
                  <div
                    data-layer-row={rowIndex}
                    className={`relative border-b border-[var(--border)] ${isSelected ? 'bg-[var(--accent)]/5' : ''} ${isDragged ? 'opacity-60' : ''}`}
                    style={{ height: LAYER_ROW_H }}
                  >
                    {isDropTarget && (
                      <div className={`absolute inset-x-0 h-[2px] bg-[var(--accent)] z-[6] ${dropAbove ? 'top-0' : 'bottom-0'}`} />
                    )}
                    <div
                      data-layer-bar={layer.id}
                      data-row={rowIndex}
                      className={`absolute top-1 bottom-1 border ${isSelected || isDragged ? 'border-[var(--accent)]' : 'border-[var(--border)]'} ${layer.visible ? '' : 'opacity-45'}`}
                      style={{
                        left: offsetX + left,
                        width,
                        background: `color-mix(in oklab, ${color} ${isSelected ? 26 : 16}%, var(--bg-panel))`,
                      }}
                    >
                      <div className="absolute left-0 top-0 bottom-0 w-[3px]" style={{ background: color }} />

                      {/* Multi-clip image sequence segments */}
                      {layer.clips?.map((clip) => {
                        const cl = (clip.startFrame - inF) * ppf;
                        const cw = Math.max(3, (clip.endFrame - clip.startFrame + 1) * ppf);
                        const sel = clipSel?.kind === 'image' && clipSel.id === clip.id;
                        const asset = activeProject.assets[clip.assetId];
                        return (
                          <div
                            key={clip.id}
                            data-image-clip={clip.id}
                            data-layer-id={layer.id}
                            className={`absolute top-0 bottom-0 border-x overflow-hidden ${sel ? 'border-[var(--accent)] bg-[var(--accent)]/25 z-[3]' : 'border-[var(--bg-app)] bg-[var(--bg-elevated)]/80 z-[2]'}`}
                            style={{ left: cl, width: cw }}
                          >
                            {asset && cw > 18 && (
                              <img
                                src={asset.dataUrl}
                                alt=""
                                draggable={false}
                                className="absolute left-0.5 top-0.5 bottom-0.5 h-[calc(100%-4px)] w-auto max-w-[40px] object-contain pointer-events-none qamar-checkerboard"
                              />
                            )}
                            {cw > 64 && (
                              <span className="absolute left-[44px] top-1/2 -translate-y-1/2 truncate max-w-[calc(100%-48px)] text-[9px] font-semibold text-[var(--text-main)] pointer-events-none">
                                {clip.name}
                              </span>
                            )}
                            {sel && (
                              <>
                                <div data-edge="trimL" aria-label={t('Trim clip start')} className="absolute left-0 top-0 bottom-0 w-[10px] bg-[var(--accent)] cursor-ew-resize" />
                                <div data-edge="trimR" aria-label={t('Trim clip end')} className="absolute right-0 top-0 bottom-0 w-[10px] bg-[var(--accent)] cursor-ew-resize" />
                              </>
                            )}
                          </div>
                        );
                      })}

                      <span
                        className="absolute top-1/2 -translate-y-1/2 z-[4] truncate text-[11px] font-semibold text-[var(--text-main)] pointer-events-none"
                        style={{
                          left: 8 + labelShift,
                          maxWidth: Math.max(0, Math.min(150, width - 12 - labelShift)),
                          textShadow: '0 0 3px var(--bg-panel)',
                        }}
                      >
                        {layer.clips?.length ? '' : layer.name}
                        {layer.parentId && <span className="ml-1 text-[9px] text-[var(--amber)]">⤷</span>}
                      </span>
                      {frames.map((f) => (
                        <div
                          key={f}
                          className="absolute bottom-0.5 z-[4] w-[6px] h-[6px] -translate-x-1/2 rotate-45 bg-[var(--amber)] pointer-events-none"
                          style={{ left: (f - inF) * ppf }}
                        />
                      ))}
                      {isSelected && !layer.locked && !layer.clips?.length && (
                        <>
                          <div data-trim="in" data-layer-id={layer.id} aria-label={t('Trim layer start')} className="absolute -left-[1px] top-0 bottom-0 w-[10px] bg-[var(--accent)] cursor-ew-resize flex items-center justify-center">
                            <div className="w-px h-3 bg-[var(--on-accent)]" />
                          </div>
                          <div data-trim="out" data-layer-id={layer.id} aria-label={t('Trim layer end')} className="absolute -right-[1px] top-0 bottom-0 w-[10px] bg-[var(--accent)] cursor-ew-resize flex items-center justify-center">
                            <div className="w-px h-3 bg-[var(--on-accent)]" />
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {isSelected &&
                    !reorderUi &&
                    propertyRows.map((row) => (
                      <div key={row.key} data-layer-row={rowIndex} className="relative border-b border-[var(--border)] bg-[var(--bg-panel)]/60" style={{ height: PROP_ROW_H }}>
                        <span className="absolute left-2 top-1/2 -translate-y-1/2 z-[5] px-1 text-[9px] font-semibold uppercase tracking-[0.1em] text-[var(--text-muted)] bg-[var(--bg-app)]/80 pointer-events-none">
                          {row.label}
                          {!row.effectId && selectedLayer?.loopModes?.[row.property as AnimatableProperty] && (
                            <span className="ml-1 text-[var(--mint)]">↻ {t(selectedLayer.loopModes[row.property as AnimatableProperty]!)}</span>
                          )}
                        </span>
                        <div className="absolute inset-y-0" style={{ left: offsetX, width: contentW }}>
                          {row.keyframes.length > 1 && (
                            <div
                              className="absolute top-1/2 h-px bg-[var(--amber)]/40"
                              style={{
                                left: row.keyframes[0].frame * ppf,
                                width: (row.keyframes[row.keyframes.length - 1].frame - row.keyframes[0].frame) * ppf,
                              }}
                            />
                          )}
                          {row.keyframes.map((kf) => {
                            const sel = selectedKeyframe?.keyframeId === kf.id;
                            return (
                              <div
                                key={kf.id}
                                data-kf-row={row.key}
                                data-kf-id={kf.id}
                                role="button"
                                aria-label={`${row.label} ${t('Keyframe')} F ${kf.frame}`}
                                className="absolute top-1/2 w-[22px] h-[22px] -translate-x-1/2 -translate-y-1/2 flex items-center justify-center cursor-pointer"
                                style={{ left: kf.frame * ppf }}
                              >
                                <div
                                  className={`w-[10px] h-[10px] rotate-45 border ${
                                    sel
                                      ? 'bg-[var(--text-main)] border-[var(--amber)]'
                                      : kf.easing.kind === 'linear'
                                      ? 'bg-[var(--bg-app)] border-[var(--amber)]'
                                      : 'bg-[var(--amber)] border-[var(--amber)]'
                                  }`}
                                />
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                </React.Fragment>
              );
            })}
          </div>
        </div>

        {/* Out-of-range shading */}
        <div className="pointer-events-none absolute top-0 bottom-0 left-0 bg-[var(--bg-app)]/70" style={{ width: Math.max(0, offsetX) }} />
        <div className="pointer-events-none absolute top-0 bottom-0 right-0 bg-[var(--bg-app)]/70" style={{ width: Math.max(0, viewW - (offsetX + contentW)) }} />

        {/* Fixed center playhead */}
        <div className="pointer-events-none absolute top-0 bottom-0 z-20" style={{ left: center }}>
          <div className="absolute top-0 bottom-0 -translate-x-1/2 w-[2px] bg-[var(--accent)]" />
          <div className="absolute top-0 -translate-x-1/2 px-1 h-[16px] flex items-center bg-[var(--accent)] font-mono tabular-nums text-[9px] font-semibold text-[var(--on-accent)]">
            {Math.round(displayFrame)}
          </div>
        </div>

        {reorderUi && (
          <div className="pointer-events-none absolute right-2 bottom-2 z-30 px-2 py-1 bg-[var(--accent)] text-[10px] font-semibold text-[var(--on-accent)]">
            {t('Drag to reorder layers')}
          </div>
        )}
        {busy && (
          <div className="absolute inset-x-0 bottom-0 z-30 px-3 py-2 bg-[var(--bg-panel)] border-t border-[var(--accent)] text-[11px] text-[var(--text-main)] flex items-center gap-2">
            <span className="w-2 h-2 bg-[var(--accent)] animate-pulse" />
            {busy}
          </div>
        )}
      </div>

      {/* Contextual action strip: audio clip / image clip / keyframe */}
      {audioActive && selectedAudio ? (
        <div className="shrink-0 flex items-center gap-1 px-1.5 py-1 border-t border-[var(--border)] bg-[var(--bg-elevated)] overflow-x-auto qamar-no-scrollbar" data-testid="audio-clip-toolbar">
          <span className="qamar-micro px-1 shrink-0 max-w-[90px] truncate">{selectedAudio.name}</span>
          <button type="button" onClick={() => splitAudioClip(selectedAudio.id, currentFrame)} className={toolBtn} aria-label={t('Split')}>
            <Scissors className="w-3.5 h-3.5" />
            <span className="text-[11px] font-semibold">{t('Split')}</span>
          </button>
          <ScrubValue
            label={t('Volume %')}
            value={selectedAudio.volume}
            min={0}
            max={2}
            step={0.01}
            format={(v) => `${Math.round(v * 100)}%`}
            displayScale={100}
            onStart={() => pushHistorySnapshot('Audio Volume')}
            onChange={(v) => updateAudioClip(selectedAudio.id, { volume: v })}
          />
          <button
            type="button"
            onClick={() => updateAudioClip(selectedAudio.id, { muted: !selectedAudio.muted }, true)}
            aria-pressed={selectedAudio.muted}
            className={`${headerBtn} px-2 ${selectedAudio.muted ? 'bg-[var(--rose)]/15 border-[var(--rose)] text-[var(--rose)]' : idleBtn}`}
          >
            {selectedAudio.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            <span className="text-[11px] font-semibold">{t('Mute')}</span>
          </button>
          <button
            type="button"
            onClick={() => updateAudioClip(selectedAudio.id, { solo: !selectedAudio.solo }, true)}
            aria-pressed={selectedAudio.solo}
            className={`${headerBtn} px-2 ${selectedAudio.solo ? 'bg-[var(--amber)]/15 border-[var(--amber)] text-[var(--amber)]' : idleBtn}`}
          >
            <span className="font-mono text-[11px] font-bold">{t("S")}</span>
            <span className="text-[11px] font-semibold">{t('Solo')}</span>
          </button>
          <ScrubValue
            label={t('Fade In')}
            value={selectedAudio.fadeInSec}
            min={0}
            max={Math.max(0, selectedAudio.durationSec / 2)}
            step={0.05}
            format={(v) => `${v.toFixed(2)}s`}
            onStart={() => pushHistorySnapshot('Audio Fade')}
            onChange={(v) => updateAudioClip(selectedAudio.id, { fadeInSec: v })}
          />
          <ScrubValue
            label={t('Fade Out')}
            value={selectedAudio.fadeOutSec}
            min={0}
            max={Math.max(0, selectedAudio.durationSec / 2)}
            step={0.05}
            format={(v) => `${v.toFixed(2)}s`}
            onStart={() => pushHistorySnapshot('Audio Fade')}
            onChange={(v) => updateAudioClip(selectedAudio.id, { fadeOutSec: v })}
          />
          <button type="button" onClick={() => void runSeparation('vocals')} disabled={Boolean(busy)} className={toolBtn} title={t('Isolate Vocals')}>
            <Mic className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span className="text-[11px] font-semibold">{t('Isolate Vocals')}</span>
          </button>
          <button type="button" onClick={() => void runSeparation('instrumental')} disabled={Boolean(busy)} className={toolBtn} title={t('Music Only')}>
            <Music2 className="w-3.5 h-3.5 text-[var(--mint)]" />
            <span className="text-[11px] font-semibold">{t('Music Only')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              removeAudioClip(selectedAudio.id);
              setClipSel(null);
            }}
            aria-label={t('Delete clip')}
            className={`${headerBtn} bg-[var(--bg-panel)] border-[var(--border)] text-[var(--rose)]`}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => setClipSel(null)} aria-label={t('Close')} className={`${headerBtn} ${idleBtn}`}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : imageClipActive && selectedImageClip && clipSel?.kind === 'image' ? (
        <div className="h-11 shrink-0 flex items-center gap-1 px-1.5 border-t border-[var(--border)] bg-[var(--bg-elevated)] overflow-x-auto qamar-no-scrollbar" data-testid="image-clip-toolbar">
          <span className="qamar-micro px-1 shrink-0 max-w-[110px] truncate">{selectedImageClip.name}</span>
          <span className="font-mono tabular-nums text-[10px] text-[var(--text-muted)] shrink-0">
            F{selectedImageClip.startFrame}–{selectedImageClip.endFrame}
          </span>
          <button type="button" onClick={() => splitLayerClip(clipSel.layerId, selectedImageClip.id, currentFrame)} className={toolBtn}>
            <Scissors className="w-3.5 h-3.5" />
            <span className="text-[11px] font-semibold">{t('Split')}</span>
          </button>
          <button type="button" onClick={() => imagesInputRef.current?.click()} className={toolBtn}>
            <ImagePlus className="w-3.5 h-3.5" />
            <span className="text-[11px] font-semibold">{t('+ Images')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              removeLayerClip(clipSel.layerId, selectedImageClip.id);
              setClipSel(null);
            }}
            aria-label={t('Delete clip')}
            className={`${headerBtn} bg-[var(--bg-panel)] border-[var(--border)] text-[var(--rose)]`}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => setClipSel(null)} aria-label={t('Close')} className={`${headerBtn} ${idleBtn} ml-auto`}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (selectedKfInfo || copiedKeyframe) ? (
        <div className="h-10 shrink-0 flex items-center gap-1 px-1.5 border-t border-[var(--border)] bg-[var(--bg-elevated)] overflow-x-auto qamar-no-scrollbar">
          {selectedKfInfo && (
            <>
              <span className="qamar-micro px-1 shrink-0">
                {selectedKfInfo.row.label} · F{selectedKfInfo.kf.frame}
              </span>
              <button
                type="button"
                onClick={() =>
                  openGraphEditor({
                    layerId: selectedKfInfo.row.layerId,
                    property: selectedKfInfo.row.property,
                    effectId: selectedKfInfo.row.effectId,
                    keyframeId: selectedKfInfo.kf.id,
                  })
                }
                className={`${headerBtn} px-2 bg-[var(--bg-panel)] border-[var(--accent)] text-[var(--text-main)]`}
              >
                <Spline className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span className="text-[11px] font-semibold">{t('Easing')}</span>
              </button>
              {!selectedKfInfo.row.effectId && (
                <button type="button" onClick={copySelectedKf} aria-label={t('Copy keyframe')} className={`${headerBtn} ${idleBtn}`}>
                  <Copy className="w-3.5 h-3.5" />
                </button>
              )}
              <button type="button" onClick={deleteSelectedKf} aria-label={t('Delete keyframe')} className={`${headerBtn} bg-[var(--bg-panel)] border-[var(--border)] text-[var(--rose)]`}>
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          {copiedKeyframe && selectedLayer && (
            <button type="button" onClick={pasteKf} className={`${headerBtn} px-2 ${idleBtn}`} aria-label={t('Paste keyframe at playhead')}>
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span className="text-[11px] font-semibold">{t('Paste')} @ F{currentFrame}</span>
            </button>
          )}
          {evaluatedSelected && (
            <span className="ml-auto font-mono tabular-nums text-[10px] text-[var(--text-muted)] shrink-0 pr-1">
              X {Math.round(evaluatedSelected.transform.x)} · Y {Math.round(evaluatedSelected.transform.y)}
            </span>
          )}
        </div>
      ) : null}
    </div>
  );
};
