import React, { useMemo, useRef } from 'react';
import {
  ChevronDown,
  ChevronUp,
  CircleDot,
  ClipboardPaste,
  Copy,
  Diamond,
  Eye,
  Magnet,
  Music,
  Pause,
  Play,
  Repeat,
  SkipBack,
  Sparkles,
  StepBack,
  StepForward,
  Trash2,
  Volume2,
  VolumeX,
  Waves,
  X,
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
import { SHADER_EFFECT_CATALOG } from '../engine/shaderFilters';
import { decodeLocalAudioFile } from '../engine/audioEngine';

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

interface ShaderTrackRow {
  rowKey: string;
  effectId: string;
  paramKey: string;
  shortLabel: string;
  fullLabel: string;
  keyframes: Keyframe[];
}

export const TimelineBar: React.FC = () => {
  const activeProject = useProjectStore((s) => s.activeProject);
  const compositionStack = useProjectStore((s) => s.compositionStack);
  const selectedLayerId = useProjectStore((s) => s.selectedLayerId);
  const toggleKeyframeAtFrame = useProjectStore((s) => s.toggleKeyframeAtFrame);
  const setKeyframe = useProjectStore((s) => s.setKeyframe);
  const deleteKeyframe = useProjectStore((s) => s.deleteKeyframe);
  const moveKeyframeFrame = useProjectStore((s) => s.moveKeyframeFrame);
  const toggleShaderEffectKeyframe = useProjectStore((s) => s.toggleShaderEffectKeyframe);
  const deleteShaderEffectKeyframe = useProjectStore((s) => s.deleteShaderEffectKeyframe);
  const moveShaderEffectKeyframe = useProjectStore((s) => s.moveShaderEffectKeyframe);
  const setAudioTrack = useProjectStore((s) => s.setAudioTrack);
  const updateAudioTrack = useProjectStore((s) => s.updateAudioTrack);
  const toggleBeatMarkerAtFrame = useProjectStore((s) => s.toggleBeatMarkerAtFrame);
  const pushHistorySnapshot = useProjectStore((s) => s.pushHistorySnapshot);
  const setNotice = useProjectStore((s) => s.setNotice);

  const currentFrame = useTimelineStore((s) => s.currentFrame);
  const isPlaying = useTimelineStore((s) => s.isPlaying);
  const loop = useTimelineStore((s) => s.loop);
  const onionSkinEnabled = useTimelineStore((s) => s.onionSkinEnabled);
  const autoKeyframe = useTimelineStore((s) => s.autoKeyframe);
  const magneticSnap = useTimelineStore((s) => s.magneticSnap);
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
  const toggleMagneticSnap = useTimelineStore((s) => s.toggleMagneticSnap);
  const setTimelineZoom = useTimelineStore((s) => s.setTimelineZoom);
  const setTimelineExpanded = useTimelineStore((s) => s.setTimelineExpanded);
  const setSelectedKeyframe = useTimelineStore((s) => s.setSelectedKeyframe);
  const setCopiedKeyframe = useTimelineStore((s) => s.setCopiedKeyframe);
  const openGraphEditor = useTimelineStore((s) => s.openGraphEditor);

  const tracksInnerRef = useRef<HTMLDivElement | null>(null);
  const leftTracksScrollRef = useRef<HTMLDivElement | null>(null);
  const rightTracksScrollRef = useRef<HTMLDivElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const scrubbingRef = useRef(false);
  const draggingKfRef = useRef<{
    layerId: string;
    property: string;
    effectId?: string;
    keyframeId: string;
    startX: number;
    moved: boolean;
  } | null>(null);
  const pinchPointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartDistRef = useRef(0);
  const pinchStartZoomRef = useRef(1);

  const fps = activeProject?.fps ?? 30;
  const durationFrames = activeProject?.durationFrames ?? 120;
  const beatMarkers = activeProject?.beatMarkers ?? [];
  const audioTrack = activeProject?.audioTrack ?? null;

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

  // Keyframed WebGL Shader Effect tracks for the selected layer
  const shaderTrackRows = useMemo<ShaderTrackRow[]>(() => {
    if (!selectedLayer?.effects) return [];
    const rows: ShaderTrackRow[] = [];
    for (const fx of selectedLayer.effects) {
      if (!fx.keyframes) continue;
      const meta = SHADER_EFFECT_CATALOG[fx.type];
      for (const spec of meta.params) {
        const track = fx.keyframes[spec.key];
        if (!track || track.length === 0) continue;
        rows.push({
          rowKey: `${fx.id}:${spec.key}`,
          effectId: fx.id,
          paramKey: spec.key,
          shortLabel: `${meta.label.split(' ')[0]} · ${spec.label}`,
          fullLabel: `${meta.label} · ${spec.label}`,
          keyframes: sortKeyframes(track),
        });
      }
    }
    return rows;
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

  const hasBeatHere = beatMarkers.includes(currentFrame);

  // Find currently selected keyframe object (transform or shader effect)
  const activeSelectedKfObj: {
    property: string;
    effectId?: string;
    kf: Keyframe;
  } | null = (() => {
    if (!selectedLayer || !selectedKeyframe || selectedKeyframe.layerId !== selectedLayer.id) {
      return null;
    }
    if (selectedKeyframe.effectId) {
      const fx = selectedLayer.effects?.find((e) => e.id === selectedKeyframe.effectId);
      const track = fx?.keyframes?.[selectedKeyframe.property] ?? [];
      const kf = track.find((k) => k.id === selectedKeyframe.keyframeId);
      if (!kf) return null;
      return {
        property: selectedKeyframe.property,
        effectId: selectedKeyframe.effectId,
        kf,
      };
    }
    const track =
      selectedLayer.keyframes?.[selectedKeyframe.property as AnimatableProperty] ?? [];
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
    for (const row of shaderTrackRows) {
      if (row.keyframes.length >= 1) {
        const target =
          [...row.keyframes].reverse().find((k) => k.frame <= currentFrame) ??
          row.keyframes[0];
        openGraphEditor({
          layerId: selectedLayer.id,
          effectId: row.effectId,
          property: row.paramKey,
          keyframeId: target.id,
        });
        return;
      }
    }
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
    if (!activeSelectedKfObj || activeSelectedKfObj.effectId) return;
    const prop = activeSelectedKfObj.property as AnimatableProperty;
    setCopiedKeyframe({
      property: prop,
      value: activeSelectedKfObj.kf.value,
      easing: structuredClone(activeSelectedKfObj.kf.easing ?? DEFAULT_EASING_CURVE),
    });
    setNotice(
      `Copied ${PROPERTY_META[prop].short} keyframe (F ${activeSelectedKfObj.kf.frame}).`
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
    const prop: AnimatableProperty =
      activeSelectedKfObj && !activeSelectedKfObj.effectId
        ? (activeSelectedKfObj.property as AnimatableProperty)
        : orderedProps[0] ?? 'y';
    const evalLayer = evaluateLayerAtFrame(selectedLayer, currentFrame, fps);
    const val = prop === 'opacity' ? evalLayer.opacity : evalLayer.transform[prop];
    setKeyframe(selectedLayer.id, prop, currentFrame, val, DEFAULT_EASING_CURVE, true);
  };

  const handleAudioFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const decoded = await decodeLocalAudioFile(file);
      setAudioTrack(decoded);
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : 'Could not decode audio file. Try an .mp3, .wav, or .ogg file.'
      );
    }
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
  const projectDurationSec = durationFrames / Math.max(1, fps);
  const audioWidthPct = audioTrack
    ? Math.max(6, Math.min(100, (audioTrack.durationSec / Math.max(0.1, projectDurationSec)) * 100))
    : 100;

  return (
    <footer
      className="bg-[#0D121D] border-t border-[#222C40] shrink-0 select-none touch-none overscroll-none qamar-gesture-lock flex flex-col"
      aria-label="Animation timeline"
      data-testid="timeline-bar"
    >
      {/* Hidden local audio picker (.mp3 / .wav / .ogg) */}
      <input
        ref={audioInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.ogg"
        onChange={handleAudioFileSelected}
        data-testid="audio-file-input"
        className="hidden"
      />

      {/* Top Transport, Audio Beat-Sync & Keyframe Controls Row */}
      <div className="flex items-center justify-between gap-2 px-2.5 sm:px-4 py-1.5 bg-[#141C2B] border-b border-[#222C40] overflow-x-auto">
        {/* Playback, Onion Skin & Beat-Sync Controls */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setCurrentFrame(0, durationFrames)}
            aria-label="Go to start frame"
            title="Start (Frame 0)"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[2px] border border-[#222C40] bg-[#0D121D] text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#141C2B]"
          >
            <SkipBack className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => stepFrame(-1, durationFrames)}
            aria-label="Previous frame"
            title="Previous frame"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[2px] border border-[#222C40] bg-[#0D121D] text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#141C2B]"
          >
            <StepBack className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={togglePlay}
            aria-label={isPlaying ? 'Pause playback' : 'Play preview'}
            title="Play / Pause (Space)"
            className="min-h-[36px] min-w-[40px] flex items-center justify-center rounded-[2px] border border-[#A78BFA]/40 bg-[#8B5CF6] hover:bg-[#7C3AED] text-[#F8FAFC] qamar-active-glow transition-all active:scale-95"
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => stepFrame(1, durationFrames)}
            aria-label="Next frame"
            title="Next frame"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[2px] border border-[#222C40] bg-[#0D121D] text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#141C2B]"
          >
            <StepForward className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={toggleLoop}
            aria-label={loop ? 'Disable loop playback' : 'Enable loop playback'}
            aria-pressed={loop}
            title="Loop playback"
            className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[2px] border transition-colors ${
              loop
                ? 'bg-[#8B5CF6]/20 border-[#8B5CF6]/60 text-[#C4B5FD]'
                : 'bg-[#0D121D] border-[#222C40] text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#141C2B]'
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-5 bg-[#222C40] mx-0.5 hidden sm:block" />

          {/* Import Local Audio Track */}
          <button
            type="button"
            onClick={() => audioInputRef.current?.click()}
            aria-label="Import local audio file"
            title={audioTrack ? `Replace audio (${audioTrack.name})` : 'Import .mp3 / .wav / .ogg audio'}
            className={`min-h-[36px] px-2 rounded-[2px] border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              audioTrack
                ? 'bg-[#8B5CF6]/20 border-[#8B5CF6]/70 text-[#C4B5FD]'
                : 'bg-[#0D121D] border-[#222C40] text-[#94A3B8] hover:text-[#F8FAFC] hover:border-[#8B5CF6]'
            }`}
          >
            <Music className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">{audioTrack ? 'Audio' : '+ Audio'}</span>
          </button>

          {/* Mark Beat (M) Button */}
          <button
            type="button"
            onClick={() => toggleBeatMarkerAtFrame(currentFrame)}
            aria-label="Mark beat at current frame"
            aria-pressed={hasBeatHere}
            title="Drop / remove Starlight Amber beat marker (M)"
            className={`min-h-[36px] px-2 rounded-[2px] border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              hasBeatHere
                ? 'bg-[#FBBF24]/25 border-[#FBBF24] text-[#FBBF24]'
                : 'bg-[#0D121D] border-[#222C40] text-[#FBBF24] hover:border-[#FBBF24]'
            }`}
          >
            <Diamond className={`w-3 h-3 ${hasBeatHere ? 'fill-[#FBBF24]' : ''}`} />
            <span className="hidden md:inline">Mark Beat</span>
            {beatMarkers.length > 0 && (
              <span className="font-mono text-[10px] px-1 rounded-[2px] bg-[#070A10]/60 text-[#FBBF24]">
                {beatMarkers.length}
              </span>
            )}
          </button>

          {/* Magnetic Snap to Beats Toggle */}
          <button
            type="button"
            onClick={toggleMagneticSnap}
            aria-label={magneticSnap ? 'Disable magnetic beat snap' : 'Enable magnetic beat snap'}
            aria-pressed={magneticSnap}
            title="Magnetic Snap keyframes to beat markers (±3 frames)"
            className={`min-h-[36px] min-w-[34px] px-2 rounded-[2px] border text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
              magneticSnap
                ? 'bg-[#34D399]/18 border-[#34D399] text-[#34D399]'
                : 'bg-[#0D121D] border-[#222C40] text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            <Magnet className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Snap</span>
          </button>

          {/* Onion Skinning Toggle */}
          <button
            type="button"
            onClick={toggleOnionSkin}
            aria-label={onionSkinEnabled ? 'Disable onion skinning' : 'Enable onion skinning'}
            aria-pressed={onionSkinEnabled}
            title="Onion Skinning (ghost prev/next frames)"
            className={`min-h-[36px] px-2 rounded-[2px] border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              onionSkinEnabled
                ? 'bg-[#34D399]/18 border-[#34D399] text-[#34D399]'
                : 'bg-[#0D121D] border-[#222C40] text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Onion</span>
          </button>

          {/* Auto-Key Toggle */}
          <button
            type="button"
            onClick={toggleAutoKeyframe}
            aria-label={autoKeyframe ? 'Disable auto keyframe' : 'Enable auto keyframe'}
            aria-pressed={autoKeyframe}
            title="Auto-Key transforms & shaders at current frame"
            className={`min-h-[36px] px-2 rounded-[2px] border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              autoKeyframe
                ? 'bg-[#FBBF24]/18 border-[#FBBF24] text-[#FBBF24]'
                : 'bg-[#0D121D] border-[#222C40] text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            <CircleDot className="w-3.5 h-3.5" />
            <span className="hidden 2xl:inline">Auto-Key</span>
          </button>
        </div>

        {/* Center Playhead Timecode & Dedicated + KEYFRAME Thumb Button */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center gap-1.5 sm:gap-2 px-2.5 min-h-[36px] rounded-[2px] bg-[#070A10] border border-[#222C40] font-mono text-[11px] sm:text-xs text-[#F8FAFC] whitespace-nowrap shrink-0">
            <span data-testid="timeline-timecode" className="text-[#F8FAFC] font-medium">
              {formatTimecode(currentFrame, fps)}
            </span>
            <span className="text-[#222C40]" aria-hidden="true">
              |
            </span>
            <span className="text-[#94A3B8]">
              F {String(currentFrame).padStart(3, '0')}/{durationFrames}
            </span>
            <span className="hidden sm:inline text-[#222C40]" aria-hidden="true">
              |
            </span>
            <span className="hidden sm:inline text-[#94A3B8]">{fps} FPS</span>
          </div>

          {/* Dedicated + KEYFRAME Thumb Button beside the Playhead */}
          <button
            type="button"
            disabled={!selectedLayer}
            onClick={handleQuickAddKeyframe}
            data-testid="add-keyframe-thumb-btn"
            aria-label="Add keyframe at current frame"
            title="Add keyframe at playhead"
            className="min-h-[38px] px-2.5 sm:px-3 rounded-[2px] bg-[#FBBF24]/20 hover:bg-[#FBBF24]/30 active:bg-[#FBBF24]/40 border border-[#FBBF24] font-mono text-[11px] sm:text-xs font-bold tracking-wide text-[#FBBF24] inline-flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap transition-colors shrink-0"
          >
            <Diamond className="w-3.5 h-3.5 fill-[#FBBF24]" />
            <span>+ KEYFRAME</span>
          </button>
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
            className="min-h-[36px] px-2.5 rounded-[2px] bg-[#8B5CF6]/20 hover:bg-[#8B5CF6] border border-[#8B5CF6]/60 text-xs font-semibold text-[#F8FAFC] inline-flex items-center gap-1.5 transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            <Waves className="w-3.5 h-3.5 text-[#FBBF24]" />
            <span className="hidden sm:inline">Graph</span>
          </button>

          {/* Copy / Paste / Delete selected keyframe */}
          {activeSelectedKfObj && (
            <>
              {!activeSelectedKfObj.effectId && (
                <button
                  type="button"
                  onClick={handleCopyKeyframe}
                  aria-label="Copy selected keyframe"
                  title="Copy keyframe"
                  className="min-h-[34px] min-w-[32px] flex items-center justify-center rounded-[2px] bg-[#0D121D] border border-[#222C40] text-[#F8FAFC] hover:border-[#8B5CF6]"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (selectedLayer && selectedKeyframe) {
                    if (selectedKeyframe.effectId) {
                      deleteShaderEffectKeyframe(
                        selectedLayer.id,
                        selectedKeyframe.effectId,
                        selectedKeyframe.property,
                        selectedKeyframe.keyframeId
                      );
                    } else {
                      deleteKeyframe(
                        selectedLayer.id,
                        selectedKeyframe.property as AnimatableProperty,
                        selectedKeyframe.keyframeId
                      );
                    }
                  }
                }}
                aria-label="Delete selected keyframe"
                title="Delete selected keyframe"
                className="min-h-[34px] min-w-[32px] flex items-center justify-center rounded-[2px] bg-[#0D121D] border border-[#222C40] text-[#FB7185] hover:border-[#FB7185]"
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
              className="min-h-[34px] px-2 rounded-[2px] bg-[#FBBF24]/15 border border-[#FBBF24]/50 text-[#FBBF24] text-xs font-medium inline-flex items-center gap-1 disabled:opacity-40"
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Paste</span>
            </button>
          )}

          {/* Timeline Zoom - / + */}
          <div className="hidden sm:flex items-center gap-1 ml-0.5 bg-[#070A10] border border-[#222C40] rounded-[2px] px-1 py-0.5">
            <button
              type="button"
              onClick={() => setTimelineZoom(timelineZoom - 0.5)}
              disabled={timelineZoom <= 1}
              aria-label="Zoom out timeline"
              className="h-7 w-7 flex items-center justify-center rounded-[2px] text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#141C2B] disabled:opacity-35"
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
              className="h-7 w-7 flex items-center justify-center rounded-[2px] text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#141C2B] disabled:opacity-35"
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
            className="min-h-[34px] min-w-[32px] flex items-center justify-center rounded-[2px] bg-[#0D121D] border border-[#222C40] text-[#94A3B8] hover:text-[#F8FAFC]"
          >
            {timelineExpanded ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronUp className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>

      {/* Multi-Track Keyframe + Audio Waveform Body */}
      <div
        className="flex min-h-0"
        onPointerDown={handleTrackContainerPointerDown}
        onPointerMove={handleTrackContainerPointerMove}
        onPointerUp={handleTrackContainerPointerUp}
        onPointerCancel={handleTrackContainerPointerUp}
      >
        {/* Left Sticky Property & Audio Header Column */}
        <div className="w-32 sm:w-40 shrink-0 bg-[#0D121D] border-r border-[#222C40] flex flex-col">
          {/* Ruler Header Cell */}
          <div className="h-7 px-2.5 flex items-center justify-between border-b border-[#222C40] bg-[#141C2B]">
            <span className="text-[11px] font-semibold text-[#F8FAFC] truncate">
              {selectedLayer ? selectedLayer.name : 'No Layer'}
            </span>
          </div>

          {/* Audio Track Header Cell (when local audio is loaded) */}
          {audioTrack && (
            <div
              className="h-9 px-2 flex items-center justify-between gap-1 border-b border-[#222C40] bg-[#141C2B]/65"
              data-testid="audio-track-header"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <Music className="w-3 h-3 text-[#8B5CF6] shrink-0" />
                <span
                  className="text-[11px] font-medium text-[#F8FAFC] truncate"
                  title={`${audioTrack.name} (${audioTrack.durationSec.toFixed(1)}s)`}
                >
                  {audioTrack.name}
                </span>
              </div>
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => updateAudioTrack({ muted: !audioTrack.muted })}
                  aria-label={audioTrack.muted ? 'Unmute audio' : 'Mute audio'}
                  className={`h-6 w-6 flex items-center justify-center rounded-[2px] transition-colors ${
                    audioTrack.muted
                      ? 'text-[#FB7185] bg-[#FB7185]/15'
                      : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  {audioTrack.muted ? (
                    <VolumeX className="w-3 h-3" />
                  ) : (
                    <Volume2 className="w-3 h-3" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setAudioTrack(null)}
                  aria-label="Remove audio track"
                  title="Remove audio track"
                  className="h-6 w-6 flex items-center justify-center rounded-[2px] text-[#94A3B8] hover:text-[#FB7185]"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          )}

          {/* Property + Keyframed Shader Track Labels */}
          {timelineExpanded && (
            <div
              ref={leftTracksScrollRef}
              onScroll={(e) => {
                if (rightTracksScrollRef.current) {
                  rightTracksScrollRef.current.scrollTop = e.currentTarget.scrollTop;
                }
              }}
              className="max-h-[112px] sm:max-h-[132px] overflow-y-auto divide-y divide-[#222C40]"
            >
              {selectedLayer ? (
                <>
                  {/* Animated Shader Parameter Rows */}
                  {shaderTrackRows.map((row) => {
                    const hasKeyHere = row.keyframes.some((k) => k.frame === currentFrame);
                    return (
                      <div
                        key={row.rowKey}
                        className="h-7 px-2 flex items-center justify-between gap-1 bg-[#0D121D] hover:bg-[#141C2B]"
                      >
                        <div className="flex items-center gap-1 min-w-0">
                          <Sparkles className="w-2.5 h-2.5 text-[#34D399] shrink-0" />
                          <span
                            className="text-[11px] font-medium text-[#34D399] truncate"
                            title={row.fullLabel}
                          >
                            {row.shortLabel}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            toggleShaderEffectKeyframe(
                              selectedLayer.id,
                              row.effectId,
                              row.paramKey,
                              currentFrame
                            )
                          }
                          aria-label={`${hasKeyHere ? 'Remove' : 'Add'} ${row.fullLabel} keyframe at frame ${currentFrame}`}
                          className={`h-5 w-5 flex items-center justify-center rounded-[2px] transition-colors shrink-0 ${
                            hasKeyHere
                              ? 'text-[#FBBF24]'
                              : 'text-[#FBBF24]/55 hover:text-[#FBBF24]'
                          }`}
                        >
                          <Diamond
                            className={`w-3 h-3 ${hasKeyHere ? 'fill-[#FBBF24]' : ''}`}
                          />
                        </button>
                      </div>
                    );
                  })}

                  {/* Transform Property Rows */}
                  {orderedProps.map((prop) => {
                    const track = selectedLayer.keyframes?.[prop] ?? [];
                    const hasKeyHere = track.some((k) => k.frame === currentFrame);
                    const hasAny = track.length > 0;
                    return (
                      <div
                        key={prop}
                        className="h-7 px-2 flex items-center justify-between gap-1 bg-[#0D121D] hover:bg-[#141C2B]"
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
                          className={`h-5 w-5 flex items-center justify-center rounded-[2px] transition-colors shrink-0 ${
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
                  })}
                </>
              ) : (
                <div className="h-14 px-2.5 flex items-center text-[11px] text-[#94A3B8]">
                  Select a layer to animate tracks
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Scrollable Zoomed Ruler, Audio Waveform & Keyframe Lanes */}
        <div className="flex-1 min-w-0 overflow-x-auto bg-[#070A10]">
          <div
            ref={tracksInnerRef}
            style={{ width: `${timelineZoom * 100}%` }}
            className="relative min-w-full flex flex-col"
          >
            {/* Beat-Sync Vertical Guide Lines across Audio & Keyframe Lanes */}
            {beatMarkers.length > 0 && (
              <div className="pointer-events-none absolute inset-0 z-0">
                {beatMarkers.map((bf) => {
                  const leftPct =
                    durationFrames > 1 ? (bf / (durationFrames - 1)) * 100 : 0;
                  return (
                    <div
                      key={`guide-${bf}`}
                      style={{ left: `${leftPct}%` }}
                      className="absolute top-7 bottom-0 w-px bg-[#FBBF24]/15"
                    />
                  );
                })}
              </div>
            )}

            {/* Interactive Frame Ruler with Starlight Amber Beat Marker Diamonds */}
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
              className="relative h-7 border-b border-[#222C40] bg-[#141C2B] cursor-pointer touch-none"
            >
              {/* Frame Ticks */}
              <div className="absolute inset-0 flex justify-between px-2 pointer-events-none">
                {Array.from({ length: rulerTickCount + 1 }).map((_, idx) => (
                  <div key={idx} className="flex flex-col items-center">
                    <div className="w-px h-2 bg-[#222C40]" />
                    <span className="font-mono text-[9px] text-[#94A3B8] leading-none mt-0.5">
                      {Math.round((idx / rulerTickCount) * (durationFrames - 1))}
                    </span>
                  </div>
                ))}
              </div>

              {/* Beat Marker Diamonds on Ruler (#FBBF24 Starlight Amber) */}
              {beatMarkers.map((bf) => {
                const leftPct =
                  durationFrames > 1 ? (bf / (durationFrames - 1)) * 100 : 0;
                return (
                  <button
                    key={`beat-${bf}`}
                    type="button"
                    data-testid={`beat-marker-${bf}`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (e.altKey) {
                        toggleBeatMarkerAtFrame(bf);
                      } else {
                        setCurrentFrame(bf, durationFrames);
                      }
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      toggleBeatMarkerAtFrame(bf);
                    }}
                    title={`Beat Marker @ F ${bf} (Click to jump · Double-click to remove)`}
                    aria-label={`Beat marker at frame ${bf}`}
                    style={{ left: `${leftPct}%` }}
                    className="absolute bottom-0.5 -translate-x-1/2 w-3.5 h-3.5 flex items-center justify-center z-10 group"
                  >
                    <span className="block w-2 h-2 rotate-45 bg-[#FBBF24] border border-[#070A10] group-hover:scale-125 transition-transform" />
                  </button>
                );
              })}
            </div>

            {/* Live Audio Waveform Lane */}
            {audioTrack && (
              <div
                data-testid="audio-waveform-lane"
                onPointerDown={(e) => {
                  if (pinchPointersRef.current.size >= 2) return;
                  setCurrentFrame(clientXToFrame(e.clientX), durationFrames);
                }}
                className="relative h-9 border-b border-[#222C40] bg-[#070A10] overflow-hidden cursor-pointer"
              >
                <div
                  style={{ width: `${audioWidthPct}%` }}
                  className={`h-full relative bg-[#8B5CF6]/12 border-r border-[#8B5CF6]/50 ${
                    audioTrack.muted ? 'opacity-35' : 'opacity-100'
                  }`}
                >
                  <svg
                    viewBox="0 0 1000 36"
                    preserveAspectRatio="none"
                    className="w-full h-full block"
                    aria-label={`Audio waveform for ${audioTrack.name}`}
                  >
                    <line
                      x1="0"
                      y1="18"
                      x2="1000"
                      y2="18"
                      stroke="#222C40"
                      strokeWidth="1"
                    />
                    {audioTrack.peaks.map((peak, idx) => {
                      const count = Math.max(1, audioTrack.peaks.length);
                      const x = (idx / count) * 1000;
                      const barW = Math.max(1.8, (1000 / count) * 0.72);
                      const halfH = Math.max(1.5, peak * 15);
                      return (
                        <rect
                          key={idx}
                          x={x}
                          y={18 - halfH}
                          width={barW}
                          height={halfH * 2}
                          rx="0.5"
                          fill={peak > 0.78 ? '#FBBF24' : '#8B5CF6'}
                          fillOpacity={peak > 0.78 ? '0.9' : '0.72'}
                        />
                      );
                    })}
                  </svg>
                </div>
              </div>
            )}

            {/* Multi-Track Shader + Transform Keyframe Lanes */}
            {timelineExpanded && (
              <div
                ref={rightTracksScrollRef}
                onScroll={(e) => {
                  if (leftTracksScrollRef.current) {
                    leftTracksScrollRef.current.scrollTop = e.currentTarget.scrollTop;
                  }
                }}
                className="max-h-[112px] sm:max-h-[132px] overflow-y-auto divide-y divide-[#222C40] relative z-[1]"
              >
                {selectedLayer ? (
                  <>
                    {/* Shader Parameter Keyframe Lanes */}
                    {shaderTrackRows.map((row) => (
                      <div
                        key={row.rowKey}
                        data-testid={`shader-track-${row.paramKey}`}
                        className="relative h-7 bg-[#070A10] hover:bg-[#0D121D] transition-colors"
                      >
                        {row.keyframes.map((kf, i) => {
                          const next = row.keyframes[i + 1];
                          if (!next) return null;
                          const leftPct =
                            durationFrames > 1 ? (kf.frame / (durationFrames - 1)) * 100 : 0;
                          const rightPct =
                            durationFrames > 1 ? (next.frame / (durationFrames - 1)) * 100 : 0;
                          const widthPct = Math.max(0.5, rightPct - leftPct);
                          const isSelectedSpan =
                            selectedKeyframe?.layerId === selectedLayer.id &&
                            selectedKeyframe?.effectId === row.effectId &&
                            selectedKeyframe?.property === row.paramKey &&
                            selectedKeyframe?.keyframeId === kf.id;

                          return (
                            <button
                              key={`span-${kf.id}`}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openGraphEditor({
                                  layerId: selectedLayer.id,
                                  effectId: row.effectId,
                                  property: row.paramKey,
                                  keyframeId: kf.id,
                                });
                              }}
                              title={`Edit ${row.fullLabel} curve (F ${kf.frame} → F ${next.frame})`}
                              style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                              className={`absolute top-1/2 -translate-y-1/2 h-2 rounded-[2px] transition-colors ${
                                isSelectedSpan
                                  ? 'bg-[#34D399]/75 ring-1 ring-[#F8FAFC]/50'
                                  : 'bg-[#34D399]/35 hover:bg-[#34D399]/60'
                              }`}
                            />
                          );
                        })}

                        {row.keyframes.map((kf) => {
                          const leftPct =
                            durationFrames > 1 ? (kf.frame / (durationFrames - 1)) * 100 : 0;
                          const isSelected =
                            selectedKeyframe?.layerId === selectedLayer.id &&
                            selectedKeyframe?.effectId === row.effectId &&
                            selectedKeyframe?.property === row.paramKey &&
                            selectedKeyframe?.keyframeId === kf.id;

                          return (
                            <button
                              key={kf.id}
                              type="button"
                              aria-label={`${row.fullLabel} keyframe at frame ${kf.frame}`}
                              title={`${row.fullLabel}: ${kf.value} @ F ${kf.frame} (Drag to retime · Double-click for Graph)`}
                              style={{ left: `${leftPct}%` }}
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                e.currentTarget.setPointerCapture(e.pointerId);
                                setSelectedKeyframe({
                                  layerId: selectedLayer.id,
                                  effectId: row.effectId,
                                  property: row.paramKey,
                                  keyframeId: kf.id,
                                });
                                setCurrentFrame(kf.frame, durationFrames);
                                draggingKfRef.current = {
                                  layerId: selectedLayer.id,
                                  effectId: row.effectId,
                                  property: row.paramKey,
                                  keyframeId: kf.id,
                                  startX: e.clientX,
                                  moved: false,
                                };
                              }}
                              onPointerMove={(e) => {
                                const drag = draggingKfRef.current;
                                if (!drag || drag.keyframeId !== kf.id || !drag.effectId) return;
                                if (!drag.moved && Math.abs(e.clientX - drag.startX) > 4) {
                                  drag.moved = true;
                                  pushHistorySnapshot('Retime Shader Keyframe');
                                }
                                if (drag.moved) {
                                  const nextF = clientXToFrame(e.clientX);
                                  moveShaderEffectKeyframe(
                                    drag.layerId,
                                    drag.effectId,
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
                                  effectId: row.effectId,
                                  property: row.paramKey,
                                  keyframeId: kf.id,
                                });
                              }}
                              className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 min-w-[26px] min-h-[26px] w-7 h-7 flex items-center justify-center cursor-ew-resize touch-none z-10 group"
                            >
                              <span className="w-[18px] h-[18px] flex items-center justify-center rounded-[2px]">
                                <span
                                  className={`block w-3 h-3 rotate-45 transition-transform ${
                                    isSelected
                                      ? 'bg-[#FBBF24] ring-2 ring-[#F8FAFC] scale-125'
                                      : 'bg-[#FBBF24] border border-[#070A10] group-hover:scale-115'
                                  }`}
                                />
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ))}

                    {/* Transform Property Keyframe Lanes */}
                    {orderedProps.map((prop) => {
                      const sorted = sortKeyframes(selectedLayer.keyframes?.[prop] ?? []);

                      return (
                        <div
                          key={prop}
                          className="relative h-7 bg-[#070A10] hover:bg-[#0D121D] transition-colors"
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
                              !selectedKeyframe?.effectId &&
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
                                className={`absolute top-1/2 -translate-y-1/2 h-2 rounded-[2px] transition-colors ${
                                  isSelectedSpan
                                    ? 'bg-[#8B5CF6]/70 ring-1 ring-[#F8FAFC]/50'
                                    : isWave
                                    ? 'bg-[#FBBF24]/30 hover:bg-[#FBBF24]/55'
                                    : 'bg-[#8B5CF6]/30 hover:bg-[#8B5CF6]/55'
                                }`}
                              />
                            );
                          })}

                          {/* Draggable Starlight Amber (#FBBF24) Diamond Keyframe Markers (18px hit target) */}
                          {sorted.map((kf) => {
                            const leftPct =
                              durationFrames > 1 ? (kf.frame / (durationFrames - 1)) * 100 : 0;
                            const isSelected =
                              selectedKeyframe?.layerId === selectedLayer.id &&
                              !selectedKeyframe?.effectId &&
                              selectedKeyframe?.property === prop &&
                              selectedKeyframe?.keyframeId === kf.id;

                            return (
                              <button
                                key={kf.id}
                                type="button"
                                data-testid="keyframe-hit-target"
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
                                  if (!drag || drag.keyframeId !== kf.id || drag.effectId) return;
                                  if (!drag.moved && Math.abs(e.clientX - drag.startX) > 4) {
                                    drag.moved = true;
                                    pushHistorySnapshot('Retime Keyframe');
                                  }
                                  if (drag.moved) {
                                    const nextF = clientXToFrame(e.clientX);
                                    moveKeyframeFrame(
                                      drag.layerId,
                                      drag.property as AnimatableProperty,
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
                                className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 min-w-[26px] min-h-[26px] w-7 h-7 flex items-center justify-center cursor-ew-resize touch-none z-10 group"
                              >
                                <span className="w-[18px] h-[18px] flex items-center justify-center rounded-[2px]">
                                  <span
                                    className={`block w-3 h-3 rotate-45 transition-transform ${
                                      isSelected
                                        ? 'bg-[#FBBF24] ring-2 ring-[#F8FAFC] scale-125'
                                        : 'bg-[#FBBF24] border border-[#070A10] group-hover:scale-115'
                                    }`}
                                  />
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      );
                    })}
                  </>
                ) : (
                  <div className="h-14" />
                )}
              </div>
            )}

            {/* Full-Height Vibrant Electric Purple (#8B5CF6) Playhead Needle with Adjacent + KEYFRAME Thumb Button */}
            <div
              style={{ left: `${progressPct}%` }}
              className="pointer-events-none absolute top-0 bottom-0 -translate-x-1/2 flex flex-col items-center z-20"
            >
              <div className="relative flex items-center">
                <div className="w-3.5 h-3 rounded-[2px] bg-[#8B5CF6] border border-[#F8FAFC]/60 shadow-md shadow-[#8B5CF6]/50" />
                {selectedLayer && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleQuickAddKeyframe();
                    }}
                    title="Quick + Keyframe at Playhead"
                    aria-label="Quick add keyframe beside playhead"
                    className={`pointer-events-auto absolute top-0 ${
                      progressPct > 82 ? 'right-4' : 'left-4'
                    } h-5 px-1.5 rounded-[2px] bg-[#0D121D]/95 hover:bg-[#FBBF24]/25 border border-[#FBBF24] font-mono text-[9px] font-bold text-[#FBBF24] flex items-center gap-0.5 whitespace-nowrap shadow-md`}
                  >
                    <span>+KEY</span>
                  </button>
                )}
              </div>
              <div className="w-0.5 flex-1 bg-[#8B5CF6]" />
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
};
