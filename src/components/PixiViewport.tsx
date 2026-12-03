import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Crosshair,
  Maximize2,
  Minimize2,
  Move,
  Pause,
  Play,
  RotateCcw,
  X,
} from 'lucide-react';
import { PixiStageEngine } from '../engine/PixiStageEngine';
import { registerStageEngine } from '../engine/engineRegistry';
import { useProjectStore } from '../store/useProjectStore';
import { useToolStore } from '../store/useToolStore';
import { useTimelineStore } from '../store/useTimelineStore';
import { computeFitViewport, useViewportStore } from '../store/useViewportStore';
import { DEFAULT_TEXT_STYLE } from '../engine/textRenderer';
import { evaluateLayerAtFrame, getActiveAssetId } from '../engine/animationEvaluator';
import { roundTo } from '../engine/transformMath';
import { DiagnosticScreen } from './ErrorBoundary';
import { AddLayerMenu } from './AddLayerMenu';
import { t } from '../i18n';

export const PixiViewport: React.FC = () => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<PixiStageEngine | null>(null);

  const zoom = useViewportStore((s) => s.zoom);
  const rotation = useViewportStore((s) => s.rotation);
  const resetView = useViewportStore((s) => s.resetView);
  const activeTool = useToolStore((s) => s.activeTool);
  const showCanvasNudgePad = useToolStore((s) => s.showCanvasNudgePad);
  const toggleCanvasNudgePad = useToolStore((s) => s.toggleCanvasNudgePad);
  const setShowCanvasNudgePad = useToolStore((s) => s.setShowCanvasNudgePad);
  const focusMode = useTimelineStore((s) => s.focusMode);
  const toggleFocusMode = useTimelineStore((s) => s.toggleFocusMode);
  const isPlaying = useTimelineStore((s) => s.isPlaying);
  const togglePlay = useTimelineStore((s) => s.togglePlay);
  const onionSkinEnabled = useTimelineStore((s) => s.onionSkinEnabled);
  const currentFrame = useTimelineStore((s) => s.currentFrame);

  const selectedLayerId = useProjectStore((s) => s.selectedLayerId);
  const nudgeSelectedLayer = useProjectStore((s) => s.nudgeSelectedLayer);
  const repositionLayerAnchor = useProjectStore((s) => s.repositionLayerAnchor);
  const updateLayerTransform = useProjectStore((s) => s.updateLayerTransform);
  const updateTextStyle = useProjectStore((s) => s.updateTextStyle);
  const activeProject = useProjectStore((s) => s.activeProject);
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
  const [nudgeStep, setNudgeStep] = useState<1 | 10>(1);
  const [nudgeTarget, setNudgeTarget] = useState<'pos' | 'pivot'>('pos');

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
      onUndo: () => {
        const state = useProjectStore.getState();
        if (state.undoStack.length > 0) {
          state.undo();
          state.setNotice(t('Undo (2-finger tap)'));
        }
      },
      onRedo: () => {
        const state = useProjectStore.getState();
        if (state.redoStack.length > 0) {
          state.redo();
          state.setNotice(t('Redo (3-finger tap)'));
        }
      },
      updateTransform: (layerId, patch) =>
        useProjectStore.getState().updateLayerTransform(layerId, patch, false),
      repositionAnchor: (layerId, ax, ay) =>
        useProjectStore.getState().repositionLayerAnchor(layerId, ax, ay, false),
      ensureDrawableLayer: () => {
        const state = useProjectStore.getState();
        const comp = state.getActiveComposition();
        if (!comp) return null;
        const selected = comp.layers.find((l) => l.id === state.selectedLayerId);
        const frameNow = useTimelineStore.getState().currentFrame;
        if (
          selected &&
          (selected.type === 'paint' || selected.type === 'image') &&
          getActiveAssetId(selected, frameNow)
        ) {
          if (selected.locked) {
            state.setNotice(t('Selected layer is locked. Unlock it to draw.'));
            return null;
          }
          return selected;
        }
        for (let i = comp.layers.length - 1; i >= 0; i--) {
          const l = comp.layers[i];
          if (l.type === 'paint' && l.visible && !l.locked && getActiveAssetId(l, frameNow)) {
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
      setBrushColor: (hex) => useToolStore.getState().setBrushColor(hex),
      setTool: (tool) => useToolStore.getState().setActiveTool(tool),
      liftLasso: (layerId, polygon) =>
        useProjectStore.getState().liftLassoSelection(layerId, polygon),
      notify: (msg, vars) => useProjectStore.getState().setNotice(t(msg, vars)),
    });

    engineRef.current = engine;
    registerStageEngine(engine);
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
      registerStageEngine(null);
      engine.destroy();
      engineRef.current = null;
    };
  }, [mountAttempt]);

  const activeCompId = activeComp?.id;
  useEffect(() => {
    if (!activeComp) return;
    resetView(activeComp.width, activeComp.height);
  }, [activeCompId]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedLayer = selectedLayerId
    ? activeComp?.layers.find((l) => l.id === selectedLayerId) ?? null
    : null;

  const editingLayer = editingTextLayerId
    ? activeComp?.layers.find((l) => l.id === editingTextLayerId && l.type === 'text') ?? null
    : null;

  const handleCanvasNudge = (dx: number, dy: number) => {
    if (!selectedLayer || selectedLayer.locked) return;
    const effectiveMode = activeTool === 'anchor' ? 'pivot' : nudgeTarget;
    if (effectiveMode === 'pivot') {
      const evaluated = evaluateLayerAtFrame(
        selectedLayer,
        currentFrame,
        activeProject?.fps ?? 30
      );
      repositionLayerAnchor(
        selectedLayer.id,
        roundTo(evaluated.transform.anchorX + dx, 1),
        roundTo(evaluated.transform.anchorY + dy, 1),
        true
      );
    } else {
      nudgeSelectedLayer(dx, dy);
    }
  };

  const cursorClass =
    activeTool === 'hand' || focusMode
      ? 'cursor-grab active:cursor-grabbing'
      : activeTool === 'brush' || activeTool === 'eraser' || activeTool === 'anchor'
      ? 'cursor-crosshair'
      : 'cursor-default';

  return (
    <div className="relative flex-1 min-w-0 min-h-0 bg-[var(--bg-app)] overflow-hidden select-none touch-none overscroll-none qamar-gesture-lock">
      {/* PixiJS WebGL Canvas Host */}
      <div
        ref={hostRef}
        data-testid="pixi-viewport-host"
        className={`w-full h-full touch-none overscroll-none ${cursorClass}`}
      />

      {webglError !== null && (
        <div className="absolute inset-0 z-30">
          <DiagnosticScreen
            compact
            title={t("WebGL canvas could not initialize")}
            subtitle={t("PixiJS requires hardware-accelerated WebGL. Check browser graphics settings or tap Retry Canvas below.")}
            error={webglError}
            onRetry={() => {
              setWebglError(null);
              setMountAttempt((n) => n + 1);
            }}
            retryLabel={t("Retry Canvas")}
          />
        </div>
      )}

      {/* Active Onion Skin subtle indicator */}
      {onionSkinEnabled && !focusMode && (
        <div className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 z-10 px-2.5 py-1 rounded-[2px] bg-[var(--bg-elevated)] border border-[var(--mint)]/40 text-[11px] font-medium text-[var(--mint)] flex items-center gap-2">
          <span>{t("Onion Skin")}</span>
          <span className="text-[var(--accent-soft)]">{t("Prev")}</span>
          <span className="text-[var(--mint)]">{t("Next")}</span>
        </div>
      )}

      {/* Live Inline Canvas Text Editor Overlay (on double-tap of a Text layer) */}
      {editingLayer && (
        <div className="absolute inset-x-4 top-5 z-30 max-w-md mx-auto rounded-[2px] bg-[var(--bg-panel)] border border-[var(--accent)] shadow-2xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text-main)]">
              Edit Text · {editingLayer.name}
            </span>
            <button
              type="button"
              onClick={() => setEditingTextLayerId(null)}
              aria-label={t("Finish editing text")}
              className="min-h-[36px] px-2.5 rounded-[2px] bg-[var(--accent)] hover:bg-[var(--accent-strong)] border border-[var(--accent-soft)]/40 text-xs font-semibold text-[var(--on-accent)] inline-flex items-center gap-1"
            >
              <Check className="w-3.5 h-3.5" />
              {t("Done")}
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
            className="w-full px-3 py-2 rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] text-sm text-[var(--text-main)] focus:outline-none focus:border-[var(--accent)]"
          />
        </div>
      )}

      {/* Toggleable Floating Precision Nudge Pad over the Canvas Corner for 1px Mobile Rigging Alignment */}
      {!focusMode && showCanvasNudgePad && (
        <div
          data-testid="canvas-nudge-pad"
          aria-label={t("Canvas corner Precision Nudge Pad")}
          className="absolute bottom-14 right-2 z-20 w-[184px] rounded-[2px] bg-[var(--bg-panel)]/95 border border-[var(--border)] shadow-2xl p-2 space-y-2"
        >
          <div className="flex items-center justify-between gap-1 pb-1.5 border-b border-[var(--border)]">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-main)]">
              {t("1px Rig Nudge")}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setNudgeStep(1)}
                className={`px-1.5 py-0.5 rounded-[2px] font-mono text-[10px] border transition-colors ${
                  nudgeStep === 1
                    ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--on-accent)]'
                    : 'bg-[var(--bg-app)] border-[var(--border)] text-[var(--text-muted)]'
                }`}
              >
                {t("1px")}
              </button>
              <button
                type="button"
                onClick={() => setNudgeStep(10)}
                className={`px-1.5 py-0.5 rounded-[2px] font-mono text-[10px] border transition-colors ${
                  nudgeStep === 10
                    ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--on-accent)]'
                    : 'bg-[var(--bg-app)] border-[var(--border)] text-[var(--text-muted)]'
                }`}
              >
                {t("10px")}
              </button>
              <button
                type="button"
                onClick={() => setShowCanvasNudgePad(false)}
                aria-label={t("Close canvas nudge pad")}
                className="w-6 h-6 flex items-center justify-center rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Position vs Anchor Pivot Target Selector */}
          <div className="grid grid-cols-2 gap-1 p-0.5 rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)]">
            <button
              type="button"
              onClick={() => setNudgeTarget('pos')}
              className={`min-h-[28px] rounded-[2px] text-[10px] font-mono font-semibold flex items-center justify-center gap-1 transition-colors ${
                nudgeTarget === 'pos' && activeTool !== 'anchor'
                  ? 'bg-[var(--bg-elevated)] text-[var(--text-main)] border border-[var(--accent)]/60'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              <Move className="w-3 h-3 text-[var(--accent)]" />
              {t("Layer Pos")}
            </button>
            <button
              type="button"
              onClick={() => setNudgeTarget('pivot')}
              className={`min-h-[28px] rounded-[2px] text-[10px] font-mono font-semibold flex items-center justify-center gap-1 transition-colors ${
                nudgeTarget === 'pivot' || activeTool === 'anchor'
                  ? 'bg-[var(--bg-elevated)] text-[var(--amber)] border border-[var(--amber)]/60'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              <Crosshair className="w-3 h-3 text-[var(--amber)]" />
              {t("Pivot")}
            </button>
          </div>

          {/* 3x3 Thumb D-Pad */}
          <div className="grid grid-cols-3 gap-1">
            <div />
            <button
              type="button"
              disabled={!selectedLayer || selectedLayer.locked}
              onClick={() => handleCanvasNudge(0, -nudgeStep)}
              aria-label={`Canvas nudge up ${nudgeStep}px`}
              className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-[2px] bg-[var(--bg-elevated)] hover:bg-[var(--accent)] active:bg-[var(--accent)] border border-[var(--border)] text-[var(--on-accent)] disabled:opacity-35 transition-colors"
            >
              <ChevronUp className="w-5 h-5" />
            </button>
            <div />

            <button
              type="button"
              disabled={!selectedLayer || selectedLayer.locked}
              onClick={() => handleCanvasNudge(-nudgeStep, 0)}
              aria-label={`Canvas nudge left ${nudgeStep}px`}
              className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-[2px] bg-[var(--bg-elevated)] hover:bg-[var(--accent)] active:bg-[var(--accent)] border border-[var(--border)] text-[var(--on-accent)] disabled:opacity-35 transition-colors"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              disabled={!selectedLayer || selectedLayer.locked}
              onClick={() => {
                if (!selectedLayer || selectedLayer.locked) return;
                if (nudgeTarget === 'pivot' || activeTool === 'anchor') {
                  repositionLayerAnchor(
                    selectedLayer.id,
                    roundTo(selectedLayer.width / 2, 1),
                    roundTo(selectedLayer.height / 2, 1),
                    true
                  );
                } else {
                  updateLayerTransform(
                    selectedLayer.id,
                    {
                      x: Math.round((activeComp?.width ?? 1080) / 2),
                      y: Math.round((activeComp?.height ?? 1080) / 2),
                    },
                    true,
                    'Center Layer'
                  );
                }
              }}
              aria-label={t("Center selected layer or pivot")}
              title={t("Center selected layer or pivot")}
              className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-[2px] bg-[var(--bg-app)] hover:bg-[var(--bg-elevated)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)] disabled:opacity-35 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!selectedLayer || selectedLayer.locked}
              onClick={() => handleCanvasNudge(nudgeStep, 0)}
              aria-label={`Canvas nudge right ${nudgeStep}px`}
              className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-[2px] bg-[var(--bg-elevated)] hover:bg-[var(--accent)] active:bg-[var(--accent)] border border-[var(--border)] text-[var(--on-accent)] disabled:opacity-35 transition-colors"
            >
              <ChevronRight className="w-5 h-5" />
            </button>

            <div />
            <button
              type="button"
              disabled={!selectedLayer || selectedLayer.locked}
              onClick={() => handleCanvasNudge(0, nudgeStep)}
              aria-label={`Canvas nudge down ${nudgeStep}px`}
              className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-[2px] bg-[var(--bg-elevated)] hover:bg-[var(--accent)] active:bg-[var(--accent)] border border-[var(--border)] text-[var(--on-accent)] disabled:opacity-35 transition-colors"
            >
              <ChevronDown className="w-5 h-5" />
            </button>
            <div />
          </div>
        </div>
      )}

      {/* Focus Mode Floating Minimal Controls */}
      {focusMode ? (
        <div
          data-testid="focus-mode-bar"
          className="absolute bottom-5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3 py-1.5 rounded-[2px] bg-[var(--bg-panel)] border border-[var(--border)] shadow-2xl"
        >
          <button
            type="button"
            onClick={togglePlay}
            aria-label={isPlaying ? t('Pause animation preview') : t('Play animation preview')}
            className="min-h-[44px] px-4 rounded-[2px] bg-[var(--accent)] hover:bg-[var(--accent-strong)] border border-[var(--accent-soft)]/40 qamar-active-glow text-xs font-semibold text-[var(--on-accent)] inline-flex items-center gap-1.5 transition-all"
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            {isPlaying ? t('Pause') : t('Play')}
          </button>
          <button
            type="button"
            onClick={() => {
              if (activeComp) resetView(activeComp.width, activeComp.height);
            }}
            aria-label={t("Reset canvas view")}
            className="min-h-[44px] px-3 rounded-[2px] bg-[var(--bg-elevated)] hover:bg-[var(--border)] border border-[var(--border)] text-xs font-medium text-[var(--text-main)] whitespace-nowrap transition-colors"
          >
            {t("Fit")}
          </button>
          <button
            type="button"
            onClick={toggleFocusMode}
            aria-label={t("Exit focus mode")}
            className="min-h-[44px] px-3.5 rounded-[2px] bg-[var(--bg-elevated)] hover:bg-[var(--border)] border border-[var(--border)] text-xs font-medium text-[var(--text-main)] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Minimize2 className="w-3.5 h-3.5 text-[var(--accent)]" />
            {t("Exit Focus")}
          </button>
        </div>
      ) : (
        /* Minimal corner controls: Play/Pause + Fit (left), Nudge D-Pad + Add Layer (right) */
        <>
          <div
            className="absolute bottom-2 left-2 z-10 flex items-center gap-1"
            aria-label={t("Playback and view controls")}
          >
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? t('Pause animation preview') : t('Play animation preview')}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-[2px] bg-[var(--accent)] border border-[var(--accent)] text-[var(--on-accent)]"
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => {
                if (activeComp) resetView(activeComp.width, activeComp.height);
              }}
              aria-label={t("Fit view")}
              title={t("Fit & straighten view")}
              className="min-h-[40px] px-2 flex items-center gap-1.5 rounded-[2px] bg-[var(--bg-panel)]/95 border border-[var(--border)] text-[var(--text-main)]"
            >
              <Maximize2 className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span
                className="font-mono tabular-nums text-[10px] text-[var(--text-muted)]"
                data-testid="viewport-zoom-readout"
              >
                {Math.round(zoom * 100)}%
                {Math.round(rotation) !== 0 && ` · ${Math.round(rotation)}°`}
              </span>
            </button>
          </div>

          <div className="absolute bottom-2 right-2 z-10 flex items-center gap-1">
            <button
              type="button"
              onClick={toggleCanvasNudgePad}
              aria-label={t("Toggle 1px nudge D-pad")}
              aria-pressed={showCanvasNudgePad}
              data-testid="toggle-canvas-nudge-pad"
              title={t("1px Nudge D-Pad")}
              className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-[2px] border transition-colors ${
                showCanvasNudgePad
                  ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--on-accent)]'
                  : 'bg-[var(--bg-panel)]/95 border-[var(--border)] text-[var(--text-main)]'
              }`}
            >
              <Move className="w-4 h-4" />
            </button>
            <AddLayerMenu />
          </div>
        </>
      )}
    </div>
  );
};
