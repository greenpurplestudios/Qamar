import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ClipboardPaste,
  Copy,
  Diamond,
  Ghost,
  Magnet,
  Music,
  Pause,
  Play,
  Spline,
  StepBack,
  StepForward,
  Trash2,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { AnimatableProperty, Keyframe, Layer } from '../types/qamar';
import { useProjectStore } from '../store/useProjectStore';
import { useTimelineStore } from '../store/useTimelineStore';
import {
  ANIMATABLE_PROPERTIES,
  evaluateLayerAtFrame,
  getAllLayerKeyframeFrames,
  sortKeyframes,
} from '../engine/animationEvaluator';
import { SHADER_EFFECT_CATALOG } from '../engine/shaderFilters';
import { decodeLocalAudioFile, snapFrameToBeat } from '../engine/audioEngine';

const BASE_PX_PER_FRAME = 6;
const RULER_H = 22;
const AUDIO_ROW_H = 34;
const LAYER_ROW_H = 36;
const PROP_ROW_H = 26;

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

type DragTarget =
  | { kind: 'scrub' }
  | { kind: 'layer'; layerId: string }
  | { kind: 'kf'; row: TrackRow; kf: Keyframe }
  | { kind: 'trim'; layerId: string; edge: 'in' | 'out'; startIn: number; startOut: number };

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
  const setAudioTrack = useProjectStore((s) => s.setAudioTrack);
  const updateAudioTrack = useProjectStore((s) => s.updateAudioTrack);
  const toggleBeatMarkerAtFrame = useProjectStore((s) => s.toggleBeatMarkerAtFrame);
  const pushHistorySnapshot = useProjectStore((s) => s.pushHistorySnapshot);
  const setNotice = useProjectStore((s) => s.setNotice);

  const currentFrame = useTimelineStore((s) => s.currentFrame);
  const isPlaying = useTimelineStore((s) => s.isPlaying);
  const onionSkinEnabled = useTimelineStore((s) => s.onionSkinEnabled);
  const magneticSnap = useTimelineStore((s) => s.magneticSnap);
  const timelineZoom = useTimelineStore((s) => s.timelineZoom);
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
  const dragRef = useRef<DragState | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ dist: number; zoom: number } | null>(null);

  const [viewW, setViewW] = useState(360);
  const [scrubFrame, setScrubFrame] = useState<number | null>(null);
  const [scrollTop, setScrollTop] = useState(0);

  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) setViewW(Math.max(1, entry.contentRect.width));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fps = activeProject?.fps ?? 30;
  const durationFrames = activeProject?.durationFrames ?? 120;
  const lastFrame = Math.max(0, durationFrames - 1);
  const beatMarkers = activeProject?.beatMarkers ?? [];
  const audioTrack = activeProject?.audioTrack ?? null;
  const ppf = BASE_PX_PER_FRAME * timelineZoom;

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
        label: PROP_SHORT[prop],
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
          label: `${meta.label.split(' ')[0]} · ${spec.label}`,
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
  const leftEdgeX = -offsetX; // content-space x at the visible left edge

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

  const rowsTotalH =
    (audioTrack ? AUDIO_ROW_H : 0) +
    layersTopFirst.length * LAYER_ROW_H +
    propertyRows.length * PROP_ROW_H;
  const maxScroll = Math.max(0, rowsTotalH - ((rowsRef.current?.clientHeight ?? 0) || 0));

  const clampFrame = (f: number) => Math.max(0, Math.min(lastFrame, f));

  const snapScrubFrame = (f: number): number => {
    const rounded = Math.round(clampFrame(f));
    if (!magneticSnap) return rounded;
    const candidates = [...beatMarkers];
    if (selectedLayer) candidates.push(...layerKeyFrames(selectedLayer));
    return snapFrameToBeat(rounded, candidates, 2).frame;
  };

  // -------- Pointer handling: drag horizontally = scrub, vertically = scroll rows --------
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const area = areaRef.current;
    if (!area) return;
    area.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      const [a, b] = Array.from(pointersRef.current.values());
      pinchRef.current = { dist: Math.max(10, Math.abs(a.x - b.x)), zoom: timelineZoom };
      dragRef.current = null;
      setScrubFrame(null);
      return;
    }
    if (pointersRef.current.size > 2) return;

    const el = e.target as HTMLElement;
    let target: DragTarget = { kind: 'scrub' };
    const trimEl = el.closest<HTMLElement>('[data-trim]');
    const kfEl = el.closest<HTMLElement>('[data-kf-row]');
    const barEl = el.closest<HTMLElement>('[data-layer-bar]');
    if (trimEl) {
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
      target = { kind: 'layer', layerId: barEl.dataset.layerBar };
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
      const dist = Math.max(10, Math.abs(a.x - b.x));
      setTimelineZoom(pinchRef.current.zoom * (dist / pinchRef.current.dist));
      return;
    }

    const st = dragRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    if (!st.moved && Math.hypot(dx, dy) > 5) {
      st.moved = true;
      st.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
    }
    if (!st.moved) return;

    const t = st.target;
    if (t.kind === 'kf' && st.axis === 'x') {
      const nextFrame = clampFrame(Math.round(t.kf.frame + dx / ppf));
      if (!st.historyPushed) {
        pushHistorySnapshot('Move Keyframe');
        st.historyPushed = true;
      }
      if (t.row.effectId) {
        moveShaderEffectKeyframe(t.row.layerId, t.row.effectId, t.row.property, t.kf.id, nextFrame, false);
      } else {
        moveKeyframeFrame(t.row.layerId, t.row.property as AnimatableProperty, t.kf.id, nextFrame, false);
      }
      return;
    }

    if (t.kind === 'trim' && st.axis === 'x') {
      const deltaFrames = Math.round(dx / ppf);
      if (!st.historyPushed) {
        pushHistorySnapshot('Trim Layer');
        st.historyPushed = true;
      }
      if (t.edge === 'in') {
        const nextIn = Math.max(0, Math.min(t.startOut - 1, t.startIn + deltaFrames));
        updateLayer(t.layerId, { inFrame: nextIn }, false);
      } else {
        const nextOut = Math.min(lastFrame, Math.max(t.startIn + 1, t.startOut + deltaFrames));
        updateLayer(t.layerId, { outFrame: nextOut }, false);
      }
      return;
    }

    if (st.axis === 'y') {
      setScrollTop(Math.max(0, Math.min(maxScroll, st.startScroll - dy)));
      return;
    }

    // Horizontal scrub under the fixed center playhead
    if (isPlaying) setIsPlaying(false);
    const next = clampFrame(st.startFrame - dx / ppf);
    setScrubFrame(next);
    const rounded = Math.round(next);
    if (rounded !== useTimelineStore.getState().currentFrame) {
      setCurrentFrame(rounded, durationFrames);
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;

    const st = dragRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    dragRef.current = null;

    if (scrubFrame !== null) {
      setCurrentFrame(snapScrubFrame(scrubFrame), durationFrames);
      setScrubFrame(null);
    }
    if (cancelled || st.moved) return;

    // Tap actions
    const t = st.target;
    if (t.kind === 'kf') {
      const isSame =
        selectedKeyframe?.keyframeId === t.kf.id && selectedKeyframe.layerId === t.row.layerId;
      const ref = {
        layerId: t.row.layerId,
        property: t.row.property,
        effectId: t.row.effectId,
        keyframeId: t.kf.id,
      };
      setCurrentFrame(t.kf.frame, durationFrames);
      if (isSame) openGraphEditor(ref);
      else setSelectedKeyframe(ref);
    } else if (t.kind === 'layer' || t.kind === 'trim') {
      selectLayer(t.layerId);
      if (t.kind === 'layer') onLayerTap(t.layerId);
    } else {
      setSelectedKeyframe(null);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) {
      setTimelineZoom(timelineZoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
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

  // -------- Selected keyframe actions --------
  const selectedKfInfo = (() => {
    if (!selectedKeyframe || !selectedLayer || selectedKeyframe.layerId !== selectedLayer.id) {
      return null;
    }
    const row = propertyRows.find(
      (r) =>
        r.property === selectedKeyframe.property &&
        (r.effectId ?? null) === (selectedKeyframe.effectId ?? null)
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
    setNotice(`Copied ${selectedKfInfo.row.label} keyframe.`);
  };

  const pasteKf = () => {
    if (!selectedLayer || !copiedKeyframe) return;
    setKeyframe(
      selectedLayer.id,
      copiedKeyframe.property,
      currentFrame,
      copiedKeyframe.value,
      copiedKeyframe.easing,
      true
    );
    setNotice(`Pasted ${PROP_SHORT[copiedKeyframe.property]} keyframe at frame ${currentFrame}.`);
  };

  const handleAudioFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const decoded = await decodeLocalAudioFile(file);
      setAudioTrack(decoded);
      setNotice(`Imported "${decoded.name}" — press M (or Beat) to mark beats.`);
    } catch {
      setNotice('Could not decode that audio file. Try an .mp3 or .wav.');
    }
  };

  // -------- Ruler ticks --------
  const visibleStart = Math.max(0, Math.floor(leftEdgeX / ppf) - 2);
  const visibleEnd = Math.min(lastFrame, Math.ceil((leftEdgeX + viewW) / ppf) + 2);
  const minorStep = ppf >= 14 ? 1 : ppf >= 7 ? 2 : 5;
  const ticks: Array<{ f: number; major: boolean }> = [];
  for (let f = visibleStart - (visibleStart % minorStep); f <= visibleEnd; f += minorStep) {
    if (f < 0) continue;
    ticks.push({ f, major: f % fps === 0 });
  }

  const evaluatedSelected = selectedLayer
    ? evaluateLayerAtFrame(selectedLayer, currentFrame, fps)
    : null;

  // Bar geometry helper
  const barFor = (layer: Layer) => {
    const inF = Math.max(0, layer.inFrame ?? 0);
    const outF = Math.min(lastFrame, layer.outFrame ?? lastFrame);
    const left = inF * ppf;
    const width = Math.max(ppf, (outF - inF + 1) * ppf);
    return { left, width };
  };

  const headerBtn =
    'min-h-[34px] min-w-[34px] px-1.5 flex items-center justify-center gap-1 rounded-[2px] border transition-colors shrink-0';
  const idleBtn =
    'bg-[var(--bg-panel)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)]';

  return (
    <div
      className="h-full w-full flex flex-col bg-[var(--bg-panel)] border-t border-[var(--border)] min-h-0 select-none"
      data-testid="motion-timeline"
    >
      {/* Transport header */}
      <div className="h-11 shrink-0 flex items-center gap-1 px-1.5 border-b border-[var(--border)] bg-[var(--bg-elevated)] overflow-x-auto qamar-no-scrollbar">
        <button
          type="button"
          onClick={() => {
            if (!selectedLayer) {
              setNotice('Select a layer, then tap + Keyframe.');
              return;
            }
            keyframeAllAtFrame(selectedLayer.id, currentFrame);
          }}
          aria-label="Add keyframe at playhead"
          title="Add / remove keyframes for the selected layer at the playhead"
          className={`${headerBtn} px-2 ${
            allKeyedHere
              ? 'bg-[var(--amber)] border-[var(--amber)] text-[var(--bg-app)]'
              : 'bg-[var(--bg-panel)] border-[var(--amber)] text-[var(--amber)]'
          }`}
        >
          <span className="text-sm font-semibold leading-none">+</span>
          <Diamond className={`w-3.5 h-3.5 ${allKeyedHere ? 'fill-current' : ''}`} />
        </button>

        <div className="px-1.5 min-w-[84px] shrink-0 leading-tight">
          <div className="font-mono tabular-nums text-[13px] font-semibold text-[var(--text-main)]">
            {formatTimecode(displayFrame, fps)}
          </div>
          <div className="font-mono tabular-nums text-[9px] text-[var(--text-muted)]">
            F {Math.round(displayFrame)} / {lastFrame}
          </div>
        </div>

        <div className="w-px h-6 bg-[var(--border)] shrink-0" />

        <button
          type="button"
          onClick={() => stepFrame(-1, durationFrames)}
          aria-label="Previous frame"
          className={`${headerBtn} ${idleBtn}`}
        >
          <StepBack className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={togglePlay}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          className={`${headerBtn} bg-[var(--accent)] border-[var(--accent)] text-[var(--on-accent)]`}
        >
          {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={() => stepFrame(1, durationFrames)}
          aria-label="Next frame"
          className={`${headerBtn} ${idleBtn}`}
        >
          <StepForward className="w-4 h-4" />
        </button>

        <div className="w-px h-6 bg-[var(--border)] shrink-0" />

        <button
          type="button"
          onClick={() => toggleBeatMarkerAtFrame(currentFrame)}
          aria-label="Mark beat at playhead (M)"
          title="Mark Beat (M)"
          className={`${headerBtn} px-2 ${
            beatMarkers.includes(currentFrame)
              ? 'bg-[var(--amber)]/20 border-[var(--amber)] text-[var(--amber)]'
              : idleBtn
          }`}
        >
          <span className="font-mono text-[10px] font-semibold">M</span>
          <span className="text-[10px] font-semibold uppercase tracking-[0.08em]">Beat</span>
        </button>
        <button
          type="button"
          onClick={toggleOnionSkin}
          aria-pressed={onionSkinEnabled}
          aria-label="Toggle onion skinning"
          title="Onion Skin (prev / next frame ghosts)"
          className={`${headerBtn} ${
            onionSkinEnabled ? 'bg-[var(--mint)]/15 border-[var(--mint)] text-[var(--mint)]' : idleBtn
          }`}
        >
          <Ghost className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={toggleMagneticSnap}
          aria-pressed={magneticSnap}
          aria-label="Toggle snapping to beats and keyframes"
          title="Snap to beats & keyframes"
          className={`${headerBtn} ${
            magneticSnap ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)]' : idleBtn
          }`}
        >
          <Magnet className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => audioInputRef.current?.click()}
          aria-label="Import audio track"
          title="Import .mp3 / .wav audio"
          className={`${headerBtn} ${audioTrack ? 'border-[var(--mint)] text-[var(--mint)] bg-[var(--bg-panel)]' : idleBtn}`}
        >
          <Music className="w-4 h-4" />
        </button>
        <input
          ref={audioInputRef}
          type="file"
          accept="audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/ogg,.mp3,.wav,.ogg"
          className="hidden"
          aria-label="Audio file"
          onChange={handleAudioFile}
        />

        <div className="ml-auto flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setTimelineZoom(timelineZoom / 1.25)}
            aria-label="Zoom timeline out"
            className={`${headerBtn} ${idleBtn}`}
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setTimelineZoom(timelineZoom * 1.25)}
            aria-label="Zoom timeline in"
            className={`${headerBtn} ${idleBtn}`}
          >
            <ZoomIn className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Track area — drag horizontally to scrub under the fixed center playhead */}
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
        <div
          className="absolute inset-x-0 top-0 border-b border-[var(--border)] bg-[var(--bg-panel)] z-10 overflow-clip"
          style={{ height: RULER_H }}
        >
          <div className="absolute top-0 bottom-0" style={{ left: offsetX, width: contentW }}>
            {ticks.map(({ f, major }) => (
              <div
                key={f}
                className="absolute bottom-0"
                style={{ left: f * ppf, height: major ? RULER_H : 6 }}
              >
                <div className={`w-px h-full ${major ? 'bg-[var(--text-muted)]' : 'bg-[var(--border)]'}`} />
                {major && (
                  <span className="absolute top-0.5 left-1 font-mono tabular-nums text-[9px] text-[var(--text-muted)] whitespace-nowrap">
                    {f / fps}s
                  </span>
                )}
              </div>
            ))}
            {beatMarkers.map((b) => (
              <div
                key={`beat-${b}`}
                className="absolute bottom-0 w-[7px] h-[7px] -translate-x-1/2 rotate-45 bg-[var(--amber)]"
                style={{ left: b * ppf }}
                title={`Beat @ F ${b}`}
              />
            ))}
          </div>
        </div>

        {/* Rows */}
        <div ref={rowsRef} className="absolute inset-x-0 bottom-0 overflow-clip" style={{ top: RULER_H }}>
          <div style={{ transform: `translateY(${-scrollTop}px)` }}>
            {/* Beat marker guide lines */}
            <div className="pointer-events-none absolute top-0" style={{ left: offsetX, height: rowsTotalH }}>
              {beatMarkers.map((b) => (
                <div
                  key={`beat-line-${b}`}
                  className="absolute top-0 bottom-0 w-px bg-[var(--amber)]/30"
                  style={{ left: b * ppf }}
                />
              ))}
            </div>

            {/* Audio waveform track */}
            {audioTrack && (
              <div className="relative border-b border-[var(--border)]" style={{ height: AUDIO_ROW_H }}>
                <div
                  className="absolute top-1 bottom-1 border border-[var(--mint)]/50 bg-[var(--mint)]/10 overflow-hidden"
                  style={{
                    left: offsetX + audioTrack.offsetFrames * ppf,
                    width: Math.max(ppf, audioTrack.durationSec * fps * ppf),
                  }}
                >
                  <svg
                    className="w-full h-full"
                    preserveAspectRatio="none"
                    viewBox={`0 0 ${audioTrack.peaks.length} 100`}
                    aria-hidden="true"
                  >
                    {audioTrack.peaks.map((peak, i) => {
                      const h = Math.max(2, peak * 92);
                      return (
                        <rect
                          key={i}
                          x={i + 0.15}
                          y={50 - h / 2}
                          width={0.7}
                          height={h}
                          fill="var(--mint)"
                          opacity={audioTrack.muted ? 0.3 : 0.85}
                        />
                      );
                    })}
                  </svg>
                </div>
                {/* Fixed audio controls (not translated) */}
                <div className="absolute left-1 top-1/2 -translate-y-1/2 flex items-center gap-1 z-[5]">
                  <span className="max-w-[90px] truncate px-1.5 py-0.5 text-[10px] font-semibold bg-[var(--bg-panel)] border border-[var(--border)] text-[var(--mint)]">
                    {audioTrack.name}
                  </span>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => updateAudioTrack({ muted: !audioTrack.muted })}
                    aria-label={audioTrack.muted ? 'Unmute audio' : 'Mute audio'}
                    className="w-6 h-6 flex items-center justify-center bg-[var(--bg-panel)] border border-[var(--border)] text-[var(--text-main)]"
                  >
                    {audioTrack.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                  </button>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setAudioTrack(null)}
                    aria-label="Remove audio track"
                    className="w-6 h-6 flex items-center justify-center bg-[var(--bg-panel)] border border-[var(--border)] text-[var(--rose)]"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              </div>
            )}

            {layersTopFirst.length === 0 && (
              <div className="px-4 py-6 text-center text-xs text-[var(--text-muted)]">
                No layers yet — tap <span className="text-[var(--amber)] font-semibold">+</span> on the stage to add one.
              </div>
            )}

            {layersTopFirst.map((layer) => {
              const isSelected = layer.id === selectedLayerId;
              const { left, width } = barFor(layer);
              const color = LAYER_TYPE_COLOR[layer.type];
              const labelShift = Math.max(0, Math.min(width - 72, leftEdgeX - left + 4));
              const frames = layerKeyFrames(layer);
              return (
                <React.Fragment key={layer.id}>
                  <div
                    className={`relative border-b border-[var(--border)] ${isSelected ? 'bg-[var(--accent)]/5' : ''}`}
                    style={{ height: LAYER_ROW_H }}
                  >
                    <div
                      data-layer-bar={layer.id}
                      className={`absolute top-1 bottom-1 border ${
                        isSelected ? 'border-[var(--accent)]' : 'border-[var(--border)]'
                      } ${layer.visible ? '' : 'opacity-45'}`}
                      style={{
                        left: offsetX + left,
                        width,
                        background: `color-mix(in oklab, ${color} ${isSelected ? 26 : 16}%, var(--bg-panel))`,
                      }}
                    >
                      <div className="absolute left-0 top-0 bottom-0 w-[3px]" style={{ background: color }} />
                      <span
                        className="absolute top-1/2 -translate-y-1/2 max-w-[150px] truncate text-[11px] font-semibold text-[var(--text-main)] pointer-events-none"
                        style={{ left: 8 + labelShift }}
                      >
                        {layer.name}
                        {layer.parentId && <span className="ml-1 text-[9px] text-[var(--amber)]">⤷</span>}
                      </span>
                      {frames.map((f) => (
                        <div
                          key={f}
                          className="absolute bottom-0.5 w-[6px] h-[6px] -translate-x-1/2 rotate-45 bg-[var(--amber)] pointer-events-none"
                          style={{ left: (f - (layer.inFrame ?? 0)) * ppf }}
                        />
                      ))}
                      {isSelected && !layer.locked && (
                        <>
                          <div
                            data-trim="in"
                            data-layer-id={layer.id}
                            aria-label="Trim layer start"
                            className="absolute -left-[1px] top-0 bottom-0 w-[10px] bg-[var(--accent)] cursor-ew-resize flex items-center justify-center"
                          >
                            <div className="w-px h-3 bg-[var(--on-accent)]" />
                          </div>
                          <div
                            data-trim="out"
                            data-layer-id={layer.id}
                            aria-label="Trim layer end"
                            className="absolute -right-[1px] top-0 bottom-0 w-[10px] bg-[var(--accent)] cursor-ew-resize flex items-center justify-center"
                          >
                            <div className="w-px h-3 bg-[var(--on-accent)]" />
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {isSelected &&
                    propertyRows.map((row) => (
                      <div
                        key={row.key}
                        className="relative border-b border-[var(--border)] bg-[var(--bg-panel)]/60"
                        style={{ height: PROP_ROW_H }}
                      >
                        <span className="absolute left-2 top-1/2 -translate-y-1/2 z-[5] px-1 text-[9px] font-semibold uppercase tracking-[0.1em] text-[var(--text-muted)] bg-[var(--bg-app)]/80 pointer-events-none">
                          {row.label}
                          {!row.effectId && selectedLayer?.loopModes?.[row.property as AnimatableProperty] && (
                            <span className="ml-1 text-[var(--mint)]">
                              ↻ {selectedLayer.loopModes[row.property as AnimatableProperty]}
                            </span>
                          )}
                        </span>
                        <div className="absolute inset-y-0" style={{ left: offsetX, width: contentW }}>
                          {row.keyframes.length > 1 && (
                            <div
                              className="absolute top-1/2 h-px bg-[var(--amber)]/40"
                              style={{
                                left: row.keyframes[0].frame * ppf,
                                width:
                                  (row.keyframes[row.keyframes.length - 1].frame - row.keyframes[0].frame) * ppf,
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
                                aria-label={`${row.label} keyframe at frame ${kf.frame}`}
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

        {/* Out-of-range shading (before frame 0 / after last frame) */}
        <div
          className="pointer-events-none absolute top-0 bottom-0 left-0 bg-[var(--bg-app)]/70"
          style={{ width: Math.max(0, offsetX) }}
        />
        <div
          className="pointer-events-none absolute top-0 bottom-0 right-0 bg-[var(--bg-app)]/70"
          style={{ width: Math.max(0, viewW - (offsetX + contentW)) }}
        />

        {/* Fixed center playhead */}
        <div className="pointer-events-none absolute top-0 bottom-0 z-20" style={{ left: center }}>
          <div className="absolute top-0 bottom-0 -translate-x-1/2 w-[2px] bg-[var(--accent)]" />
          <div className="absolute top-0 -translate-x-1/2 px-1 h-[16px] flex items-center bg-[var(--accent)] font-mono tabular-nums text-[9px] font-semibold text-[var(--on-accent)]">
            {Math.round(displayFrame)}
          </div>
        </div>
      </div>

      {/* Selected keyframe action strip */}
      {(selectedKfInfo || copiedKeyframe) && (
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
                <span className="text-[11px] font-semibold">Easing</span>
              </button>
              {!selectedKfInfo.row.effectId && (
                <button
                  type="button"
                  onClick={copySelectedKf}
                  aria-label="Copy keyframe"
                  className={`${headerBtn} ${idleBtn}`}
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={deleteSelectedKf}
                aria-label="Delete keyframe"
                className={`${headerBtn} bg-[var(--bg-panel)] border-[var(--border)] text-[var(--rose)]`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          {copiedKeyframe && selectedLayer && (
            <button
              type="button"
              onClick={pasteKf}
              className={`${headerBtn} px-2 ${idleBtn}`}
              aria-label="Paste keyframe at playhead"
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span className="text-[11px] font-semibold">Paste @ F{currentFrame}</span>
            </button>
          )}
          {evaluatedSelected && (
            <span className="ml-auto font-mono tabular-nums text-[10px] text-[var(--text-muted)] shrink-0 pr-1">
              X {Math.round(evaluatedSelected.transform.x)} · Y {Math.round(evaluatedSelected.transform.y)}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
