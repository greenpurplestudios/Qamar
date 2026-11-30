import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
} from 'lucide-react';
import { PixiStageEngine } from '../engine/PixiStageEngine';
import { useProjectStore } from '../store/useProjectStore';
import { useToolStore } from '../store/useToolStore';
import { useTimelineStore } from '../store/useTimelineStore';
import { computeFitViewport, useViewportStore } from '../store/useViewportStore';
import { DEFAULT_TEXT_STYLE } from '../engine/textRenderer';
import { DiagnosticScreen } from './ErrorBoundary';

export const PixiViewport: React.FC = () => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<PixiStageEngine | null>(null);

  const zoom = useViewportStore((s) => s.zoom);
  const rotation = useViewportStore((s) => s.rotation);
  const zoomBy = useViewportStore((s) => s.zoomBy);
  const rotateBy = useViewportStore((s) => s.rotateBy);
  const resetView = useViewportStore((s) => s.resetView);
  const activeTool = useToolStore((s) => s.activeTool);
  const focusMode = useTimelineStore((s) => s.focusMode);
  const toggleFocusMode = useTimelineStore((s) => s.toggleFocusMode);
  const isPlaying = useTimelineStore((s) => s.isPlaying);
  const togglePlay = useTimelineStore((s) => s.togglePlay);
  const onionSkinEnabled = useTimelineStore((s) => s.onionSkinEnabled);

  const updateTextStyle = useProjectStore((s) => s.updateTextStyle);
  const activeComp = useProjectStore((s) => {
    if (!s.activeProject) return null;
    const id =
      s.compositionStack[s.compositionStack.length - 1] ??
      s.activeProject.rootCompositionId;
    return s.activeProject.compositions[id] ?? null;
  });

  // Inline live canvas text editor overlay when double-tapping a text layer
  const [editingTextLayerId, setEditingTextLayerId] = useState<string | null>(null);
  const [webglError, setWebglError] = useState<unknown>(null);
  const [mountAttempt, setMountAttempt] = useState(0);

  // Mount PixiJS v8 engine once
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const engine = new PixiStageEngine(host, {
      getProject: () => useProjectStore.getState().activeProject,
      getActiveComposition: () => useProjectStore.getState().getActiveComposition(),
      getSelectedLayerId: () => useProjectStore.getState().selectedLayerId,
      getTool: () => useToolStore.getState().activeTool,
      getBrush: () => useToolStore.getState().brush,
      getLockUniformScale: () => useToolStore.getState().lockUniformScale,
      getViewport: () => {
        const vp = useViewportStore.getState();
        return { x: vp.x, y: vp.y, zoom: vp.zoom, rotation: vp.rotation };
      },
      getCurrentFrame: () => useTimelineStore.getState().currentFrame,
      getOnionSkinEnabled: () => useTimelineStore.getState().onionSkinEnabled,
      getFocusMode: () => useTimelineStore.getState().focusMode,
      setViewport: (next) => useViewportStore.getState().setViewport(next),
      setStageSize: (w, h) => useViewportStore.getState().setStageSize(w, h),
      selectLayer: (id) => useProjectStore.getState().selectLayer(id),
      enterGroup: (compId) => useProjectStore.getState().enterGroupComposition(compId),
      onEditTextLayer: (layerId) => setEditingTextLayerId(layerId),
      pushHistory: (label) => useProjectStore.getState().pushHistorySnapshot(label),
      updateTransform: (layerId, patch) =>
        useProjectStore.getState().updateLayerTransform(layerId, patch, false),
      repositionAnchor: (layerId, ax, ay) =>
        useProjectStore.getState().repositionLayerAnchor(layerId, ax, ay, false),
      ensureDrawableLayer: () => {
        const state = useProjectStore.getState();
        const comp = state.getActiveComposition();
        if (!comp) return null;
        const selected = comp.layers.find((l) => l.id === state.selectedLayerId);
        if (selected && (selected.type === 'paint' || selected.type === 'image') && selected.assetId) {
          if (selected.locked) {
            state.setNotice('Selected layer is locked. Unlock it to draw.');
            return null;
          }
          return selected;
        }
        for (let i = comp.layers.length - 1; i >= 0; i--) {
          const l = comp.layers[i];
          if (l.type === 'paint' && l.visible && !l.locked && l.assetId) {
            state.selectLayer(l.id);
            return l;
          }
        }
        return state.addPaintLayer();
      },
      commitRaster: (assetId, dataUrl, label) =>
        useProjectStore.getState().commitRasterAsset(assetId, dataUrl, label),
      updateThumbnail: (dataUrl) =>
        useProjectStore.getState().updateProjectThumbnail(dataUrl),
    });

    engineRef.current = engine;
    let disposed = false;

    void engine
      .mount()
      .then(() => {
        if (disposed) return;
        setWebglError(null);
        const comp = useProjectStore.getState().getActiveComposition();
        const rect = host.getBoundingClientRect();
        if (comp && rect.width > 0 && rect.height > 0) {
          useViewportStore
            .getState()
            .setViewport(computeFitViewport(rect.width, rect.height, comp.width, comp.height));
        }
        engine.rebuildScene();
      })
      .catch((err) => {
        if (disposed) return;
        console.error('[Qamar PixiJS WebGL Mount]', err);
        setWebglError(err);
      });

    const unsubProject = useProjectStore.subscribe((state, prev) => {
      if (
        state.activeProject !== prev.activeProject ||
        state.compositionStack !== prev.compositionStack
      ) {
        engine.rebuildScene();
      } else if (state.selectedLayerId !== prev.selectedLayerId) {
        engine.syncViewportAndGizmo();
      }
    });

    const unsubTimeline = useTimelineStore.subscribe((state, prev) => {
      if (
        state.currentFrame !== prev.currentFrame ||
        state.onionSkinEnabled !== prev.onionSkinEnabled ||
        state.focusMode !== prev.focusMode
      ) {
        engine.rebuildScene();
      }
    });

    const unsubViewport = useViewportStore.subscribe((state, prev) => {
      if (
        state.x !== prev.x ||
        state.y !== prev.y ||
        state.zoom !== prev.zoom ||
        state.rotation !== prev.rotation
      ) {
        engine.syncViewportAndGizmo();
      }
    });

    const unsubTool = useToolStore.subscribe((state, prev) => {
      if (state.activeTool !== prev.activeTool) {
        engine.syncViewportAndGizmo();
      }
    });

    return () => {
      disposed = true;
      unsubProject();
      unsubTimeline();
      unsubViewport();
      unsubTool();
      engine.destroy();
      engineRef.current = null;
    };
  }, [mountAttempt]);

  const activeCompId = activeComp?.id;
  useEffect(() => {
    if (!activeComp) return;
    resetView(activeComp.width, activeComp.height);
  }, [activeCompId]); // eslint-disable-line react-hooks/exhaustive-deps

  const editingLayer = editingTextLayerId
    ? activeComp?.layers.find((l) => l.id === editingTextLayerId && l.type === 'text') ?? null
    : null;

  const cursorClass =
    activeTool === 'hand' || focusMode
      ? 'cursor-grab active:cursor-grabbing'
      : activeTool === 'brush' || activeTool === 'eraser' || activeTool === 'anchor'
      ? 'cursor-crosshair'
      : 'cursor-default';

  return (
    <div className="relative flex-1 min-w-0 min-h-0 bg-[#0B0F19] overflow-hidden select-none">
      {/* PixiJS WebGL Canvas Host */}
      <div
        ref={hostRef}
        data-testid="pixi-viewport-host"
        className={`w-full h-full ${cursorClass}`}
      />

      {webglError !== null && (
        <div className="absolute inset-0 z-30">
          <DiagnosticScreen
            compact
            title="WebGL canvas could not initialize"
            subtitle="PixiJS requires hardware-accelerated WebGL. Check browser graphics settings or tap Retry Canvas below."
            error={webglError}
            onRetry={() => {
              setWebglError(null);
              setMountAttempt((n) => n + 1);
            }}
            retryLabel="Retry Canvas"
          />
        </div>
      )}

      {/* Active Onion Skin subtle indicator */}
      {onionSkinEnabled && !focusMode && (
        <div className="pointer-events-none absolute top-3 left-3 z-10 px-2.5 py-1 rounded-full qamar-glass border border-[#34D399]/40 text-[11px] font-medium text-[#34D399] flex items-center gap-2">
          <span>Onion Skin</span>
          <span className="text-[#A78BFA]">Prev</span>
          <span className="text-[#34D399]">Next</span>
        </div>
      )}

      {/* Live Inline Canvas Text Editor Overlay (on double-tap of a Text layer) */}
      {editingLayer && (
        <div className="absolute inset-x-4 top-5 z-30 max-w-md mx-auto rounded-2xl qamar-glass border border-[#8B5CF6] shadow-2xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#F8FAFC]">
              Edit Text · {editingLayer.name}
            </span>
            <button
              type="button"
              onClick={() => setEditingTextLayerId(null)}
              aria-label="Finish editing text"
              className="min-h-[32px] px-2.5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-semibold text-[#F8FAFC] inline-flex items-center gap-1"
            >
              <Check className="w-3.5 h-3.5" />
              Done
            </button>
          </div>
          <textarea
            dir="auto"
            rows={2}
            autoFocus
            value={editingLayer.textStyle?.content ?? DEFAULT_TEXT_STYLE.content}
            onChange={(e) =>
              updateTextStyle(editingLayer.id, { content: e.target.value }, false)
            }
            onKeyDown={(e) => {
              if (e.key === 'Escape') setEditingTextLayerId(null);
            }}
            className="w-full px-3 py-2 rounded-xl bg-[#0B0F19] border border-[#2A3654] text-sm text-[#F8FAFC] focus:outline-none focus:border-[#8B5CF6]"
          />
        </div>
      )}

      {/* Focus Mode Floating Minimal Controls */}
      {focusMode ? (
        <div
          data-testid="focus-mode-bar"
          className="absolute bottom-5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3 py-1.5 rounded-full qamar-glass border border-[#2A3654] shadow-2xl"
        >
          <button
            type="button"
            onClick={togglePlay}
            aria-label={isPlaying ? 'Pause animation preview' : 'Play animation preview'}
            className="min-h-[40px] px-4 rounded-full bg-[#8B5CF6] hover:bg-[#7C3AED] qamar-active-glow text-xs font-semibold text-[#F8FAFC] inline-flex items-center gap-1.5 transition-all"
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            {isPlaying ? 'Pause' : 'Play'}
          </button>
          <button
            type="button"
            onClick={() => {
              if (activeComp) resetView(activeComp.width, activeComp.height);
            }}
            aria-label="Reset canvas view"
            className="min-h-[40px] px-3 rounded-full bg-[#1C253B] hover:bg-[#2A3654] text-xs font-medium text-[#F8FAFC] whitespace-nowrap transition-colors"
          >
            Fit
          </button>
          <button
            type="button"
            onClick={toggleFocusMode}
            aria-label="Exit focus mode"
            className="min-h-[40px] px-3.5 rounded-full bg-[#1C253B] hover:bg-[#2A3654] border border-[#2A3654] text-xs font-medium text-[#F8FAFC] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Minimize2 className="w-3.5 h-3.5 text-[#8B5CF6]" />
            Exit Focus
          </button>
        </div>
      ) : (
        /* Glassmorphic Floating Viewport Controls (Bottom-Left) */
        <div
          className="absolute bottom-3 left-3 z-10 flex items-center gap-1 px-1.5 py-1 rounded-xl qamar-glass border border-[#2A3654] shadow-lg"
          aria-label="Viewport navigation controls"
        >
          <button
            type="button"
            onClick={() => zoomBy(1 / 1.2)}
            aria-label="Zoom out"
            title="Zoom out"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1C253B] transition-colors"
          >
            <Minus className="w-4 h-4" />
          </button>

          <span
            className="px-1.5 font-mono text-xs text-[#F8FAFC] min-w-[48px] text-center"
            data-testid="viewport-zoom-readout"
          >
            {Math.round(zoom * 100)}%
          </span>

          <button
            type="button"
            onClick={() => zoomBy(1.2)}
            aria-label="Zoom in"
            title="Zoom in"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1C253B] transition-colors"
          >
            <Plus className="w-4 h-4" />
          </button>

          <div className="hidden sm:block w-px h-5 bg-[#2A3654] mx-0.5" />

          <button
            type="button"
            onClick={() => rotateBy(-15)}
            aria-label="Rotate canvas counter-clockwise"
            title="Rotate canvas -15°"
            className="hidden sm:flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1C253B] transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <span
            className="hidden sm:inline-block px-1 font-mono text-xs text-[#94A3B8] min-w-[40px] text-center"
            data-testid="viewport-rotation-readout"
          >
            {Math.round(rotation)}°
          </span>

          <button
            type="button"
            onClick={() => rotateBy(15)}
            aria-label="Rotate canvas clockwise"
            title="Rotate canvas +15°"
            className="hidden sm:flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1C253B] transition-colors"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-5 bg-[#2A3654] mx-0.5" />

          <button
            type="button"
            onClick={() => {
              if (activeComp) resetView(activeComp.width, activeComp.height);
            }}
            aria-label="Reset View"
            title="Reset view (fit & straighten)"
            className="min-h-[36px] px-2.5 flex items-center gap-1.5 rounded-lg text-xs font-medium text-[#F8FAFC] hover:bg-[#1C253B] transition-colors whitespace-nowrap"
          >
            <Maximize2 className="w-3.5 h-3.5 text-[#8B5CF6]" />
            Reset View
          </button>
        </div>
      )}
    </div>
  );
};
