import React, { useMemo, useRef } from 'react';
import {
  ChevronDown,
  ChevronUp,
  CircleDot,
  ClipboardPaste,
  Copy,
  Diamond,
  Eye,
  Pause,
  Play,
  Repeat,
  SkipBack,
  StepBack,
  StepForward,
  Trash2,
  Waves,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { AnimatableProperty, Keyframe } from '../types/qamar';
import { useProjectStore } from '../store/useProjectStore';
import { useTimelineStore } from '../store/useTimelineStore';
import {
  ANIMATABLE_PROPERTIES,
  DEFAULT_EASING_CURVE,
  evaluateLayerAtFrame,
  sortKeyframes,
} from '../engine/animationEvaluator';

const PROPERTY_META: Record<AnimatableProperty, { short: string; label: string }> = {
  x: { short: 'Pos X', label: 'Position X' },
  y: { short: 'Pos Y', label: 'Position Y' },
  scaleX: { short: 'Scale X', label: 'Scale X' },
  scaleY: { short: 'Scale Y', label: 'Scale Y' },
  rotation: { short: 'Rot °', label: 'Rotation' },
  opacity: { short: 'Opacity', label: 'Opacity' },
  anchorX: { short: 'Pivot X', label: 'Pivot X' },
  anchorY: { short: 'Pivot Y', label: 'Pivot Y' },
};

function formatTimecode(frame: number, fps: number): string {
  const safeFps = Math.max(1, fps);
  const totalSeconds = Math.floor(frame / safeFps);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  const remFrames = frame % safeFps;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}:${String(
    remFrames
  ).padStart(2, '0')}`;
}

export const TimelineBar: React.FC = () => {
  const activeProject = useProjectStore((s) => s.activeProject);
  const compositionStack = useProjectStore((s) => s.compositionStack);
  const selectedLayerId = useProjectStore((s) => s.selectedLayerId);
  const toggleKeyframeAtFrame = useProjectStore((s) => s.toggleKeyframeAtFrame);
  const setKeyframe = useProjectStore((s) => s.setKeyframe);
  const deleteKeyframe = useProjectStore((s) => s.deleteKeyframe);
  const moveKeyframeFrame = useProjectStore((s) => s.moveKeyframeFrame);
  const pushHistorySnapshot = useProjectStore((s) => s.pushHistorySnapshot);
  const setNotice = useProjectStore((s) => s.setNotice);

  const currentFrame = useTimelineStore((s) => s.currentFrame);
  const isPlaying = useTimelineStore((s) => s.isPlaying);
  const loop = useTimelineStore((s) => s.loop);
  const onionSkinEnabled = useTimelineStore((s) => s.onionSkinEnabled);
  const autoKeyframe = useTimelineStore((s) => s.autoKeyframe);
  const timelineZoom = useTimelineStore((s) => s.timelineZoom);
  const timelineExpanded = useTimelineStore((s) => s.timelineExpanded);
  const selectedKeyframe = useTimelineStore((s) => s.selectedKeyframe);
  const copiedKeyframe = useTimelineStore((s) => s.copiedKeyframe);

  const setCurrentFrame = useTimelineStore((s) => s.setCurrentFrame);
  const stepFrame = useTimelineStore((s) => s.stepFrame);
  const togglePlay = useTimelineStore((s) => s.togglePlay);
  const toggleLoop = useTimelineStore((s) => s.toggleLoop);
  const toggleOnionSkin = useTimelineStore((s) => s.toggleOnionSkin);
  const toggleAutoKeyframe = useTimelineStore((s) => s.toggleAutoKeyframe);
  const setTimelineZoom = useTimelineStore((s) => s.setTimelineZoom);
  const setTimelineExpanded = useTimelineStore((s) => s.setTimelineExpanded);
  const setSelectedKeyframe = useTimelineStore((s) => s.setSelectedKeyframe);
  const setCopiedKeyframe = useTimelineStore((s) => s.setCopiedKeyframe);
  const openGraphEditor = useTimelineStore((s) => s.openGraphEditor);

  const tracksInnerRef = useRef<HTMLDivElement | null>(null);
  const leftTracksScrollRef = useRef<HTMLDivElement | null>(null);
  const rightTracksScrollRef = useRef<HTMLDivElement | null>(null);
  const scrubbingRef = useRef(false);
  const draggingKfRef = useRef<{
    layerId: string;
    property: AnimatableProperty;
    keyframeId: string;
    startX: number;
    moved: boolean;
  } | null>(null);
  const pinchPointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartDistRef = useRef(0);
  const pinchStartZoomRef = useRef(1);

  const fps = activeProject?.fps ?? 30;
  const durationFrames = activeProject?.durationFrames ?? 120;

  const activeCompId = activeProject
    ? compositionStack[compositionStack.length - 1] ?? activeProject.rootCompositionId
    : null;
  const comp = activeProject && activeCompId ? activeProject.compositions[activeCompId] : null;
  const selectedLayer = comp?.layers.find((l) => l.id === selectedLayerId) ?? null;

  // Sort property rows so tracks with keyframes appear at the top for quick visibility
  const orderedProps = useMemo(() => {
    if (!selectedLayer) return ANIMATABLE_PROPERTIES;
    const withKeys: AnimatableProperty[] = [];
    const withoutKeys: AnimatableProperty[] = [];
    for (const prop of ANIMATABLE_PROPERTIES) {
      if ((selectedLayer.keyframes?.[prop]?.length ?? 0) > 0) {
        withKeys.push(prop);
      } else {
        withoutKeys.push(prop);
      }
    }
    return [...withKeys, ...withoutKeys];
  }, [selectedLayer]);

  if (!activeProject) return null;

  const clientXToFrame = (clientX: number): number => {
    const el = tracksInnerRef.current;
    if (!el) return currentFrame;
    const rect = el.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return Math.round(pct * (durationFrames - 1));
  };

  const progressPct =
    durationFrames > 1 ? (currentFrame / (durationFrames - 1)) * 100 : 0;

  // Find currently selected keyframe object if valid
  const activeSelectedKfObj: {
    property: AnimatableProperty;
    kf: Keyframe;
  } | null = (() => {
    if (!selectedLayer || !selectedKeyframe || selectedKeyframe.layerId !== selectedLayer.id) {
      return null;
    }
    const track = selectedLayer.keyframes?.[selectedKeyframe.property] ?? [];
    const kf = track.find((k) => k.id === selectedKeyframe.keyframeId);
    if (!kf) return null;
    return { property: selectedKeyframe.property, kf };
  })();

  const handleOpenGraph = () => {
    if (!selectedLayer) return;
    if (activeSelectedKfObj && selectedKeyframe) {
      openGraphEditor(selectedKeyframe);
      return;
    }
    // Automatically pick the first animated track on the selected layer
    for (const prop of orderedProps) {
      const track = sortKeyframes(selectedLayer.keyframes?.[prop] ?? []);
      if (track.length >= 1) {
        const target =
          [...track].reverse().find((k) => k.frame <= currentFrame) ?? track[0];
        openGraphEditor({
          layerId: selectedLayer.id,
          property: prop,
          keyframeId: target.id,
        });
        return;
      }
    }
    setNotice('Add at least one keyframe to this layer to open the Graph Editor.');
  };

  const handleCopyKeyframe = () => {
    if (!activeSelectedKfObj) return;
    setCopiedKeyframe({
      property: activeSelectedKfObj.property,
      value: activeSelectedKfObj.kf.value,
      easing: structuredClone(activeSelectedKfObj.kf.easing ?? DEFAULT_EASING_CURVE),
    });
    setNotice(
      `Copied ${PROPERTY_META[activeSelectedKfObj.property].short} keyframe (F ${activeSelectedKfObj.kf.frame}).`
    );
  };

  const handlePasteKeyframe = () => {
    if (!selectedLayer || !copiedKeyframe) return;
    setKeyframe(
      selectedLayer.id,
      copiedKeyframe.property,
      currentFrame,
      copiedKeyframe.value,
      copiedKeyframe.easing,
      true
    );
    setNotice(
      `Pasted ${PROPERTY_META[copiedKeyframe.property].short} keyframe at frame ${currentFrame}.`
    );
  };

  const handleQuickAddKeyframe = () => {
    if (!selectedLayer) return;
    const prop: AnimatableProperty = activeSelectedKfObj?.property ?? orderedProps[0] ?? 'y';
    const evalLayer = evaluateLayerAtFrame(selectedLayer, currentFrame, fps);
    const val = prop === 'opacity' ? evalLayer.opacity : evalLayer.transform[prop];
    setKeyframe(selectedLayer.id, prop, currentFrame, val, DEFAULT_EASING_CURVE, true);
  };

  // Pinch-to-zoom handler on the multi-track area
  const handleTrackContainerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    pinchPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinchPointersRef.current.size === 2) {
      const pts = Array.from(pinchPointersRef.current.values());
      pinchStartDistRef.current = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchStartZoomRef.current = timelineZoom;
    }
  };

  const handleTrackContainerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pinchPointersRef.current.has(e.pointerId)) {
      pinchPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (pinchPointersRef.current.size === 2 && pinchStartDistRef.current > 10) {
      const pts = Array.from(pinchPointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      setTimelineZoom(pinchStartZoomRef.current * (dist / pinchStartDistRef.current));
    }
  };

  const handleTrackContainerPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pinchPointersRef.current.delete(e.pointerId);
  };

  const rulerTickCount = Math.min(24, Math.max(8, Math.round(12 * timelineZoom)));

  return (
    <footer
      className="bg-[#131A2A] border-t border-[#2A3654] shrink-0 select-none flex flex-col"
      aria-label="Animation timeline"
      data-testid="timeline-bar"
    >
      {/* Top Transport & Keyframe Controls Row */}
      <div className="flex items-center justify-between gap-2 px-2.5 sm:px-4 py-1.5 border-b border-[#2A3654]/80 overflow-x-auto">
        {/* Playback & Onion Skin Controls */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setCurrentFrame(0, durationFrames)}
            aria-label="Go to start frame"
            title="Start (Frame 0)"
            className="min-h-[34px] min-w-[32px] flex items-center justify-center rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1C253B]"
          >
            <SkipBack className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => stepFrame(-1, durationFrames)}
            aria-label="Previous frame"
            title="Previous frame"
            className="min-h-[34px] min-w-[32px] flex items-center justify-center rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1C253B]"
          >
            <StepBack className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={togglePlay}
            aria-label={isPlaying ? 'Pause playback' : 'Play preview'}
            title="Play / Pause (Space)"
            className="min-h-[34px] min-w-[38px] flex items-center justify-center rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-[#F8FAFC] qamar-active-glow transition-all active:scale-95"
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => stepFrame(1, durationFrames)}
            aria-label="Next frame"
            title="Next frame"
            className="min-h-[34px] min-w-[32px] flex items-center justify-center rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1C253B]"
          >
            <StepForward className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={toggleLoop}
            aria-label={loop ? 'Disable loop playback' : 'Enable loop playback'}
            aria-pressed={loop}
            title="Loop playback"
            className={`min-h-[34px] min-w-[32px] flex items-center justify-center rounded-lg border transition-colors ${
              loop
                ? 'bg-[#8B5CF6]/20 border-[#8B5CF6]/60 text-[#C4B5FD]'
                : 'border-transparent text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1C253B]'
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-5 bg-[#2A3654] mx-0.5 hidden sm:block" />

          {/* Onion Skinning Toggle */}
          <button
            type="button"
            onClick={toggleOnionSkin}
            aria-label={onionSkinEnabled ? 'Disable onion skinning' : 'Enable onion skinning'}
            aria-pressed={onionSkinEnabled}
            title="Onion Skinning (ghost prev/next frames)"
            className={`min-h-[34px] px-2 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              onionSkinEnabled
                ? 'bg-[#34D399]/18 border-[#34D399] text-[#34D399]'
                : 'bg-[#1C253B] border-[#2A3654] text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Onion Skin</span>
          </button>

          {/* Auto-Key Toggle */}
          <button
            type="button"
            onClick={toggleAutoKeyframe}
            aria-label={autoKeyframe ? 'Disable auto keyframe' : 'Enable auto keyframe'}
            aria-pressed={autoKeyframe}
            title="Auto-Key transforms at current frame"
            className={`min-h-[34px] px-2 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              autoKeyframe
                ? 'bg-[#FBBF24]/18 border-[#FBBF24] text-[#FBBF24]'
                : 'bg-[#1C253B] border-[#2A3654] text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            <CircleDot className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Auto-Key</span>
          </button>
        </div>

        {/* Center Timecode & Frame Readout */}
        <div className="flex items-center gap-1.5 sm:gap-2 px-2.5 py-1 rounded-lg bg-[#0B0F19] border border-[#2A3654] font-mono text-[11px] sm:text-xs text-[#F8FAFC] whitespace-nowrap shrink-0">
          <span data-testid="timeline-timecode" className="text-[#F8FAFC] font-medium">
            {formatTimecode(currentFrame, fps)}
          </span>
          <span className="text-[#2A3654]" aria-hidden="true">
            |
          </span>
          <span className="text-[#94A3B8]">
            F {String(currentFrame).padStart(3, '0')}/{durationFrames}
          </span>
          <span className="hidden sm:inline text-[#2A3654]" aria-hidden="true">
            |
          </span>
          <span className="hidden sm:inline text-[#94A3B8]">{fps} FPS</span>
        </div>

        {/* Right Keyframe Actions, Graph Editor, Timeline Zoom & Collapse */}
        <div className="flex items-center gap-1 shrink-0">
          {/* Open Wave/Bounce Graph Editor */}
          <button
            type="button"
            disabled={!selectedLayer}
            onClick={handleOpenGraph}
            aria-label="Open Easing and Wave Graph Editor"
            title="Easing & Wave/Bounce Graph Editor"
            className="min-h-[34px] px-2.5 rounded-lg bg-[#8B5CF6]/20 hover:bg-[#8B5CF6] border border-[#8B5CF6]/60 text-xs font-semibold text-[#F8FAFC] inline-flex items-center gap-1.5 transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            <Waves className="w-3.5 h-3.5 text-[#FBBF24]" />
            <span className="hidden sm:inline">Graph</span>
          </button>

          {/* Add Keyframe */}
          <button
            type="button"
            disabled={!selectedLayer}
            onClick={handleQuickAddKeyframe}
            aria-label="Add keyframe at current frame"
            title="Add keyframe at playhead"
            className="min-h-[34px] px-2 rounded-lg bg-[#1C253B] hover:border-[#FBBF24] border border-[#2A3654] text-xs font-medium text-[#FBBF24] inline-flex items-center gap-1 disabled:opacity-40 whitespace-nowrap"
          >
            <Diamond className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">+ Key</span>
          </button>

          {/* Copy / Paste / Delete selected keyframe */}
          {activeSelectedKfObj && (
            <>
              <button
                type="button"
                onClick={handleCopyKeyframe}
                aria-label="Copy selected keyframe"
                title="Copy keyframe"
                className="min-h-[34px] min-w-[32px] flex items-center justify-center rounded-lg bg-[#1C253B] border border-[#2A3654] text-[#F8FAFC] hover:border-[#8B5CF6]"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (selectedLayer && selectedKeyframe) {
                    deleteKeyframe(
                      selectedLayer.id,
                      selectedKeyframe.property,
                      selectedKeyframe.keyframeId
                    );
                  }
                }}
                aria-label="Delete selected keyframe"
                title="Delete selected keyframe"
                className="min-h-[34px] min-w-[32px] flex items-center justify-center rounded-lg bg-[#1C253B] border border-[#2A3654] text-[#FB7185] hover:border-[#FB7185]"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}

          {copiedKeyframe && (
            <button
              type="button"
              disabled={!selectedLayer}
              onClick={handlePasteKeyframe}
              aria-label="Paste keyframe at playhead"
              title={`Paste ${PROPERTY_META[copiedKeyframe.property].short} keyframe at F ${currentFrame}`}
              className="min-h-[34px] px-2 rounded-lg bg-[#FBBF24]/15 border border-[#FBBF24]/50 text-[#FBBF24] text-xs font-medium inline-flex items-center gap-1 disabled:opacity-40"
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Paste</span>
            </button>
          )}

          {/* Timeline Zoom - / + */}
          <div className="hidden sm:flex items-center gap-1 ml-0.5 bg-[#0B0F19] border border-[#2A3654] rounded-lg px-1 py-0.5">
            <button
              type="button"
              onClick={() => setTimelineZoom(timelineZoom - 0.5)}
              disabled={timelineZoom <= 1}
              aria-label="Zoom out timeline"
              className="h-7 w-7 flex items-center justify-center rounded-md text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1C253B] disabled:opacity-35"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono text-[10px] text-[#94A3B8] px-1.5 min-w-[36px] text-center">
              {timelineZoom.toFixed(1)}×
            </span>
            <button
              type="button"
              onClick={() => setTimelineZoom(timelineZoom + 0.5)}
              disabled={timelineZoom >= 6}
              aria-label="Zoom in timeline"
              className="h-7 w-7 flex items-center justify-center rounded-md text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1C253B] disabled:opacity-35"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Expand / Collapse Multi-Track Lanes */}
          <button
            type="button"
            onClick={() => setTimelineExpanded(!timelineExpanded)}
            aria-label={timelineExpanded ? 'Collapse keyframe tracks' : 'Expand keyframe tracks'}
            title={timelineExpanded ? 'Compact timeline' : 'Expand multi-track lanes'}
            className="min-h-[34px] min-w-[32px] flex items-center justify-center rounded-lg bg-[#1C253B] border border-[#2A3654] text-[#94A3B8] hover:text-[#F8FAFC]"
          >
            {timelineExpanded ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronUp className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>

      {/* Multi-Track Keyframe Body */}
      <div
        className="flex min-h-0"
        onPointerDown={handleTrackContainerPointerDown}
        onPointerMove={handleTrackContainerPointerMove}
        onPointerUp={handleTrackContainerPointerUp}
        onPointerCancel={handleTrackContainerPointerUp}
      >
        {/* Left Sticky Property Header Column */}
        <div className="w-28 sm:w-36 shrink-0 bg-[#131A2A] border-r border-[#2A3654] flex flex-col">
          {/* Ruler Header Cell */}
          <div className="h-7 px-2.5 flex items-center justify-between border-b border-[#2A3654] bg-[#1C253B]/55">
            <span className="text-[11px] font-semibold text-[#F8FAFC] truncate">
              {selectedLayer ? selectedLayer.name : 'No Layer'}
            </span>
          </div>

          {/* Property Track Labels */}
          {timelineExpanded && (
            <div
              ref={leftTracksScrollRef}
              onScroll={(e) => {
                if (rightTracksScrollRef.current) {
                  rightTracksScrollRef.current.scrollTop = e.currentTarget.scrollTop;
                }
              }}
              className="max-h-[112px] sm:max-h-[132px] overflow-y-auto divide-y divide-[#2A3654]/40"
            >
              {selectedLayer ? (
                orderedProps.map((prop) => {
                  const track = selectedLayer.keyframes?.[prop] ?? [];
                  const hasKeyHere = track.some((k) => k.frame === currentFrame);
                  const hasAny = track.length > 0;
                  return (
                    <div
                      key={prop}
                      className="h-7 px-2 flex items-center justify-between gap-1 bg-[#131A2A] hover:bg-[#1C253B]/60"
                    >
                      <span
                        className={`text-[11px] truncate ${
                          hasAny ? 'text-[#F8FAFC] font-medium' : 'text-[#94A3B8]'
                        }`}
                      >
                        {PROPERTY_META[prop].short}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          toggleKeyframeAtFrame(selectedLayer.id, prop, currentFrame)
                        }
                        aria-label={`${hasKeyHere ? 'Remove' : 'Add'} ${PROPERTY_META[prop].label} keyframe at frame ${currentFrame}`}
                        title={
                          hasKeyHere
                            ? `Remove ${PROPERTY_META[prop].label} keyframe`
                            : `Add ${PROPERTY_META[prop].label} keyframe`
                        }
                        className={`h-5 w-5 flex items-center justify-center rounded transition-colors ${
                          hasKeyHere
                            ? 'text-[#FBBF24]'
                            : hasAny
                            ? 'text-[#FBBF24]/55 hover:text-[#FBBF24]'
                            : 'text-[#94A3B8]/50 hover:text-[#FBBF24]'
                        }`}
                      >
                        <Diamond
                          className={`w-3 h-3 ${hasKeyHere ? 'fill-[#FBBF24]' : ''}`}
                        />
                      </button>
                    </div>
                  );
                })
              ) : (
                <div className="h-14 px-2.5 flex items-center text-[11px] text-[#94A3B8]">
                  Select a layer to animate tracks
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Scrollable Zoomed Ruler + Keyframe Lanes */}
        <div className="flex-1 min-w-0 overflow-x-auto bg-[#0B0F19]">
          <div
            ref={tracksInnerRef}
            style={{ width: `${timelineZoom * 100}%` }}
            className="relative min-w-full flex flex-col"
          >
            {/* Interactive Frame Ruler */}
            <div
              role="slider"
              tabIndex={0}
              aria-label="Timeline playhead scrubber"
              aria-valuemin={0}
              aria-valuemax={durationFrames - 1}
              aria-valuenow={currentFrame}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight') stepFrame(1, durationFrames);
                if (e.key === 'ArrowLeft') stepFrame(-1, durationFrames);
              }}
              onPointerDown={(e) => {
                if (pinchPointersRef.current.size >= 2) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                scrubbingRef.current = true;
                setCurrentFrame(clientXToFrame(e.clientX), durationFrames);
              }}
              onPointerMove={(e) => {
                if (scrubbingRef.current && pinchPointersRef.current.size < 2) {
                  setCurrentFrame(clientXToFrame(e.clientX), durationFrames);
                }
              }}
              onPointerUp={() => {
                scrubbingRef.current = false;
              }}
              className="relative h-7 border-b border-[#2A3654] bg-[#0B0F19] cursor-pointer touch-none"
            >
              {/* Frame Ticks */}
              <div className="absolute inset-0 flex justify-between px-2 pointer-events-none">
                {Array.from({ length: rulerTickCount + 1 }).map((_, idx) => (
                  <div key={idx} className="flex flex-col items-center">
                    <div className="w-px h-2 bg-[#2A3654]" />
                    <span className="font-mono text-[9px] text-[#94A3B8] leading-none mt-0.5">
                      {Math.round((idx / rulerTickCount) * (durationFrames - 1))}
                    </span>
                  </div>
                ))}
              </div>

              {/* Compact Summary Diamonds when collapsed */}
              {!timelineExpanded &&
                selectedLayer &&
                (() => {
                  const uniqueFrames = new Set<number>();
                  for (const track of Object.values(selectedLayer.keyframes ?? {})) {
                    for (const kf of track ?? []) uniqueFrames.add(kf.frame);
                  }
                  return Array.from(uniqueFrames).map((f) => {
                    const leftPct =
                      durationFrames > 1 ? (f / (durationFrames - 1)) * 100 : 0;
                    return (
                      <div
                        key={f}
                        style={{ left: `${leftPct}%` }}
                        className="pointer-events-none absolute bottom-1 -translate-x-1/2"
                      >
                        <div className="w-2 h-2 rotate-45 bg-[#FBBF24]" />
                      </div>
                    );
                  });
                })()}
            </div>

            {/* Multi-Track Keyframe Lanes */}
            {timelineExpanded && (
              <div
                ref={rightTracksScrollRef}
                onScroll={(e) => {
                  if (leftTracksScrollRef.current) {
                    leftTracksScrollRef.current.scrollTop = e.currentTarget.scrollTop;
                  }
                }}
                className="max-h-[112px] sm:max-h-[132px] overflow-y-auto divide-y divide-[#2A3654]/35"
              >
                {selectedLayer ? (
                  orderedProps.map((prop) => {
                    const sorted = sortKeyframes(selectedLayer.keyframes?.[prop] ?? []);

                    return (
                      <div
                        key={prop}
                        className="relative h-7 bg-[#0B0F19]/85 hover:bg-[#131A2A]/50 transition-colors"
                      >
                        {/* Clickable Easing Spans between adjacent keyframes */}
                        {sorted.map((kf, i) => {
                          const next = sorted[i + 1];
                          if (!next) return null;
                          const leftPct =
                            durationFrames > 1 ? (kf.frame / (durationFrames - 1)) * 100 : 0;
                          const rightPct =
                            durationFrames > 1 ? (next.frame / (durationFrames - 1)) * 100 : 0;
                          const widthPct = Math.max(0.5, rightPct - leftPct);
                          const isWave =
                            kf.easing &&
                            kf.easing.kind !== 'linear' &&
                            kf.easing.kind !== 'cubicBezier';
                          const isSelectedSpan =
                            selectedKeyframe?.layerId === selectedLayer.id &&
                            selectedKeyframe?.property === prop &&
                            selectedKeyframe?.keyframeId === kf.id;

                          return (
                            <button
                              key={`span-${kf.id}`}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openGraphEditor({
                                  layerId: selectedLayer.id,
                                  property: prop,
                                  keyframeId: kf.id,
                                });
                              }}
                              title={`Edit ${kf.easing?.kind ?? 'easing'} curve (F ${kf.frame} → F ${next.frame})`}
                              aria-label={`Edit easing curve for ${PROPERTY_META[prop].label} between frame ${kf.frame} and ${next.frame}`}
                              style={{
                                left: `${leftPct}%`,
                                width: `${widthPct}%`,
                              }}
                              className={`absolute top-1/2 -translate-y-1/2 h-2 rounded-full transition-colors ${
                                isSelectedSpan
                                  ? 'bg-[#8B5CF6]/70 ring-1 ring-[#F8FAFC]/50'
                                  : isWave
                                  ? 'bg-[#FBBF24]/30 hover:bg-[#FBBF24]/55'
                                  : 'bg-[#8B5CF6]/30 hover:bg-[#8B5CF6]/55'
                              }`}
                            />
                          );
                        })}

                        {/* Draggable Starlight Amber (#FBBF24) Diamond Keyframe Markers */}
                        {sorted.map((kf) => {
                          const leftPct =
                            durationFrames > 1 ? (kf.frame / (durationFrames - 1)) * 100 : 0;
                          const isSelected =
                            selectedKeyframe?.layerId === selectedLayer.id &&
                            selectedKeyframe?.property === prop &&
                            selectedKeyframe?.keyframeId === kf.id;

                          return (
                            <button
                              key={kf.id}
                              type="button"
                              aria-label={`${PROPERTY_META[prop].label} keyframe at frame ${kf.frame}`}
                              title={`${PROPERTY_META[prop].label}: ${kf.value} @ F ${kf.frame} (Drag to retime · Double-click for Graph)`}
                              style={{ left: `${leftPct}%` }}
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                e.currentTarget.setPointerCapture(e.pointerId);
                                setSelectedKeyframe({
                                  layerId: selectedLayer.id,
                                  property: prop,
                                  keyframeId: kf.id,
                                });
                                setCurrentFrame(kf.frame, durationFrames);
                                draggingKfRef.current = {
                                  layerId: selectedLayer.id,
                                  property: prop,
                                  keyframeId: kf.id,
                                  startX: e.clientX,
                                  moved: false,
                                };
                              }}
                              onPointerMove={(e) => {
                                const drag = draggingKfRef.current;
                                if (!drag || drag.keyframeId !== kf.id) return;
                                if (!drag.moved && Math.abs(e.clientX - drag.startX) > 4) {
                                  drag.moved = true;
                                  pushHistorySnapshot('Retime Keyframe');
                                }
                                if (drag.moved) {
                                  const nextF = clientXToFrame(e.clientX);
                                  moveKeyframeFrame(
                                    drag.layerId,
                                    drag.property,
                                    drag.keyframeId,
                                    nextF,
                                    false
                                  );
                                  setCurrentFrame(nextF, durationFrames);
                                }
                              }}
                              onPointerUp={() => {
                                draggingKfRef.current = null;
                              }}
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                openGraphEditor({
                                  layerId: selectedLayer.id,
                                  property: prop,
                                  keyframeId: kf.id,
                                });
                              }}
                              className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center cursor-ew-resize touch-none z-10 group"
                            >
                              <span
                                className={`block w-2.5 h-2.5 rotate-45 transition-transform ${
                                  isSelected
                                    ? 'bg-[#FBBF24] ring-2 ring-[#F8FAFC] scale-125'
                                    : 'bg-[#FBBF24] border border-[#0B0F19] group-hover:scale-115'
                                }`}
                              />
                            </button>
                          );
                        })}
                      </div>
                    );
                  })
                ) : (
                  <div className="h-14" />
                )}
              </div>
            )}

            {/* Full-Height Vibrant Electric Purple (#8B5CF6) Playhead Needle */}
            <div
              style={{ left: `${progressPct}%` }}
              className="pointer-events-none absolute top-0 bottom-0 -translate-x-1/2 flex flex-col items-center z-20"
            >
              <div className="w-3 h-2.5 rounded-b-sm bg-[#8B5CF6] shadow-md shadow-[#8B5CF6]/50" />
              <div className="w-0.5 flex-1 bg-[#8B5CF6]" />
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
};
