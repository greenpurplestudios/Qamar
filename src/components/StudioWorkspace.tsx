import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Download,
  Layers,
  Maximize2,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Redo2,
  Sun,
  Undo2,
  X,
  UserCheck,
  UserRound,
} from 'lucide-react';
import { useProjectStore } from '../store/useProjectStore';
import { useToolStore } from '../store/useToolStore';
import { useTimelineStore } from '../store/useTimelineStore';
import { useThemeStore } from '../store/useThemeStore';
import { ToolRail } from './ToolRail';
import { PixiViewport } from './PixiViewport';
import { LayersPanel } from './LayersPanel';
import { InspectorPanel } from './InspectorPanel';
import { MotionTimeline } from './MotionTimeline';
import { PropertySheet, type SheetMode } from './PropertySheet';
import { GraphEditorModal } from './GraphEditorModal';
import { ExportModal } from './ExportModal';
import { BackgroundModal } from './BackgroundModal';
import { OCLibraryModal, OCSaveModal } from './OCLibraryModal';
import { ProjectMenu } from './ProjectMenu';
import { BuilderExitModal, BuilderSaveModal } from './CharacterBuilderDialogs';
import { useUiStore } from '../store/useUiStore';
import { audioMixer } from '../engine/audioEngine';
import { t, useI18nStore, useLang } from '../i18n';
import { QamarLogoMark } from './QamarLogo';

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia(query).matches : false
  );
  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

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

  const setActiveTool = useToolStore((s) => s.setActiveTool);
  const theme = useThemeStore((s) => s.theme);
  const toggleLang = useI18nStore((s) => s.toggleLang);
  const { lang, dir } = useLang();
  const toggleTheme = useThemeStore((s) => s.toggleTheme);

  const isPlaying = useTimelineStore((s) => s.isPlaying);
  const focusMode = useTimelineStore((s) => s.focusMode);
  const togglePlay = useTimelineStore((s) => s.togglePlay);
  const stepFrame = useTimelineStore((s) => s.stepFrame);
  const toggleFocusMode = useTimelineStore((s) => s.toggleFocusMode);
  const setFocusMode = useTimelineStore((s) => s.setFocusMode);
  const resetTimeline = useTimelineStore((s) => s.resetTimeline);

  // Slide-up sheet over the timeline area (property sheet or layer list)
  const [sheet, setSheet] = useState<SheetMode | null>(null);
  const dialog = useUiStore((s) => s.dialog);
  const openDialog = useUiStore((s) => s.openDialog);
  const closeDialog = useUiStore((s) => s.closeDialog);
  const builder = activeProject?.characterBuilder ?? null;
  // Desktop (xl+) collapsible side panels
  const [showLeftPanel, setShowLeftPanel] = useState(true);
  const [showRightPanel, setShowRightPanel] = useState(true);
  const isXl = useMediaQuery('(min-width: 1280px)');

  const fps = activeProject?.fps ?? 30;
  const durationFrames = activeProject?.durationFrames ?? 120;

  const audioClips = activeProject?.audioClips;
  const audioSources = activeProject?.audioSources;

  useEffect(() => {
    resetTimeline();
    audioMixer.stop();
  }, [activeProject?.id, resetTimeline]);

  // Decode every audio source once so playback starts instantly
  useEffect(() => {
    void audioMixer.preload(audioSources);
  }, [audioSources]);

  // (Re)start the multi-track mix on play, and whenever clips change while playing
  useEffect(() => {
    if (isPlaying && audioClips && audioClips.length > 0) {
      void audioMixer.playFromFrame(
        audioClips,
        useProjectStore.getState().activeProject?.audioSources,
        useTimelineStore.getState().currentFrame,
        fps
      );
    } else {
      audioMixer.stop();
    }
    return () => audioMixer.stop();
  }, [isPlaying, audioClips, fps]);

  // Host FPS-accurate playback loop in StudioWorkspace so Play/Pause continues working in Focus Mode
  useEffect(() => {
    if (!isPlaying || !activeProject) return;
    const intervalMs = Math.max(16, Math.round(1000 / fps));
    const id = window.setInterval(() => {
      const prevFrame = useTimelineStore.getState().currentFrame;
      stepFrame(1, durationFrames);
      const nextFrame = useTimelineStore.getState().currentFrame;
      // Re-sync audio cleanly on loop wrap back to frame 0
      const proj = useProjectStore.getState().activeProject;
      if (proj?.audioClips?.length && nextFrame < prevFrame) {
        void audioMixer.playFromFrame(proj.audioClips, proj.audioSources, nextFrame, fps);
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

      if (e.key === 'Escape') {
        if (useTimelineStore.getState().focusMode) setFocusMode(false);
        else setSheet(null);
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
        else if (key === 'l') setActiveTool('lasso');
        else if (key === 'i') setActiveTool('eyedropper');
        else if (key === 'g') setActiveTool('fill');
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

  const handleSaveBackup = () => {
    const json = exportActiveProjectJson();
    if (!json) return;
    const safeName =
      activeProject.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'qamar-project';
    downloadJsonFile(`${safeName}.qamar.json`, json);
    setNotice(t('Exported "{name}" backup.', { name: `${activeProject.name}.qamar.json` }));
  };

  const breadcrumbs = compositionStack.map((id, index) => ({
    id,
    index,
    name: activeProject.compositions[id]?.name ?? 'Comp',
  }));

  const handleLayerTap = () => {
    // On wide desktops the docked Inspector already shows the properties
    if (isXl && showRightPanel) return;
    setSheet('props');
  };

  const barBtn =
    'h-8 min-w-[32px] px-1.5 flex items-center justify-center gap-1 rounded-[2px] border border-[var(--border)] bg-[var(--bg-panel)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)] disabled:opacity-35 transition-colors shrink-0';

  return (
    <div
      className="h-full w-full flex flex-col bg-[var(--bg-app)] text-[var(--text-main)] overflow-hidden qamar-safe-area qamar-gesture-lock"
      data-testid="studio-workspace"
    >
      {/* ===== Top 52%: compact top bar + interactive stage ===== */}
      <section
        className={`relative min-h-0 flex flex-col ${
          focusMode ? 'flex-1' : 'flex-[52_1_0%] md:flex-[58_1_0%]'
        }`}
      >
        {!focusMode && (
          <header dir={dir} className="h-10 px-1.5 bg-[var(--bg-panel)] border-b border-[var(--border)] flex items-center gap-1 shrink-0 z-20">
            <button
              type="button"
              onClick={() => (builder ? openDialog('builderExit') : void closeProject())}
              aria-label={t("Back to projects")}
              className={barBtn}
            >
              <ArrowLeft className={`w-4 h-4 ${dir === 'rtl' ? 'rotate-180' : ''}`} />
            </button>
            <QamarLogoMark size={28} className="hidden min-[380px]:inline-flex" />

            <div className="flex items-center gap-1 min-w-0 flex-1 overflow-x-auto qamar-no-scrollbar">
              {builder && (
                <span
                  data-testid="builder-badge"
                  title={t('Character Builder')}
                  className="shrink-0 h-6 px-1 flex items-center gap-1 rounded-[2px] border border-[var(--amber)] text-[var(--amber)] text-[10px] font-semibold"
                >
                  <UserRound className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{t('Character Builder')}</span>
                </span>
              )}
              <span className="font-display text-[13px] font-semibold truncate max-w-[140px] sm:max-w-[240px] px-1" dir="auto">
                {builder ? builder.name || t('New Character') : activeProject.name}
              </span>
              {breadcrumbs.length > 1 &&
                breadcrumbs.slice(1).map((crumb, i) => {
                  const isCurrent = i === breadcrumbs.length - 2;
                  return (
                    <React.Fragment key={crumb.id}>
                      <ChevronRight className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
                      <button
                        type="button"
                        onClick={() => navigateCompositionBreadcrumb(crumb.index)}
                        disabled={isCurrent}
                        className={`h-7 px-1.5 rounded-[2px] text-[11px] font-medium whitespace-nowrap border ${
                          isCurrent
                            ? 'border-[var(--accent)] text-[var(--text-main)]'
                            : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
                        }`}
                      >
                        {crumb.name}
                      </button>
                    </React.Fragment>
                  );
                })}
              {breadcrumbs.length > 1 && (
                <button
                  type="button"
                  onClick={() => navigateCompositionBreadcrumb(0)}
                  className="h-7 px-1.5 text-[10px] text-[var(--text-muted)] hover:text-[var(--text-main)] whitespace-nowrap"
                  aria-label={t("Back to root composition")}
                >
                  ⌂
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={toggleLang}
              aria-label={lang === 'ar' ? 'Switch to English' : 'التبديل إلى العربية'}
              title="EN / AR"
              data-testid="lang-toggle"
              className={`${barBtn} font-mono text-[10px] font-bold gap-0.5`}
            >
              <span className={lang === 'en' ? 'text-[var(--amber)]' : 'text-[var(--text-muted)]'}>EN</span>
              <span className="text-[var(--border)]">/</span>
              <span className={lang === 'ar' ? 'text-[var(--amber)]' : 'text-[var(--text-muted)]'}>ع</span>
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'night' ? t('Switch to Daylight Studio') : t('Switch to Obsidian Studio')}
              title={theme === 'night' ? t('Day mode') : t('Night mode')}
              data-testid="theme-toggle"
              className={barBtn}
            >
              {theme === 'night' ? (
                <Sun className="w-4 h-4 text-[var(--amber)]" />
              ) : (
                <Moon className="w-4 h-4 text-[var(--accent)]" />
              )}
            </button>
            <button
              type="button"
              onClick={undo}
              disabled={undoStack.length === 0}
              aria-label={t("Undo")}
              title={t("Undo (Ctrl+Z · 2-finger tap)")}
              className={barBtn}
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={redoStack.length === 0}
              aria-label={t("Redo")}
              title={t("Redo (Ctrl+Shift+Z · 3-finger tap)")}
              className={barBtn}
            >
              <Redo2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setSheet((m) => (m === 'layers' ? null : 'layers'))}
              aria-label={t("Layers list")}
              aria-pressed={sheet === 'layers'}
              className={`${barBtn} xl:hidden ${sheet === 'layers' ? '!border-[var(--accent)]' : ''}`}
            >
              <Layers className="w-4 h-4" />
            </button>

            <div className="hidden xl:flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowLeftPanel((v) => !v)}
                aria-label={showLeftPanel ? t('Hide layers panel') : t('Show layers panel')}
                className={barBtn}
              >
                {showLeftPanel ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => setShowRightPanel((v) => !v)}
                aria-label={showRightPanel ? t('Hide inspector panel') : t('Show inspector panel')}
                className={barBtn}
              >
                {showRightPanel ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
              </button>
            </div>

            {builder ? (
              <button
                type="button"
                onClick={() => openDialog('builderSave')}
                aria-label={t('Save Character to Library')}
                title={t('Save Character to Library')}
                data-testid="builder-save"
                className={`${barBtn} !bg-[var(--amber)] !border-[var(--amber)] !text-[var(--bg-app)] px-2`}
              >
                <UserCheck className="w-4 h-4" />
                <span className="hidden sm:inline text-[11px] font-semibold">{t('Save Character')}</span>
              </button>
            ) : (
              <>
              <ProjectMenu onSaveBackup={handleSaveBackup} />

              <button
                type="button"
                onClick={() => openDialog('export')}
                aria-label={t('Export Video')}
                title={t('Export Video')}
                data-testid="export-button"
                className={`${barBtn} !bg-[var(--accent)] !border-[var(--accent)] !text-[var(--on-accent)] px-2`}
              >
                <Download className="w-4 h-4" />
                <span className="hidden sm:inline text-[11px] font-semibold uppercase tracking-[0.08em]">
                  {t("Export")}
                </span>
              </button>
              </>
            )}
          </header>
        )}

        <div className="relative flex-1 min-h-0 flex overflow-hidden">
          {!focusMode && showLeftPanel && (
            <aside
              aria-label={t("Layers sidebar")}
              className="hidden xl:flex flex-col w-[280px] bg-[var(--bg-panel)] border-r border-[var(--border)] shrink-0 min-h-0"
            >
              <LayersPanel />
            </aside>
          )}

          <main className="relative flex-1 min-w-0 min-h-0 flex flex-col">
            {notice && !focusMode && (
              <div dir={dir} className="absolute top-2 left-1/2 -translate-x-1/2 z-30 max-w-[86%] flex items-center gap-2 pl-3 pr-1 py-1 rounded-[2px] bg-[var(--bg-panel)] border border-[var(--accent)] text-[11px] text-[var(--text-main)]">
                <span className="truncate">{notice}</span>
                <button
                  type="button"
                  onClick={clearNotice}
                  aria-label={t("Dismiss notice")}
                  className="w-6 h-6 flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)] shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            <PixiViewport />
            {!focusMode && <ToolRail />}
          </main>

          {!focusMode && showRightPanel && (
            <aside
              aria-label={t("Layer properties")}
              className="hidden xl:flex flex-col w-[320px] bg-[var(--bg-panel)] border-l border-[var(--border)] shrink-0 min-h-0"
            >
              <InspectorPanel />
            </aside>
          )}
        </div>
      </section>

      {/* ===== Bottom 48%: multi-track timeline (+ slide-up sheet over it) ===== */}
      {!focusMode && (
        <section className="relative min-h-0 flex-[48_1_0%] md:flex-[42_1_0%] overflow-hidden qamar-gesture-lock">
          <MotionTimeline onLayerTap={handleLayerTap} />
          {sheet && <PropertySheet mode={sheet} onClose={() => setSheet(null)} />}
        </section>
      )}

      <GraphEditorModal />
      {dialog === 'export' && <ExportModal onClose={closeDialog} />}
      {dialog === 'background' && <BackgroundModal onClose={closeDialog} />}
      {dialog === 'ocLibrary' && <OCLibraryModal onClose={closeDialog} />}
      {dialog === 'ocSave' && <OCSaveModal onClose={closeDialog} />}
      {dialog === 'builderSave' && <BuilderSaveModal onClose={closeDialog} />}
      {dialog === 'builderExit' && (
        <BuilderExitModal onClose={closeDialog} onSave={() => openDialog('builderSave')} />
      )}
    </div>
  );
};
