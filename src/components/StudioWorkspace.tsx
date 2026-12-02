import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Download,
  Layers,
  Maximize2,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Redo2,
  Sliders,
  Undo2,
  X,
} from 'lucide-react';
import { useProjectStore } from '../store/useProjectStore';
import { useToolStore } from '../store/useToolStore';
import { useTimelineStore } from '../store/useTimelineStore';
import { QamarLogo } from './QamarLogo';
import { ToolRail } from './ToolRail';
import { PixiViewport } from './PixiViewport';
import { LayersPanel } from './LayersPanel';
import { InspectorPanel } from './InspectorPanel';
import { TimelineBar } from './TimelineBar';
import { GraphEditorModal } from './GraphEditorModal';
import { audioController } from '../engine/audioEngine';

function downloadJsonFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const StudioWorkspace: React.FC = () => {
  const activeProject = useProjectStore((s) => s.activeProject);
  const compositionStack = useProjectStore((s) => s.compositionStack);
  const navigateCompositionBreadcrumb = useProjectStore(
    (s) => s.navigateCompositionBreadcrumb
  );
  const closeProject = useProjectStore((s) => s.closeProject);
  const undoStack = useProjectStore((s) => s.undoStack);
  const redoStack = useProjectStore((s) => s.redoStack);
  const undo = useProjectStore((s) => s.undo);
  const redo = useProjectStore((s) => s.redo);
  const exportActiveProjectJson = useProjectStore(
    (s) => s.exportActiveProjectJson
  );
  const nudgeSelectedLayer = useProjectStore((s) => s.nudgeSelectedLayer);
  const toggleBeatMarkerAtFrame = useProjectStore((s) => s.toggleBeatMarkerAtFrame);
  const notice = useProjectStore((s) => s.notice);
  const clearNotice = useProjectStore((s) => s.clearNotice);
  const setNotice = useProjectStore((s) => s.setNotice);

  const activeTool = useToolStore((s) => s.activeTool);
  const setActiveTool = useToolStore((s) => s.setActiveTool);

  const isPlaying = useTimelineStore((s) => s.isPlaying);
  const focusMode = useTimelineStore((s) => s.focusMode);
  const togglePlay = useTimelineStore((s) => s.togglePlay);
  const stepFrame = useTimelineStore((s) => s.stepFrame);
  const toggleFocusMode = useTimelineStore((s) => s.toggleFocusMode);
  const setFocusMode = useTimelineStore((s) => s.setFocusMode);
  const resetTimeline = useTimelineStore((s) => s.resetTimeline);

  // Mobile/Tablet (< xl) collapsible panel drawer
  const [mobileDrawer, setMobileDrawer] = useState<'none' | 'layers' | 'inspector'>('none');
  // Desktop (xl+) collapsible side panels
  const [showLeftPanel, setShowLeftPanel] = useState(true);
  const [showRightPanel, setShowRightPanel] = useState(true);

  const fps = activeProject?.fps ?? 30;
  const durationFrames = activeProject?.durationFrames ?? 120;

  const audioTrack = activeProject?.audioTrack ?? null;

  useEffect(() => {
    resetTimeline();
    audioController.stop();
  }, [activeProject?.id, resetTimeline]);

  // Preload decoded Web Audio buffer when a project audio track is attached
  useEffect(() => {
    void audioController.preloadTrack(audioTrack);
    return () => {
      audioController.stop();
    };
  }, [audioTrack?.id, audioTrack?.dataUrl]);

  // Live volume & mute updates while playing
  useEffect(() => {
    if (audioTrack) {
      audioController.setVolume(audioTrack.volume, audioTrack.muted);
    }
  }, [audioTrack?.volume, audioTrack?.muted]);

  // Synchronize Web Audio playback with Play/Pause state
  useEffect(() => {
    if (isPlaying && audioTrack) {
      void audioController.playFromFrame(
        audioTrack,
        useTimelineStore.getState().currentFrame,
        fps
      );
    } else {
      audioController.stop();
    }
  }, [isPlaying, audioTrack?.id, fps]);

  // Host FPS-accurate playback loop in StudioWorkspace so Play/Pause continues working in Focus Mode
  useEffect(() => {
    if (!isPlaying || !activeProject) return;
    const intervalMs = Math.max(16, Math.round(1000 / fps));
    const id = window.setInterval(() => {
      const prevFrame = useTimelineStore.getState().currentFrame;
      stepFrame(1, durationFrames);
      const nextFrame = useTimelineStore.getState().currentFrame;
      // Re-sync audio cleanly on loop wrap back to frame 0
      const track = useProjectStore.getState().activeProject?.audioTrack;
      if (track && nextFrame < prevFrame) {
        void audioController.playFromFrame(track, nextFrame, fps);
      }
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [isPlaying, activeProject, fps, durationFrames, stepFrame]);

  // Global keyboard shortcuts (Undo/Redo, Space Play/Pause, M Mark Beat, Focus Mode, Tools, 1px Arrow Nudge)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'Escape' && useTimelineStore.getState().focusMode) {
        setFocusMode(false);
        return;
      }

      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }

      if (!mod) {
        if (e.code === 'Space') {
          e.preventDefault();
          togglePlay();
          return;
        }
        const key = e.key.toLowerCase();
        if (key === 'v') setActiveTool('select');
        else if (key === 'a') setActiveTool('anchor');
        else if (key === 'b') setActiveTool('brush');
        else if (key === 'e') setActiveTool('eraser');
        else if (key === 'h') setActiveTool('hand');
        else if (key === 'f') toggleFocusMode();
        else if (key === 'm') {
          e.preventDefault();
          toggleBeatMarkerAtFrame(useTimelineStore.getState().currentFrame);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          nudgeSelectedLayer(0, e.shiftKey ? -10 : -1);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          nudgeSelectedLayer(0, e.shiftKey ? 10 : 1);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          nudgeSelectedLayer(e.shiftKey ? -10 : -1, 0);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          nudgeSelectedLayer(e.shiftKey ? 10 : 1, 0);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    undo,
    redo,
    setActiveTool,
    nudgeSelectedLayer,
    togglePlay,
    toggleFocusMode,
    setFocusMode,
    toggleBeatMarkerAtFrame,
  ]);

  if (!activeProject) return null;

  const handleExport = () => {
    const json = exportActiveProjectJson();
    if (!json) return;
    const safeName =
      activeProject.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'qamar-project';
    downloadJsonFile(`${safeName}.qamar.json`, json);
    setNotice(`Exported "${activeProject.name}.qamar.json" backup.`);
  };

  const breadcrumbs = compositionStack
    .map((id, index) => ({
      id,
      index,
      name: activeProject.compositions[id]?.name ?? 'Comp',
    }))
    .filter(Boolean);

  return (
    <div
      className="h-full w-full flex flex-col bg-[#070A10] text-[#F8FAFC] overflow-hidden"
      data-testid="studio-workspace"
    >
      {/* Studio Top Bar (hidden cleanly in Focus Mode) */}
      {!focusMode && (
        <header className="h-14 px-2.5 sm:px-4 bg-[#141C2B] border-b border-[#222C40] flex items-center justify-between gap-2 shrink-0 z-20">
          {/* Left: Back + Qamar Branding + Built for Maryam Tag + Project Name & Breadcrumbs */}
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => void closeProject()}
              aria-label="Back to projects hub"
              className="min-h-[38px] px-2 rounded-[2px] border border-[#222C40] bg-[#0D121D] hover:bg-[#141C2B] text-[#94A3B8] hover:text-[#F8FAFC] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden md:inline text-xs font-medium">Hub</span>
            </button>

            <div className="hidden sm:flex items-center gap-2 shrink-0">
              <QamarLogo size="sm" showSubtitlePill hidePillOnMobile />
              <div className="w-px h-5 bg-[#222C40]" />
            </div>

            <div className="flex items-center gap-1 min-w-0 overflow-x-auto">
              <span className="font-display text-sm font-semibold text-[#F8FAFC] truncate max-w-[130px] sm:max-w-[190px]">
                {activeProject.name}
              </span>

              {breadcrumbs.length > 1 && (
                <nav
                  aria-label="Composition breadcrumbs"
                  className="flex items-center gap-1 ml-1 shrink-0"
                >
                  {breadcrumbs.map((crumb, i) => {
                    const isCurrent = i === breadcrumbs.length - 1;
                    return (
                      <React.Fragment key={crumb.id}>
                        <ChevronRight className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
                        <button
                          type="button"
                          onClick={() => navigateCompositionBreadcrumb(crumb.index)}
                          disabled={isCurrent}
                          className={`px-2 py-1 rounded-[2px] text-xs font-medium transition-colors whitespace-nowrap ${
                            isCurrent
                              ? 'bg-[#8B5CF6]/20 text-[#F8FAFC] border border-[#8B5CF6]/50'
                              : 'text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#0D121D] border border-transparent hover:border-[#222C40]'
                          }`}
                        >
                          {crumb.name}
                        </button>
                      </React.Fragment>
                    );
                  })}
                </nav>
              )}
            </div>
          </div>

          {/* Right: Undo/Redo, Panel Toggles, Focus Mode, Export JSON */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <button
              type="button"
              onClick={undo}
              disabled={undoStack.length === 0}
              aria-label="Undo"
              title="Undo (Ctrl+Z)"
              className="min-h-[38px] min-w-[36px] flex items-center justify-center rounded-[2px] border border-[#222C40] bg-[#0D121D] text-[#F8FAFC] hover:bg-[#141C2B] disabled:opacity-35 transition-colors"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={redoStack.length === 0}
              aria-label="Redo"
              title="Redo (Ctrl+Shift+Z)"
              className="min-h-[38px] min-w-[36px] flex items-center justify-center rounded-[2px] border border-[#222C40] bg-[#0D121D] text-[#F8FAFC] hover:bg-[#141C2B] disabled:opacity-35 transition-colors"
            >
              <Redo2 className="w-4 h-4" />
            </button>

            {/* Desktop (xl+) collapsible side panel toggles */}
            <div className="hidden xl:flex items-center gap-1 ml-0.5">
              <button
                type="button"
                onClick={() => setShowLeftPanel((v) => !v)}
                aria-label={showLeftPanel ? 'Collapse Layers sidebar' : 'Expand Layers sidebar'}
                title={showLeftPanel ? 'Hide Layers panel' : 'Show Layers panel'}
                className={`min-h-[38px] min-w-[36px] flex items-center justify-center rounded-[2px] border transition-colors ${
                  showLeftPanel
                    ? 'bg-[#141C2B] border-[#222C40] text-[#F8FAFC]'
                    : 'bg-[#0D121D] border-[#222C40] text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#141C2B]'
                }`}
              >
                {showLeftPanel ? (
                  <PanelLeftClose className="w-4 h-4" />
                ) : (
                  <PanelLeftOpen className="w-4 h-4" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setShowRightPanel((v) => !v)}
                aria-label={
                  showRightPanel ? 'Collapse Inspector sidebar' : 'Expand Inspector sidebar'
                }
                title={showRightPanel ? 'Hide Inspector panel' : 'Show Inspector panel'}
                className={`min-h-[38px] min-w-[36px] flex items-center justify-center rounded-[2px] border transition-colors ${
                  showRightPanel
                    ? 'bg-[#141C2B] border-[#222C40] text-[#F8FAFC]'
                    : 'bg-[#0D121D] border-[#222C40] text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#141C2B]'
                }`}
              >
                {showRightPanel ? (
                  <PanelRightClose className="w-4 h-4" />
                ) : (
                  <PanelRightOpen className="w-4 h-4" />
                )}
              </button>
            </div>

            {/* Compact drawer toggles for screens < xl */}
            <div className="flex xl:hidden items-center gap-1 ml-0.5">
              <button
                type="button"
                onClick={() =>
                  setMobileDrawer((d) => (d === 'layers' ? 'none' : 'layers'))
                }
                aria-label="Toggle Layers panel"
                aria-pressed={mobileDrawer === 'layers'}
                className={`min-h-[38px] px-2.5 rounded-[2px] border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                  mobileDrawer === 'layers'
                    ? 'bg-[#8B5CF6] border-[#8B5CF6] text-[#F8FAFC] qamar-active-glow'
                    : 'bg-[#0D121D] border-[#222C40] text-[#F8FAFC]'
                }`}
              >
                <Layers className="w-4 h-4" />
                <span className="hidden sm:inline">Layers</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setMobileDrawer((d) => (d === 'inspector' ? 'none' : 'inspector'))
                }
                aria-label="Toggle Transform and Brush inspector"
                aria-pressed={mobileDrawer === 'inspector'}
                className={`min-h-[38px] px-2.5 rounded-[2px] border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                  mobileDrawer === 'inspector'
                    ? 'bg-[#8B5CF6] border-[#8B5CF6] text-[#F8FAFC] qamar-active-glow'
                    : 'bg-[#0D121D] border-[#222C40] text-[#F8FAFC]'
                }`}
              >
                <Sliders className="w-4 h-4" />
                <span className="hidden sm:inline">
                  {activeTool === 'brush' || activeTool === 'eraser' ? 'Brush' : 'Inspect'}
                </span>
              </button>
            </div>

            {/* Focus Mode ("Hide UI / Fullscreen Canvas") button */}
            <button
              type="button"
              onClick={toggleFocusMode}
              aria-label="Enter Focus Mode (Hide UI)"
              title="Focus Mode — Hide UI / Fullscreen Canvas (F)"
              className="min-h-[38px] px-2.5 rounded-[2px] bg-[#0D121D] hover:bg-[#8B5CF6]/25 border border-[#222C40] hover:border-[#8B5CF6] text-xs font-medium text-[#F8FAFC] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Maximize2 className="w-3.5 h-3.5 text-[#8B5CF6]" />
              <span className="hidden md:inline">Focus</span>
            </button>

            <button
              type="button"
              onClick={handleExport}
              aria-label="Export project JSON backup"
              className="min-h-[38px] px-2.5 sm:px-3 rounded-[2px] bg-[#0D121D] hover:bg-[#8B5CF6] border border-[#222C40] hover:border-[#8B5CF6] text-xs font-semibold text-[#F8FAFC] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Export .json</span>
            </button>
          </div>
        </header>
      )}

      {/* Main Studio Area */}
      <div className="relative flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
        {/* Desktop/Tablet Landscape Left Tool Rail */}
        {!focusMode && (
          <div className="hidden md:flex">
            <ToolRail orientation="vertical" />
          </div>
        )}

        {/* Desktop XL Left-Adjacent Layers Sidebar */}
        {!focusMode && showLeftPanel && (
          <aside
            aria-label="Layers sidebar"
            className="hidden xl:flex flex-col w-[304px] bg-[#0D121D] border-r border-[#222C40] shrink-0 min-h-0"
          >
            <LayersPanel />
          </aside>
        )}

        {/* Center PixiJS WebGL Viewport */}
        <main className="relative flex-1 min-w-0 min-h-0 flex flex-col">
          {notice && !focusMode && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 px-4 py-2 rounded-[2px] bg-[#141C2B] border border-[#8B5CF6]/60 shadow-xl text-xs text-[#F8FAFC]">
              <span>{notice}</span>
              <button
                type="button"
                onClick={clearNotice}
                aria-label="Dismiss notice"
                className="text-[#94A3B8] hover:text-[#F8FAFC]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <PixiViewport />
        </main>

        {/* Desktop XL Right Inspector Sidebar */}
        {!focusMode && showRightPanel && (
          <aside
            aria-label="Transform, Effects, and Typography inspector"
            className="hidden xl:flex flex-col w-[328px] bg-[#0D121D] border-l border-[#222C40] shrink-0 min-h-0"
          >
            <InspectorPanel />
          </aside>
        )}

        {/* Responsive Drawer for Mobile & Tablet (< xl) */}
        {!focusMode && mobileDrawer !== 'none' && (
          <div className="xl:hidden fixed inset-x-0 bottom-0 md:inset-y-14 md:left-auto md:right-0 md:w-80 z-30 max-h-[68vh] md:max-h-none flex flex-col bg-[#0D121D] border-t md:border-t-0 md:border-l border-[#222C40] rounded-[2px] shadow-2xl">
            <div className="flex items-center justify-between px-4 py-2.5 bg-[#141C2B] border-b border-[#222C40] shrink-0">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setMobileDrawer('layers')}
                  className={`min-h-[34px] px-3 rounded-[2px] border text-xs font-semibold transition-colors ${
                    mobileDrawer === 'layers'
                      ? 'bg-[#8B5CF6] border-[#8B5CF6] text-[#F8FAFC]'
                      : 'bg-[#0D121D] border-[#222C40] text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  Layers
                </button>
                <button
                  type="button"
                  onClick={() => setMobileDrawer('inspector')}
                  className={`min-h-[34px] px-3 rounded-[2px] border text-xs font-semibold transition-colors ${
                    mobileDrawer === 'inspector'
                      ? 'bg-[#8B5CF6] border-[#8B5CF6] text-[#F8FAFC]'
                      : 'bg-[#0D121D] border-[#222C40] text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  Inspector
                </button>
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawer('none')}
                aria-label="Close panel drawer"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[2px] border border-[#222C40] bg-[#0D121D] text-[#94A3B8] hover:text-[#F8FAFC]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-hidden">
              {mobileDrawer === 'layers' ? <LayersPanel /> : <InspectorPanel />}
            </div>
          </div>
        )}
      </div>

      {/* Mobile Portrait Bottom Tool Rail */}
      {!focusMode && (
        <div className="md:hidden">
          <ToolRail orientation="horizontal" />
        </div>
      )}

      {/* Bottom Multi-Track Keyframe Timeline Bar */}
      {!focusMode && <TimelineBar />}

      {/* Interactive Easing & Wave/Bounce Graph Editor Modal */}
      <GraphEditorModal />
    </div>
  );
};
